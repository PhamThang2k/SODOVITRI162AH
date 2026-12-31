import type { IncomingMessage, ServerResponse } from 'node:http';

const DEFAULT_SPREADSHEET_ID = '1u32nVYPtzmFcMxWQKuE3Z7iulqxAJ6LFXZHFMGAGynU';
const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbwajTw15k5Qaw0O3rBiONl5j3woWIQa6aqpF5zlMk0XEVM2-Yg1f70ddG2OI7vfwn-RsA/exec';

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
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.end(JSON.stringify(payload));
}

function getQueryParam(req: VercelRequest, name: string): string {
  const fromQuery = req.query?.[name];
  if (typeof fromQuery === 'string') return fromQuery.trim();
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string') {
    return fromQuery[0].trim();
  }
  try {
    const parsed = new URL(req.url || '/', 'http://localhost');
    return (parsed.searchParams.get(name) || '').trim();
  } catch {
    return '';
  }
}

function getEnvSpreadsheetId(): string {
  return (
    process.env.GOOGLE_SHEET_ID ||
    process.env.VITE_GOOGLE_SHEET_ID ||
    DEFAULT_SPREADSHEET_ID
  ).trim();
}

function getScriptUrl(): string {
  return (process.env.GOOGLE_APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL).trim();
}

