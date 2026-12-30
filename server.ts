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

// Server-side admin passcode from environment variable only
const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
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
      usingEnvPasscode: true,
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
