import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_SPREADSHEET_ID = '1u32nVYPtzmFcMxWQKuE3Z7iulqxAJ6LFXZHFMGAGynU';
const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbwajTw15k5Qaw0O3rBiONl5j3woWIQa6aqpF5zlMk0XEVM2-Yg1f70ddG2OI7vfwn-RsA/exec';
const DEFAULT_ADMIN_PASSCODE = 'pct162';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 10;

interface PasswordRecord {
  saltHex: string;
  hashHex: string;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const sessions = new Map<string, number>();
const failedAttempts = new Map<string, RateLimitEntry>();

function hashPassword(password: string, saltHex?: string): PasswordRecord {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { saltHex: salt, hashHex: hash };
}

function verifyPassword(password: string, record: PasswordRecord): boolean {
  const derived = crypto.scryptSync(password, record.saltHex, 64);
  const expected = Buffer.from(record.hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

// Server-side admin passcode (falls back to default passcode if env var is unset)
const envPasscode = (process.env.ADMIN_PASSCODE || DEFAULT_ADMIN_PASSCODE).trim();
const envPasscodeRecord: PasswordRecord | null = envPasscode ? hashPassword(envPasscode) : null;

const MISSING_ENV_MESSAGE =
  'Chưa cấu hình biến môi trường ADMIN_PASSCODE trên máy chủ. Vui lòng thêm ADMIN_PASSCODE trong Settings → Secrets (hoặc Environment Variables) rồi khởi động lại.';

function getActivePasswordRecord(): PasswordRecord | null {
  return envPasscodeRecord;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length >= 32 ? token : null;
}

function isValidSession(token: string | null): boolean {
  if (!token) return false;
  const expiresAt = sessions.get(token);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function createSession(): string {
  // Prune expired sessions periodically
  const now = Date.now();
  for (const [t, exp] of sessions.entries()) {
    if (now > exp) sessions.delete(t);
  }
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, now + SESSION_TTL_MS);
  return token;
}

function getClientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function isRateLimited(key: string): boolean {
  const entry = failedAttempts.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    failedAttempts.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

function recordFailedAttempt(key: string): void {
  const now = Date.now();
  const entry = failedAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    failedAttempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/admin/status', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const active = getActivePasswordRecord();
    if (!active) {
      res.json({
        setupRequired: false,
        authenticated: false,
        usingEnvPasscode: false,
        envMissing: true,
        error: MISSING_ENV_MESSAGE,
      });
      return;
    }
    res.json({
      setupRequired: false,
      authenticated: isValidSession(token),
      usingEnvPasscode: Boolean((process.env.ADMIN_PASSCODE || '').trim()),
      envMissing: false,
    });
  });

  app.post('/api/admin/setup', (_req: Request, res: Response) => {
    if (!getActivePasswordRecord()) {
      res.status(503).json({ error: MISSING_ENV_MESSAGE });
      return;
    }
    res.status(403).json({
      error: 'Mật khẩu quản lý đã được cấu hình bằng biến môi trường.',
    });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const clientKey = getClientKey(req);
    if (isRateLimited(clientKey)) {
      res.status(429).json({
        error: 'Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
      });
      return;
    }

    const active = getActivePasswordRecord();
    if (!active) {
      res.status(503).json({
        error: MISSING_ENV_MESSAGE,
        envMissing: true,
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password || password.length > 128) {
      res.status(400).json({
        error: 'Vui lòng nhập mật khẩu quản lý.',
      });
      return;
    }

    if (!verifyPassword(password, active)) {
      recordFailedAttempt(clientKey);
      res.status(401).json({
        error: 'Mật khẩu không chính xác. Vui lòng thử lại.',
      });
      return;
    }

    failedAttempts.delete(clientKey);
    const token = createSession();
    res.json({ token });
  });

  app.post('/api/admin/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      sessions.delete(token);
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/verify', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!isValidSession(token)) {
      res.status(401).json({ error: 'Phiên đăng nhập quản lý đã hết hạn.' });
      return;
    }
    res.json({ ok: true });
  });

  const parseAppsScriptJson = (text: string): Record<string, unknown> | null => {
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
      return null;
    }
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };

  app.get('/api/rsvp', async (req: Request, res: Response) => {
    const scriptUrl = (process.env.GOOGLE_APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL).trim();
    const scriptSecret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
    const defaultSpreadsheetId = (
      process.env.GOOGLE_SHEET_ID ||
      process.env.VITE_GOOGLE_SHEET_ID ||
      DEFAULT_SPREADSHEET_ID
    ).trim();

    res.setHeader('Cache-Control', 'no-store');

    if (String(req.query.statusOnly || '') === '1') {
      res.json({
        configured: Boolean(scriptUrl),
        defaultSpreadsheetId,
      });
      return;
    }

    if (!scriptUrl) {
      res.json({
        ok: false,
        configured: false,
        defaultSpreadsheetId,
        error: 'Chưa cấu hình GOOGLE_APPS_SCRIPT_URL trên máy chủ.',
      });
      return;
    }

    const spreadsheetId = String(req.query.spreadsheetId || '').trim() || defaultSpreadsheetId;
    const sheetTitle = String(req.query.sheetTitle || '').trim();

    try {
      const targetUrl = new URL(scriptUrl);
      if (spreadsheetId) targetUrl.searchParams.set('spreadsheetId', spreadsheetId);
      if (sheetTitle) targetUrl.searchParams.set('sheetTitle', sheetTitle);
      if (scriptSecret) targetUrl.searchParams.set('secret', scriptSecret);

      const upstreamRes = await fetch(targetUrl.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: { Accept: 'application/json' },
      });
      const parsed = parseAppsScriptJson(await upstreamRes.text());
      if (!parsed) {
        res.status(502).json({
          ok: false,
          configured: true,
          error:
            'Google Apps Script trả về trang HTML thay vì JSON. Hãy kiểm tra quyền truy cập Web App là "Bất kỳ ai (Anyone)".',
        });
        return;
      }
      if (!upstreamRes.ok || parsed.ok !== true) {
        res.status(502).json({
          ok: false,
          configured: true,
          error:
            typeof parsed.error === 'string' && parsed.error
              ? parsed.error
              : `Không đọc được dữ liệu từ Google Apps Script (${upstreamRes.status}).`,
        });
        return;
      }
      res.json({
        ok: true,
        configured: true,
        source: 'apps_script',
        spreadsheetId: typeof parsed.spreadsheetId === 'string' ? parsed.spreadsheetId : spreadsheetId,
        sheetTitle: typeof parsed.sheetTitle === 'string' ? parsed.sheetTitle : sheetTitle,
        rows: Array.isArray(parsed.rows) ? parsed.rows : [],
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        configured: true,
        error:
          err instanceof Error
            ? `Lỗi kết nối Google Apps Script: ${err.message}`
            : 'Lỗi kết nối Google Apps Script.',
      });
    }
  });