function getScriptSecret(): string {
  return (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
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

function parseAppsScriptJson(text: string): Record<string, unknown> | null {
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
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store');
    res.end();
    return;
  }

  const scriptUrl = getScriptUrl();
  const scriptSecret = getScriptSecret();
  const defaultSpreadsheetId = getEnvSpreadsheetId() || DEFAULT_SPREADSHEET_ID;

  if (method === 'GET') {
    const statusOnly = getQueryParam(req, 'statusOnly');
    if (statusOnly === '1') {
      sendJson(res, 200, {
        configured: Boolean(scriptUrl),
        defaultSpreadsheetId,
      });
      return;
    }

    if (!scriptUrl) {
      sendJson(res, 200, {
        ok: false,
        configured: false,
        defaultSpreadsheetId,
        error: 'Chưa cấu hình GOOGLE_APPS_SCRIPT_URL trên Vercel.',
      });
      return;
    }

    const spreadsheetId = getQueryParam(req, 'spreadsheetId') || defaultSpreadsheetId;
    const sheetTitle = getQueryParam(req, 'sheetTitle');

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
      const rawText = await upstreamRes.text();
      const parsed = parseAppsScriptJson(rawText);

      if (!parsed) {
        sendJson(res, 502, {
          ok: false,
          configured: true,
          error:
            'Google Apps Script trả về trang HTML thay vì JSON. Hãy kiểm tra khi triển khai Web App đã chọn "Ai có quyền truy cập: Bất kỳ ai (Anyone)".',
        });
        return;
      }

      if (!upstreamRes.ok || parsed.ok !== true) {
        sendJson(res, 502, {
          ok: false,
          configured: true,
          error:
            typeof parsed.error === 'string' && parsed.error
              ? parsed.error
              : `Không đọc được dữ liệu từ Google Apps Script (${upstreamRes.status}).`,
        });
        return;
      }

      sendJson(res, 200, {
        ok: true,
        configured: true,
        source: 'apps_script',
        spreadsheetId: typeof parsed.spreadsheetId === 'string' ? parsed.spreadsheetId : spreadsheetId,
        sheetTitle: typeof parsed.sheetTitle === 'string' ? parsed.sheetTitle : sheetTitle,
        rows: Array.isArray(parsed.rows) ? parsed.rows : [],
      });
      return;
    } catch (err) {
      sendJson(res, 502, {
        ok: false,
        configured: true,
        error:
          err instanceof Error
            ? `Lỗi kết nối Google Apps Script: ${err.message}`
            : 'Lỗi kết nối Google Apps Script.',
      });
      return;
    }
  }

  if (method === 'POST') {
    if (!scriptUrl) {
      sendJson(res, 503, {
        ok: false,
        configured: false,
        error:
          'Chưa cấu hình biến môi trường GOOGLE_APPS_SCRIPT_URL trên Vercel. Vui lòng thiết lập để tự động đồng bộ về Google Sheets.',
      });
      return;
    }

    const body = await readJsonBody(req);
    const mode = body.mode === 'append' ? 'append' : 'update';
    const rsvp = typeof body.rsvp === 'string' ? body.rsvp.trim() : '';
    if (rsvp !== 'yes' && rsvp !== 'no') {
      sendJson(res, 400, {
        ok: false,
        error: 'Trạng thái xác nhận không hợp lệ.',
      });
      return;
    }

    const rawRow = Number(body.rowNumber);
    const rowNumber = mode === 'append' ? 0 : rawRow;
    if (mode === 'update' && (!Number.isInteger(rowNumber) || rowNumber < 2)) {
      sendJson(res, 400, {
        ok: false,
        error: 'Số dòng đại biểu (rowNumber) không hợp lệ.',
      });
      return;
    }

    const guestName = typeof body.guestName === 'string' ? body.guestName.trim() : '';
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const guestUnit = typeof body.guestUnit === 'string' ? body.guestUnit.trim() : '';
    if (!guestName || guestName.length > 300) {
      sendJson(res, 400, {
        ok: false,
        error: 'Tên đại biểu không hợp lệ.',
      });
      return;
    }
    if (mode === 'append' && (guestName.match(/\p{L}/gu) || []).length < 2) {
      sendJson(res, 400, {
        ok: false,
        error: 'Vui lòng nhập đầy đủ họ và tên đại biểu.',
      });
      return;
    }
    if (fullName.length > 300) {
      sendJson(res, 400, {
        ok: false,
        error: 'Họ tên đại biểu quá dài.',
      });
      return;
    }
    if (guestUnit.length > 250) {
      sendJson(res, 400, {
        ok: false,
        error: 'Tên đơn vị / chức vụ tối đa 250 ký tự.',
      });
      return;
    }

    const rawLate = Number(body.lateMinutes);
    const lateMinutes =
      rsvp === 'yes' && Number.isFinite(rawLate) && rawLate > 0
        ? Math.min(480, Math.floor(rawLate))
        : 0;

    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (note.length > 500) {
      sendJson(res, 400, {
        ok: false,
        error: 'Ghi chú tối đa 500 ký tự.',
      });
      return;
    }

    const spreadsheetId =
      typeof body.spreadsheetId === 'string' && body.spreadsheetId.trim()
        ? body.spreadsheetId.trim()
        : defaultSpreadsheetId;
    const sheetTitle =
      typeof body.sheetTitle === 'string' ? body.sheetTitle.trim() : '';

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

      const rawText = await upstreamRes.text();
      const parsed = parseAppsScriptJson(rawText);

      if (!parsed) {
        sendJson(res, 502, {
          ok: false,
          configured: true,
          error:
            'Google Apps Script trả về trang HTML thay vì JSON. Hãy kiểm tra quyền truy cập Web App là "Bất kỳ ai (Anyone)".',
        });
        return;
      }

      if (!upstreamRes.ok || parsed.ok !== true) {
        sendJson(res, 502, {
          ok: false,
          configured: true,
          error:
            typeof parsed.error === 'string' && parsed.error
              ? parsed.error
              : `Không thể ghi dữ liệu lên Google Sheets (${upstreamRes.status}).`,
        });
        return;
      }

      sendJson(res, 200, {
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
      return;
    } catch (err) {
      sendJson(res, 502, {
        ok: false,
        configured: true,
        error:
          err instanceof Error
            ? `Lỗi đồng bộ Google Sheets: ${err.message}`
            : 'Lỗi đồng bộ Google Sheets.',
      });
      return;
    }
  }

  sendJson(res, 405, { ok: false, error: 'Phương thức không được hỗ trợ.' });
}
