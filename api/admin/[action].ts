import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 10;
const DEFAULT_ADMIN_PASSCODE = 'pct162';

const failedAttempts = new Map<string, { count: number; resetAt: number }>();

type VercelRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};

type VercelResponse = ServerResponse & {
  status?: (code: number) => VercelResponse;
  json?: (payload: unknown) => void;
};

function sendJson(res: VercelResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || DEFAULT_ADMIN_PASSCODE).trim();
}

function deriveKey(passcode: string): Buffer {
  // Deterministic key derivation for stateless serverless token signing & constant-time checks
  const salt = 'brigade162-admin-auth-v1';
  return crypto.scryptSync(passcode, salt, 32);
}

function verifyPasscode(input: string, envPasscode: string): boolean {
  const inputKey = deriveKey(input);
  const expectedKey = deriveKey(envPasscode);
  if (inputKey.length !== expectedKey.length) return false;
  return crypto.timingSafeEqual(inputKey, expectedKey);
}

function createSignedToken(envPasscode: string): string {
  const exp = String(Date.now() + SESSION_TTL_MS);
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = `${exp}.${nonce}`;
  const signingKey = deriveKey(envPasscode);
  const sig = crypto.createHmac('sha256', signingKey).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySignedToken(token: string | null, envPasscode: string): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, sigHex] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp || !nonce || !sigHex) return false;

  const signingKey = deriveKey(envPasscode);
  const expectedHex = crypto
    .createHmac('sha256', signingKey)
    .update(`${expStr}.${nonce}`)
    .digest('hex');

  const sigBuf = Buffer.from(sigHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expectedBuf.length || sigBuf.length === 0) return false;
  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

function extractBearerToken(req: VercelRequest): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length >= 32 ? token : null;
}

function getClientKey(req: VercelRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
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

async function readJsonBody(req: VercelRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf8');
      if (raw.length > 64 * 1024) {
        req.destroy();
        resolve({});
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function resolveAction(req: VercelRequest): string {
  const fromQuery = req.query?.action;
  if (typeof fromQuery === 'string' && fromQuery.trim()) return fromQuery.trim();
  if (Array.isArray(fromQuery) && fromQuery[0]) return fromQuery[0].trim();
  const urlPath = (req.url || '').split('?')[0];
  const segments = urlPath.split('/').filter(Boolean);
  return segments[segments.length - 1] || '';
}

const MISSING_ENV_MESSAGE =
  'Chưa cấu hình biến môi trường ADMIN_PASSCODE trên Vercel. Vui lòng vào Project Settings → Environment Variables, thêm ADMIN_PASSCODE rồi Redeploy.';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const action = resolveAction(req);
  const method = (req.method || 'GET').toUpperCase();
  const envPasscode = getEnvPasscode();

  if (action === 'status' && method === 'GET') {
    if (!envPasscode) {
      sendJson(res, 200, {
        setupRequired: false,
        authenticated: false,
        usingEnvPasscode: false,
        envMissing: true,
        error: MISSING_ENV_MESSAGE,
      });
      return;
    }
    const token = extractBearerToken(req);
    sendJson(res, 200, {
      setupRequired: false,
      authenticated: verifySignedToken(token, envPasscode),
      usingEnvPasscode: Boolean((process.env.ADMIN_PASSCODE || '').trim()),
      envMissing: false,
    });
    return;
  }

  if (action === 'setup' && method === 'POST') {
    if (!envPasscode) {
      sendJson(res, 503, { error: MISSING_ENV_MESSAGE });
      return;
    }
    sendJson(res, 403, {
      error: 'Mật khẩu quản lý đã được cấu hình bằng biến môi trường.',
    });
    return;
  }

  if (action === 'login' && method === 'POST') {
    if (!envPasscode) {
      sendJson(res, 503, { error: MISSING_ENV_MESSAGE });
      return;
    }

    const clientKey = getClientKey(req);
    if (isRateLimited(clientKey)) {
      sendJson(res, 429, {
        error: 'Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
      });
      return;
    }

    const body = await readJsonBody(req);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password || password.length > 128) {
      sendJson(res, 400, { error: 'Vui lòng nhập mật khẩu quản lý.' });
      return;
    }

    if (!verifyPasscode(password, envPasscode)) {
      recordFailedAttempt(clientKey);
      sendJson(res, 401, { error: 'Mật khẩu không chính xác. Vui lòng thử lại.' });
      return;
    }

    failedAttempts.delete(clientKey);
    sendJson(res, 200, { token: createSignedToken(envPasscode) });
    return;
  }

  if (action === 'logout' && method === 'POST') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (action === 'verify' && method === 'GET') {
    if (!envPasscode) {
      sendJson(res, 503, { error: MISSING_ENV_MESSAGE });
      return;
    }
    const token = extractBearerToken(req);
    if (!verifySignedToken(token, envPasscode)) {
      sendJson(res, 401, { error: 'Phiên đăng nhập quản lý đã hết hạn.' });
      return;
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  sendJson(res, 404, { error: 'Không tìm thấy API xác thực.' });
}