  app.post('/api/rsvp', async (req: Request, res: Response) => {
    const scriptUrl = (process.env.GOOGLE_APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL).trim();
    const scriptSecret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
    const defaultSpreadsheetId = (
      process.env.GOOGLE_SHEET_ID ||
      process.env.VITE_GOOGLE_SHEET_ID ||
      DEFAULT_SPREADSHEET_ID
    ).trim();

    res.setHeader('Cache-Control', 'no-store');

    if (!scriptUrl) {
      res.status(503).json({
        ok: false,
        configured: false,
        error:
          'Chưa cấu hình biến môi trường GOOGLE_APPS_SCRIPT_URL. Vui lòng thiết lập để tự động đồng bộ về Google Sheets.',
      });
      return;
    }

    const mode = req.body?.mode === 'append' ? 'append' : 'update';
    const rsvp = typeof req.body?.rsvp === 'string' ? req.body.rsvp.trim() : '';
    if (rsvp !== 'yes' && rsvp !== 'no') {
      res.status(400).json({ ok: false, error: 'Trạng thái xác nhận không hợp lệ.' });
      return;
    }

    const rawRow = Number(req.body?.rowNumber);
    const rowNumber = mode === 'append' ? 0 : rawRow;
    if (mode === 'update' && (!Number.isInteger(rowNumber) || rowNumber < 2)) {
      res.status(400).json({ ok: false, error: 'Số dòng đại biểu (rowNumber) không hợp lệ.' });
      return;
    }

    const guestName = typeof req.body?.guestName === 'string' ? req.body.guestName.trim() : '';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const guestUnit = typeof req.body?.guestUnit === 'string' ? req.body.guestUnit.trim() : '';
    if (!guestName || guestName.length > 300 || fullName.length > 300 || guestUnit.length > 250) {
      res.status(400).json({ ok: false, error: 'Thông tin đại biểu không hợp lệ.' });
      return;
    }
    if (mode === 'append' && (guestName.match(/\p{L}/gu) || []).length < 2) {
      res.status(400).json({ ok: false, error: 'Vui lòng nhập đầy đủ họ và tên đại biểu.' });
      return;
    }

    const rawLate = Number(req.body?.lateMinutes);
    const lateMinutes =
      rsvp === 'yes' && Number.isFinite(rawLate) && rawLate > 0
        ? Math.min(480, Math.floor(rawLate))
        : 0;

    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    if (note.length > 500) {
      res.status(400).json({ ok: false, error: 'Ghi chú tối đa 500 ký tự.' });
      return;
    }

    const spreadsheetId =
      typeof req.body?.spreadsheetId === 'string' && req.body.spreadsheetId.trim()
        ? req.body.spreadsheetId.trim()
        : defaultSpreadsheetId;
    const sheetTitle = typeof req.body?.sheetTitle === 'string' ? req.body.sheetTitle.trim() : '';

    try {
      const upstreamRes = await fetch(scriptUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          secret: scriptSecret,
          mode,
          spreadsheetId,
          sheetTitle,
          rowNumber,
          guestName,
          fullName,
          guestUnit,
          rsvp,
          lateMinutes,
          note,
        }),
      });
      const parsed = parseAppsScriptJson(await upstreamRes.text());
      if (!parsed) {
        res.status(502).json({
          ok: false,
          configured: true,
          error:
            'Google Apps Script trả về trang HTML thay vì JSON. Hãy kiểm tra quyền truy cập Web App là "Bất kỳ ai (Anyone)".',
        });
        return;
      }
      if (!upstreamRes.ok || parsed.ok !== true) {
        res.status(502).json({
          ok: false,
          configured: true,
          error:
            typeof parsed.error === 'string' && parsed.error
              ? parsed.error
              : `Không thể ghi dữ liệu lên Google Sheets (${upstreamRes.status}).`,
        });
        return;
      }
      res.json({
        ok: true,
        configured: true,
        mode,
        rowNumber: typeof parsed.rowNumber === 'number' ? parsed.rowNumber : rowNumber,
        sheetTitle: typeof parsed.sheetTitle === 'string' ? parsed.sheetTitle : sheetTitle,
        rsvp,
        lateMinutes,
        note,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        configured: true,
        error:
          err instanceof Error
            ? `Lỗi đồng bộ Google Sheets: ${err.message}`
            : 'Lỗi đồng bộ Google Sheets.',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Not Found');
      }
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
