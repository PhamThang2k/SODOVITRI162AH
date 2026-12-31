export interface SheetGuest {
  id: string;
  rowNumber: number; // 1-indexed row number in Google Sheet
  name: string; // Formatted: "Đồng chí/Bà/Đại diện [cấp bậc nếu có] Họ và tên"
  salutation?: string;
  rank?: string;
  fullName?: string;
  title: string;
  unit: string;
  inviteLevel?: string;
  region?: string;
  rsvp: 'yes' | 'no' | 'pending';
  lateMinutes: number;
  note: string;
  updatedAt: string;
}

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  sheets: SheetTabMeta[];
}

export interface SheetColumnMap {
  salutationIdx: number;
  rankIdx: number;
  nameIdx: number;
  titleIdx: number;
  unitIdx: number;
  inviteLevelIdx: number;
  yesIdx: number;
  noIdx: number;
  lateIdx: number;
  noteIdx: number;
  updatedAtIdx: number;
}

export interface LoadedSheetData {
  headers: string[];
  headerRowNumber: number; // 1-indexed header row in sheet
  columnMap: SheetColumnMap;
  missingColumns: string[];
  guests: SheetGuest[];
  rawRowCount: number;
}

export const DEFAULT_SPREADSHEET_ID = '1u32nVYPtzmFcMxWQKuE3Z7iulqxAJ6LFXZHFMGAGynU';

export interface BackendSyncStatus {
  configured: boolean;
  defaultSpreadsheetId: string;
}

export interface SubmitRsvpBackendPayload {
  mode?: 'update' | 'append';
  spreadsheetId?: string;
  sheetTitle?: string;
  rowNumber?: number;
  guestName: string;
  fullName?: string;
  guestUnit?: string;
  rsvp: 'yes' | 'no';
  lateMinutes: number;
  note: string;
}

export interface SubmitRsvpBackendResult {
  ok: boolean;
  configured?: boolean;
  rowNumber?: number;
  sheetTitle?: string;
  updatedAt?: string;
  error?: string;
}

export async function fetchBackendSyncStatus(): Promise<BackendSyncStatus> {
  try {
    const res = await fetch('/api/rsvp?statusOnly=1', { cache: 'no-store' });
    if (!res.ok) {
      return { configured: false, defaultSpreadsheetId: DEFAULT_SPREADSHEET_ID };
    }
    const data = await res.json();
    return {
      configured: Boolean(data?.configured),
      defaultSpreadsheetId:
        typeof data?.defaultSpreadsheetId === 'string' && data.defaultSpreadsheetId.trim()
          ? data.defaultSpreadsheetId.trim()
          : DEFAULT_SPREADSHEET_ID,
    };
  } catch {
    return { configured: false, defaultSpreadsheetId: DEFAULT_SPREADSHEET_ID };
  }
}

export async function loadGuestsFromBackend(
  spreadsheetId?: string,
  sheetTitle?: string
): Promise<(LoadedSheetData & { sheetTitle: string; spreadsheetId: string }) | null> {
  try {
    const params = new URLSearchParams();
    if (spreadsheetId) params.set('spreadsheetId', extractSpreadsheetId(spreadsheetId));
    if (sheetTitle) params.set('sheetTitle', sheetTitle);
    const qs = params.toString();
    const res = await fetch(qs ? `/api/rsvp?${qs}` : '/api/rsvp', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.ok || !Array.isArray(data.rows)) return null;
    const parsed = parseSheetRows(data.rows as string[][]);
    return {
      ...parsed,
      sheetTitle: typeof data.sheetTitle === 'string' ? data.sheetTitle : '',
      spreadsheetId:
        typeof data.spreadsheetId === 'string' && data.spreadsheetId
          ? data.spreadsheetId
          : spreadsheetId || DEFAULT_SPREADSHEET_ID,
    };
  } catch {
    return null;
  }
}

export async function submitGuestRsvpToBackend(
  payload: SubmitRsvpBackendPayload
): Promise<SubmitRsvpBackendResult> {
  try {
    const res = await fetch('/api/rsvp', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        configured: typeof data?.configured === 'boolean' ? data.configured : undefined,
        error:
          typeof data?.error === 'string' && data.error
            ? data.error
            : `Không thể đồng bộ lên Google Sheets (${res.status}).`,
      };
    }
    return {
      ok: true,
      configured: true,
      rowNumber: typeof data.rowNumber === 'number' ? data.rowNumber : payload.rowNumber,
      sheetTitle: typeof data.sheetTitle === 'string' ? data.sheetTitle : payload.sheetTitle,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Lỗi mạng khi đồng bộ Google Sheets: ${err.message}`
          : 'Lỗi mạng khi đồng bộ Google Sheets.',
    };
  }
}

export const REQUIRED_ATTENDANCE_COLUMNS = {
  yes: 'Có tham gia',
  no: 'Không tham gia',
  late: 'Đến muộn (phút)',
  note: 'Ghi chú',
  updatedAt: 'Cập nhật lần cuối',
} as const;

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
  }
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed.replace(/[^a-zA-Z0-9-_]/g, '');
}

export function columnIndexToLetter(index: number): string {
  let letter = '';
  let num = index + 1;
  while (num > 0) {
    const rem = (num - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    num = Math.floor((num - 1) / 26);
  }
  return letter;
}

function escapeSheetTitle(title: string): string {
  const escaped = title.replace(/'/g, "''");
  return `'${escaped}'`;
}

function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTruthyMark(value: string): boolean {
  const norm = normalizeHeader(value);
  if (!norm) return false;
  return (
    norm === 'x' ||
    norm === 'co' ||
    norm === 'yes' ||
    norm === 'true' ||
    norm === '1' ||
    norm === 'v' ||
    norm === 'co tham gia' ||
    norm === 'khong tham gia' ||
    norm === 'da xac nhan'
  );
}

function parseApiError(res: Response, bodyText: string): SheetsApiError {
  let msg = `Lỗi Google Sheets (${res.status})`;
  try {
    const parsed = JSON.parse(bodyText);
    if (parsed?.error?.message) {
      msg = parsed.error.message;
    }
  } catch {
    if (bodyText) msg = bodyText;
  }
  if (res.status === 401) {
    msg = 'Phiên đăng nhập Google đã hết hạn. Vui lòng đăng nhập lại.';
  } else if (res.status === 403) {
    msg = 'Tài khoản Google này chưa có quyền chỉnh sửa bảng tính. Hãy kiểm tra quyền chia sẻ (Editor) trên Google Sheets.';
  } else if (res.status === 404) {
    msg = 'Không tìm thấy Google Sheet. Vui lòng kiểm tra lại đường dẫn hoặc ID bảng tính.';
  }
  return new SheetsApiError(msg, res.status);
}

async function sheetsFetch(url: string, accessToken: string, options: RequestInit = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw parseApiError(res, text);
  }
  return text ? JSON.parse(text) : {};
}

export function detectColumns(headers: string[]): {
  columnMap: SheetColumnMap;
  missingColumns: string[];
} {
  const normalized = headers.map((h) => normalizeHeader(h || ''));

  const findIndex = (matcher: (h: string) => boolean): number =>
    normalized.findIndex((h) => h.length > 0 && matcher(h));

  const salutationIdx = findIndex(
    (h) =>
      h.includes('danh xung') ||
      h.includes('xung ho') ||
      h.includes('dong chi') ||
      h.includes('ong ba') ||
      h.includes('kinh gui') ||
      h.includes('tu cach') ||
      h.includes('dai tu') ||
      h.includes('salutation')
  );

  const rankIdx = findIndex(
    (h) =>
      h.includes('cap bac') ||
      h.includes('quan ham') ||
      h.includes('cap ham') ||
      h.includes('hoc ham') ||
      h === 'rank'
  );

  const nameIdx = findIndex(
    (h) =>
      h.includes('ho va ten') ||
      h.includes('ho ten') ||
      h.includes('ten dai bieu') ||
      h.includes('ten khach') ||
      h === 'ten' ||
      h.includes('full name') ||
      h === 'name'
  );

  const titleIdx = findIndex(
    (h) =>
      h.includes('chuc vu') ||
      h.includes('chuc danh') ||
      h.includes('vi tri') ||
      h.includes('title') ||
      h.includes('position')
  );

  const unitIdx = findIndex(
    (h) =>
      h.includes('don vi') ||
      h.includes('co quan') ||
      h.includes('to chuc') ||
      h.includes('unit') ||
      h.includes('organization')
  );

  const inviteLevelIdx = findIndex(
    (h) =>
      h.includes('cap moi') ||
      h.includes('don vi moi') ||
      h.includes('nguon moi') ||
      h.includes('invite level')
  );

  const noIdx = findIndex(
    (h) => h.includes('khong tham gia') || h.includes('vang') || h.includes('absent')
  );

  const yesIdx = findIndex(
    (h) =>
      !h.includes('khong') &&
      (h.includes('co tham gia') ||
        h === 'tham gia' ||
        h === 'co mat' ||
        h === 'attending')
  );

  const lateIdx = findIndex(
    (h) =>
      h.includes('den muon') ||
      h.includes('tre') ||
      h.includes('muon phut') ||
      h.includes('late')
  );

  const noteIdx = findIndex((h) => h.includes('ghi chu') || h === 'note' || h === 'notes');

  const updatedAtIdx = findIndex(
    (h) => h.includes('cap nhat') || h.includes('thoi gian') || h.includes('updated')
  );

  const missingColumns: string[] = [];
  if (yesIdx === -1) missingColumns.push(REQUIRED_ATTENDANCE_COLUMNS.yes);
  if (noIdx === -1) missingColumns.push(REQUIRED_ATTENDANCE_COLUMNS.no);
  if (lateIdx === -1) missingColumns.push(REQUIRED_ATTENDANCE_COLUMNS.late);

  const sttIdx = findIndex(
    (h) => h === 'stt' || h === 'tt' || h === 'so tt' || h === 'no'
  );

  let resolvedNameIdx = nameIdx;
  if (resolvedNameIdx === -1) {
    const firstNonStt = headers.findIndex(
      (_, idx) => idx !== sttIdx && idx !== salutationIdx && idx !== rankIdx
    );
    resolvedNameIdx = firstNonStt !== -1 ? firstNonStt : headers.length > 1 ? 1 : 0;
  }

  return {
    columnMap: {
      salutationIdx,
      rankIdx,
      nameIdx: resolvedNameIdx,
      titleIdx,
      unitIdx,
      inviteLevelIdx,
      yesIdx,
      noIdx,
      lateIdx,
      noteIdx,
      updatedAtIdx,
    },
    missingColumns,
  };
}

function scoreHeaderRow(row: string[]): number {
  let score = 0;
  let nonEmpty = 0;

  for (const cell of row) {
    const raw = String(cell ?? '').trim();
    if (!raw) continue;
    nonEmpty++;
    const h = normalizeHeader(raw);
    if (!h) continue;

    if (
      h.includes('ho va ten') ||
      h.includes('ho ten') ||
      h.includes('ten dai bieu') ||
      h.includes('ten khach') ||
      h === 'ten' ||
      h.includes('full name') ||
      h === 'name'
    ) {
      score += 6;
    } else if (
      h.includes('danh xung') ||
      h.includes('xung ho') ||
      h.includes('dong chi') ||
      h.includes('ong ba') ||
      h.includes('cap bac') ||
      h.includes('quan ham') ||
      h.includes('cap ham') ||
      h.includes('chuc vu') ||
      h.includes('chuc danh') ||
      h.includes('title') ||
      h.includes('position')
    ) {
      score += 4;
    } else if (
      h.includes('don vi') ||
      h.includes('co quan') ||
      h.includes('to chuc') ||
      h.includes('unit') ||
      h.includes('organization')
    ) {
      score += 4;
    } else if (h === 'stt' || h === 'tt' || h === 'so tt') {
      score += 3;
    } else if (
      h.includes('co tham gia') ||
      h.includes('khong tham gia') ||
      h.includes('den muon') ||
      h.includes('ghi chu')
    ) {
      score += 3;
    }
  }

  // Strongly prefer multi-column header rows over single-cell title banners
  if (nonEmpty < 2) return score > 0 ? 1 : 0;
  return score;
}

const BLOCKED_EXACT_NAMES = new Set([
  'stt',
  'tt',
  'so tt',
  'ho va ten',
  'ho ten',
  'ten',
  'ten dai bieu',
  'ten khach',
  'ten khach moi',
  'chuc vu',
  'chuc danh',
  'cap bac',
  'quan ham',
  'danh xung',
  'xung ho',
  'don vi',
  'co quan',
  'ghi chu',
  'chu y',
  'luu y',
  'tong',
  'tong cong',
  'cong',
  'trong',
  'du phong',
  'bo sung',
  'ky ten',
  'nguoi lap',
  'nguoi ky',
  'phu trach',
  'ban to chuc',
  'le tan',
  'hau can',
  'lai xe',
  'phuc vu',
  'da duyet',
  'phe duyet',
  'khach moi',
  'dai bieu',
  'thanh phan',
  'khong ro',
  'n a',
  'none',
]);

const NON_GUEST_PREFIXES = [
  'danh sach',
  'khu vuc',
  'chuong trinh',
  'tong hop',
  'tong cong',
  'tong so',
  'phan ',
  'muc ',
  'nhom ',
  'khoi ',
  'cum ',
  'tp ',
  'tp.',
  'thanh pho ',
  'tinh ',
  'huyen ',
  'quan ',
  'thi xa ',
  'phuong ',
  'xa ',
  'co quan ',
  'bo phan ',
  'vung ',
  'mien ',
  'cac don vi',
  'cac co quan',
  'cac dai bieu',
  'cac khach moi',
  'khach moi ',
  'dai bieu ',
  'thanh phan ',
  'ban to chuc',
  'nguoi lap',
  'ky ten',
  'ghi chu',
  'luu y',
  'chu y',
  'de nghi',
  'thoi gian',
  'dia diem',
  'so do',
  'ban so',
  'hang ghe',
  'ngay ',
  'thang ',
  'nam ',
  'kinh gui',
  'kinh moi',
  'bang ',
  'tieu de',
  'du phong',
  'da xac nhan',
  'chua xac nhan',
  'doi tuong',
  'dia phuong',
  'don vi ',
];

const GUEST_START_PATTERN =
  /^(dong chi|d\/c|dc|ong|ba|anh|chi|co|chu|bac|dai dien|dai tuong|thuong tuong|trung tuong|thieu tuong|do doc|pho do doc|chuan do doc|dai ta|thuong ta|trung ta|thieu ta|dai uy|thuong uy|trung uy|thieu uy|gs|pgs|ts|ths|bs|ks|nha giao|nghe si|nsnd|nsut|ahllvt)(\b|\.|\/|\s)/i;

const JOB_TITLE_KEYWORDS = [
  'bo truong',
  'thu truong',
  'tu lenh',
  'pho tu lenh',
  'chinh uy',
  'pho chinh uy',
  'lu doan truong',
  'pho lu doan truong',
  'su doan truong',
  'pho su doan truong',
  'trung doan truong',
  'hai doan truong',
  'cuc truong',
  'pho cuc truong',
  'vu truong',
  'pho vu truong',
  'truong phong',
  'pho phong',
  'truong ban',
  'pho ban',
  'chu nhiem',
  'pho chu nhiem',
  'tham muu truong',
  'pho tham muu truong',
  'chi huy truong',
  'pho chi huy truong',
  'giam doc',
  'pho giam doc',
  'chu tich',
  'pho chu tich',
  'bi thu',
  'pho bi thu',
  'uy vien',
  'thuyen truong',
  'chinh tri vien',
  'doi truong',
  'tram truong',
  'tong bien tap',
  'pho tong bien tap',
  'chanh van phong',
  'pho chanh van phong',
  'nguyen ',
  'phu trach',
  'quyen ',
  'thu ky',
  'tro ly',
  'can bo',
  'chuyen vien',
  'phong vien',
  'nha bao',
  'bao cao vien',
  'bac si',
  'ky su',
  'giang vien',
  'hieu truong',
  'pho hieu truong',
  'tong giam doc',
  'pho tong giam doc',
  'truong khoa',
  'pho khoa',
  'vien truong',
  'pho vien truong',
  'chinh tri',
  'tham muu',
  'hau can',
  'ky thuat',
];

function looksLikeJobTitle(text: string): boolean {
  const norm = normalizeHeader(text);
  if (!norm) return false;
  return JOB_TITLE_KEYWORDS.some((kw) => norm === kw.trim() || norm.includes(kw));
}

export function splitNameAndTitle(raw: string): { namePart: string; titlePart: string } {
  const normalized = raw.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized) return { namePart: '', titlePart: '' };

  // Prefer explicit dash separator (e.g. "Thượng tướng Phạm Hoài Nam - Uỷ viên BCHTW Đảng, UVTV QUTW, Thứ trưởng Bộ Quốc phòng")
  const dashMatch = normalized.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch && dashMatch[1] && dashMatch[2] && /\p{L}/u.test(dashMatch[1])) {
    return {
      namePart: dashMatch[1].trim(),
      titlePart: dashMatch[2].replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim(),
    };
  }

  // Semicolon or comma followed by recognizable job title keywords
  const sepRegex = /([;,])\s*/;
  const idx = normalized.search(sepRegex);
  if (idx !== -1) {
    const first = normalized.slice(0, idx).trim();
    const rest = normalized.slice(idx + 1).trim();
    if (first && rest && /\p{L}/u.test(first) && looksLikeJobTitle(rest)) {
      return {
        namePart: first,
        titlePart: rest.replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim(),
      };
    }
  }

  return { namePart: normalized, titlePart: '' };
}

export function stripJobTitleFromName(raw: string): string {
  let result = splitNameAndTitle(raw).namePart;
  if (!result) return '';

  // Remove trailing parenthetical info such as "(Giám đốc)" or "(Nguyên Tư lệnh)"
  const parenStripped = result.replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (parenStripped && /\p{L}/u.test(parenStripped)) {
    const inside = result.match(/\(([^)]*)\)\s*$/)?.[1] || '';
    if (looksLikeJobTitle(inside) || inside.length > 0) {
      result = parenStripped;
    }
  }

  return result.replace(/[,;:\s-]+$/, '').trim();
}

export function formatGuestFullLine(name: string, title?: string): string {
  const cleanName = name.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanTitle = (title || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[-–—,\s]+/, '')
    .trim();

  if (!cleanTitle) return cleanName;
  const normName = normalizeHeader(cleanName);
  const normTitle = normalizeHeader(cleanTitle);
  if (!normTitle || normName.includes(normTitle)) return cleanName;

  return `${cleanName} - ${cleanTitle}`;
}

function isSectionOrCountHeading(rawText: string): boolean {
  const trimmed = rawText.replace(/\s+/g, ' ').trim();
  if (!trimmed) return true;

  // Starts with uppercase Roman numeral section numbering (e.g. "I. KHU VỰC 1...", "VI. KHÁCH MỜI BỔ SUNG:")
  if (/^[IVXLCDM]+\s*[.)]\s+/.test(trimmed)) return true;

  // Contains colon followed by number (e.g. "TP. HÀ NỘI: 36 ĐẠI BIỂU", "Cơ quan Trung ương: 02")
  if (/:\s*\d+/.test(trimmed)) return true;

  // Ends with ": <number>" or standalone count like "36 đại biểu", "02 khách", "106 ĐB"
  if (/\d+\s*(đại biểu|khách|người|suất|bàn|đ\/c|đồng chí|đb)\b/i.test(trimmed)) return true;

  // Contains semicolon-separated count lists (e.g. "BẮC NINH: 01; HƯNG YÊN...")
  if (/[;:]\s*\d+/.test(trimmed)) return true;

  // Ends with a bare colon + optional spaces (section label like "Danh sách:", "Cơ quan:")
  if (/:\s*$/.test(trimmed)) return true;

  // Ends with standalone count digits like "Cơ quan Trung ương 02"
  // (but allow explicit "Tên - Chức vụ/Đơn vị" entries and unit/room numbers such as "Phòng 1", "Lữ đoàn 162", "Vùng 4")
  const hasExplicitDashSeparator = /^.+?\s+[-–—]\s+.+$/.test(trimmed);
  const norm = normalizeHeader(trimmed);
  if (
    !hasExplicitDashSeparator &&
    !norm.startsWith('dai dien') &&
    !norm.startsWith('dong chi') &&
    !norm.startsWith('d c') &&
    !norm.startsWith('ba ') &&
    !norm.startsWith('ong ') &&
    !/\b(phong|ban|lu doan|vung|cuc|to|doi|kho|tram|hai doan|hai doi|tieu doan|trung doan|su doan|trung tam|phuong|quan|xa|khu|vien|e|f|b)\s*\d+$/.test(
      norm
    ) &&
    /\s+\d{1,3}$/.test(norm)
  ) {
    return true;
  }

  return false;
}

export function cleanAndValidateGuestName(raw: string, _hasTitleOrUnit: boolean): string | null {
  const original = raw.replace(/\s+/g, ' ').trim();
  if (!original) return null;

  // Reject section/region/count headings BEFORE stripping parentheses or punctuation!
  // (Prevents "I. KHU VỰC 1: 106 ĐẠI BIỂU (...)" from losing its parenthetical text and slipping through)
  if (isSectionOrCountHeading(original)) return null;

  // Strip accidental leading list numbering like "1. " or "12) "
  let name = original.replace(/^\d+\s*[.)]\s+/, '').trim();
  if (!name) return null;

  // Reject again if numbering masked a heading
  if (isSectionOrCountHeading(name)) return null;

  // Strip trailing job-title info if embedded inside the name cell
  name = stripJobTitleFromName(name);
  if (!name) return null;

  // Must contain at least one letter (rejects "1", "2", "-", phone numbers, dates)
  if (!/\p{L}/u.test(name)) return null;
  if (/^[\d\s+().,/-]+$/.test(name)) return null;

  // Reject Roman numeral section headers ("I", "II", "III", "IV.", ...)
  if (/^[IVXLCDM]+\.?$/i.test(name)) return null;

  // Reject single-letter section labels ("A.", "B.") or very short noise (< 2 letters)
  const letterCount = (name.match(/\p{L}/gu) || []).length;
  if (letterCount < 2) return null;
  if (/^[A-Z]\.?$/i.test(name)) return null;

  // Reject email addresses or URLs
  if (name.includes('@') || /^https?:\/\//i.test(name)) return null;

  const norm = normalizeHeader(name);
  if (!norm) return null;

  // Explicit check for "Đại diện ..." vs generic non-guest headings
  const isRepresentative = norm.startsWith('dai dien');
  const hasGuestPrefix = GUEST_START_PATTERN.test(norm);

  // Reject exact header/summary labels
  if (!isRepresentative && BLOCKED_EXACT_NAMES.has(norm)) return null;

  // Reject region/group/header prefixes (ALWAYS — even if another column has text!)
  if (
    !isRepresentative &&
    !hasGuestPrefix &&
    NON_GUEST_PREFIXES.some(
      (prefix) => norm.startsWith(prefix) || original.toLowerCase().startsWith(prefix)
    )
  ) {
    return null;
  }

  // Always reject obvious banner headings
  if (
    norm.startsWith('danh sach') ||
    norm.startsWith('khu vuc') ||
    norm.startsWith('tong cong') ||
    norm.startsWith('tong so') ||
    norm.startsWith('stt ') ||
    norm === 'ho va ten'
  ) {
    return null;
  }

  // Reject rows containing ':' (usually labels/headings)
  if (name.includes(':')) {
    return null;
  }

  return name;
}

export function formatGuestDisplayName(
  salutation: string,
  rank: string,
  fullName: string
): string {
  const cleanSalutation = salutation.replace(/\s+/g, ' ').trim();
  const cleanRank = rank.replace(/\s+/g, ' ').trim();
  const cleanFullName = stripJobTitleFromName(fullName.replace(/\s+/g, ' ').trim());

  const normSalutation = normalizeHeader(cleanSalutation);
  const normRank = normalizeHeader(cleanRank);
  const normName = normalizeHeader(cleanFullName);

  const parts: string[] = [];

  if (
    cleanSalutation &&
    normSalutation &&
    !normName.startsWith(normSalutation) &&
    (!normRank || !normRank.startsWith(normSalutation))
  ) {
    parts.push(cleanSalutation);
  }

  // Include rank only if it's truly a rank (skip if mistakenly holding a job title)
  if (cleanRank && normRank && !normName.startsWith(normRank) && !looksLikeJobTitle(cleanRank)) {
    parts.push(cleanRank);
  }

  if (cleanFullName) {
    parts.push(cleanFullName);
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export async function fetchSpreadsheetMeta(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMeta> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=spreadsheetId,properties.title,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))`;
  const data = await sheetsFetch(url, accessToken);
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Bảng tính không tên',
    sheets: (data.sheets || []).map((s: any) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || 'Sheet1',
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
      columnCount: s.properties?.gridProperties?.columnCount ?? 26,
    })),
  };
}

function parseCsvToRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (csvText[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

export function parseSheetRows(rows: string[][]): LoadedSheetData {
  if (rows.length === 0) {
    return {
      headers: [],
      headerRowNumber: 1,
      columnMap: {
        salutationIdx: -1,
        rankIdx: -1,
        nameIdx: 1,
        titleIdx: 2,
        unitIdx: 3,
        inviteLevelIdx: -1,
        yesIdx: -1,
        noIdx: -1,
        lateIdx: -1,
        noteIdx: -1,
        updatedAtIdx: -1,
      },
      missingColumns: [
        REQUIRED_ATTENDANCE_COLUMNS.yes,
        REQUIRED_ATTENDANCE_COLUMNS.no,
        REQUIRED_ATTENDANCE_COLUMNS.late,
      ],
      guests: [],
      rawRowCount: 0,
    };
  }

  return parseNonEmptySheetRows(rows);
}

export async function loadGuestsFromPublicSheet(
  spreadsheetId: string,
  sheetTitle?: string
): Promise<LoadedSheetData> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  if (!cleanId) {
    throw new SheetsApiError('Mã bảng tính Google Sheet không hợp lệ.', 400);
  }
  if (!sheetTitle) {
    try {
      const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(cleanId)}/export?format=csv`;
      const exportRes = await fetch(exportUrl, { cache: 'no-store' });
      if (exportRes.ok) {
        const exportType = exportRes.headers.get('content-type') || '';
        const exportText = await exportRes.text();
        if (!exportType.includes('text/html') && !exportText.trimStart().startsWith('<!DOCTYPE')) {
          const rows = parseCsvToRows(exportText);
          if (rows.length > 0) return parseSheetRows(rows);
        }
      }
    } catch {
      // Fall back to gviz endpoint below
    }
  }
  const params = new URLSearchParams({ tqx: 'out:csv' });
  if (sheetTitle) {
    params.set('sheet', sheetTitle);
  }
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(cleanId)}/gviz/tq?${params.toString()}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new SheetsApiError(
      'Không thể tự động đọc Google Sheet (kiểm tra quyền chia sẻ: Bất kỳ ai có đường liên kết đều xem được).',
      res.status
    );
  }
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  if (contentType.includes('text/html') || text.trimStart().startsWith('<!DOCTYPE')) {
    throw new SheetsApiError(
      'Google Sheet chưa bật chia sẻ công khai chế độ xem.',
      403
    );
  }
  const rows = parseCsvToRows(text);
  return parseSheetRows(rows);
}

export async function loadGuestsFromSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<LoadedSheetData> {
  const range = encodeURIComponent(`${escapeSheetTitle(sheetTitle)}!A1:ZZ`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${range}`;
  const data = await sheetsFetch(url, accessToken);
  const rows: string[][] = data.values || [];
  return parseSheetRows(rows);
}

function parseNonEmptySheetRows(rows: string[][]): LoadedSheetData {
  // Detect the real column header row (skips merged/single-cell title banners like "DANH SÁCH KHÁCH MỜI...")
  let headerRowIndex = 0;
  let bestScore = -1;
  const maxScan = Math.min(15, rows.length);
  for (let i = 0; i < maxScan; i++) {
    const score = scoreHeaderRow(rows[i] || []);
    if (score > bestScore) {
      bestScore = score;
      headerRowIndex = i;
    }
  }

  const headers = (rows[headerRowIndex] || []).map((c) => String(c ?? '').trim());
  const { columnMap, missingColumns } = detectColumns(headers);

  // If header keyword didn't match a name column, pick the column in data rows that contains actual names (not numbers)
  const hasExplicitNameHeader = headers.some((h) => {
    const n = normalizeHeader(h || '');
    return (
      n.includes('ho va ten') ||
      n.includes('ho ten') ||
      n.includes('ten dai bieu') ||
      n.includes('ten khach') ||
      n === 'ten' ||
      n.includes('full name') ||
      n === 'name'
    );
  });

  if (!hasExplicitNameHeader) {
    const maxCols = Math.max(
      headers.length,
      ...rows.slice(headerRowIndex + 1, headerRowIndex + 11).map((r) => r.length),
      0
    );
    let bestNameCol = columnMap.nameIdx;
    let bestNameScore = -1;
    for (let col = 0; col < maxCols; col++) {
      let colScore = 0;
      for (let r = headerRowIndex + 1; r < Math.min(rows.length, headerRowIndex + 16); r++) {
        const val = String((rows[r] || [])[col] ?? '').trim();
        if (!val) continue;
        if (/\p{L}/u.test(val) && !/^\d+$/.test(val)) {
          colScore += val.includes(' ') ? 3 : 1;
        }
      }
      if (colScore > bestNameScore) {
        bestNameScore = colScore;
        bestNameCol = col;
      }
    }
    columnMap.nameIdx = bestNameCol;
  }

  const guests: SheetGuest[] = [];
  let currentRegion = '';
  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const rawSalutation =
      columnMap.salutationIdx !== -1 ? String(row[columnMap.salutationIdx] ?? '').trim() : '';
    const rawRank =
      columnMap.rankIdx !== -1 ? String(row[columnMap.rankIdx] ?? '').trim() : '';
    const rawName = String(row[columnMap.nameIdx] ?? '').trim();

    // Track uppercase Roman-numeral region heading (e.g. "I. KHU VỰC 1: ...", "VI. KHÁCH MỜI BỔ SUNG:")
    // Case-sensitive so sub-headings like "c) VŨNG TÀU: 08 ĐẠI BIỂU" remain inside IV. KHU VỰC 4
    if (rawName && /^[IVXLCDM]+\s*[.)]\s+/.test(rawName)) {
      const normHeading = normalizeHeader(rawName);
      if (
        normHeading.includes('khu vuc') ||
        normHeading.includes('khach moi bo sung') ||
        rawName.includes(':') ||
        /\d+\s*(đại biểu|khách|người)/i.test(rawName)
      ) {
        const shortLabel = rawName
          .replace(/[\r\n]+/g, ' ')
          .replace(/\s+/g, ' ')
          .split(/[:(]/)[0]
          .trim();
        if (shortLabel) {
          currentRegion = shortLabel;
        }
        continue;
      }
    }

    const sheetTitleCol =
      columnMap.titleIdx !== -1
        ? String(row[columnMap.titleIdx] ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
        : '';
    const unit =
      columnMap.unitIdx !== -1
        ? String(row[columnMap.unitIdx] ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
        : '';
    const inviteLevel =
      columnMap.inviteLevelIdx !== -1
        ? String(row[columnMap.inviteLevelIdx] ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
        : '';

    const yesRaw = columnMap.yesIdx !== -1 ? String(row[columnMap.yesIdx] ?? '').trim() : '';
    const noRaw = columnMap.noIdx !== -1 ? String(row[columnMap.noIdx] ?? '').trim() : '';
    const lateRaw = columnMap.lateIdx !== -1 ? String(row[columnMap.lateIdx] ?? '').trim() : '';
    const note = columnMap.noteIdx !== -1 ? String(row[columnMap.noteIdx] ?? '').trim() : '';
    const updatedAt =
      columnMap.updatedAtIdx !== -1 ? String(row[columnMap.updatedAtIdx] ?? '').trim() : '';

    const hasNumericStt =
      columnMap.nameIdx > 0 && /^\d+$/.test(String(row[0] ?? '').trim());
    const hasConfirmedGuestSignal =
      hasNumericStt || Boolean(inviteLevel) || isTruthyMark(yesRaw) || isTruthyMark(noRaw);

    const { titlePart } = splitNameAndTitle(rawName);
    const mergedTitle = (() => {
      const cleanSheetTitle = sheetTitleCol.replace(/\s*,\s*/g, ', ').trim();
      if (titlePart && cleanSheetTitle) {
        const nt1 = normalizeHeader(titlePart);
        const nt2 = normalizeHeader(cleanSheetTitle);
        if (nt1.includes(nt2)) return titlePart;
        if (nt2.includes(nt1)) return cleanSheetTitle;
        return `${titlePart}, ${cleanSheetTitle}`;
      }
      return titlePart || cleanSheetTitle;
    })();

    let fullName = cleanAndValidateGuestName(
      rawName,
      Boolean(rawSalutation || rawRank || mergedTitle || unit)
    );
    if (!fullName && hasConfirmedGuestSignal && rawName) {
      const candidate = stripJobTitleFromName(
        rawName.replace(/[\r\n]+/g, ' ').replace(/^\d+\s*[.)]\s+/, '').trim()
      );
      const letterCount = (candidate.match(/\p{L}/gu) || []).length;
      if (letterCount >= 2 && !BLOCKED_EXACT_NAMES.has(normalizeHeader(candidate))) {
        fullName = candidate;
      }
    }
    if (!fullName) continue;

    const name = formatGuestDisplayName(rawSalutation, rawRank, fullName);

    let rsvp: 'yes' | 'no' | 'pending' = 'pending';
    if (isTruthyMark(yesRaw)) {
      rsvp = 'yes';
    } else if (isTruthyMark(noRaw)) {
      rsvp = 'no';
    }

    const parsedLate = parseInt(lateRaw.replace(/[^\d]/g, ''), 10);
    const lateMinutes = Number.isFinite(parsedLate) && parsedLate > 0 ? parsedLate : 0;

    guests.push({
      id: String(i + 1), // row-based stable id
      rowNumber: i + 1,
      name,
      salutation: rawSalutation,
      rank: rawRank,
      fullName,
      title: mergedTitle,
      unit,
      inviteLevel,
      region: currentRegion,
      rsvp,
      lateMinutes: rsvp === 'yes' ? lateMinutes : 0,
      note,
      updatedAt,
    });
  }

  return {
    headers,
    headerRowNumber: headerRowIndex + 1,
    columnMap,
    missingColumns,
    guests,
    rawRowCount: rows.length,
  };
}

export async function ensureAttendanceColumns(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  currentHeaders: string[],
  headerRowNumber = 1
): Promise<{ headers: string[]; columnMap: SheetColumnMap; addedColumns: string[] }> {
  const nextHeaders = [...currentHeaders];
  const { columnMap } = detectColumns(nextHeaders);
  const addedColumns: string[] = [];

  const ensureCol = (idx: number, label: string): number => {
    if (idx !== -1) return idx;
    const newIdx = nextHeaders.length;
    nextHeaders.push(label);
    addedColumns.push(label);
    return newIdx;
  };

  const yesIdx = ensureCol(columnMap.yesIdx, REQUIRED_ATTENDANCE_COLUMNS.yes);
  const noIdx = ensureCol(columnMap.noIdx, REQUIRED_ATTENDANCE_COLUMNS.no);
  const lateIdx = ensureCol(columnMap.lateIdx, REQUIRED_ATTENDANCE_COLUMNS.late);
  const noteIdx = ensureCol(columnMap.noteIdx, REQUIRED_ATTENDANCE_COLUMNS.note);
  const updatedAtIdx = ensureCol(columnMap.updatedAtIdx, REQUIRED_ATTENDANCE_COLUMNS.updatedAt);

  if (addedColumns.length > 0) {
    const startCol = columnIndexToLetter(currentHeaders.length);
    const endCol = columnIndexToLetter(nextHeaders.length - 1);
    const a1Range = `${escapeSheetTitle(sheetTitle)}!${startCol}${headerRowNumber}:${endCol}${headerRowNumber}`;
    const range = encodeURIComponent(a1Range);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}?valueInputOption=USER_ENTERED`;

    await sheetsFetch(url, accessToken, {
      method: 'PUT',
      body: JSON.stringify({
        range: a1Range,
        majorDimension: 'ROWS',
        values: [addedColumns],
      }),
    });
  }

  return {
    headers: nextHeaders,
    columnMap: {
      ...columnMap,
      yesIdx,
      noIdx,
      lateIdx,
      noteIdx,
      updatedAtIdx,
    },
    addedColumns,
  };
}

export async function updateGuestRsvpInSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  currentHeaders: string[],
  currentColumnMap: SheetColumnMap,
  guestRowNumber: number,
  payload: {
    rsvp: 'yes' | 'no';
    lateMinutes: number;
    note: string;
    updatedAt: string;
  },
  headerRowNumber = 1
): Promise<{ headers: string[]; columnMap: SheetColumnMap }> {
  let headers = currentHeaders;
  let columnMap = currentColumnMap;

  if (
    columnMap.yesIdx === -1 ||
    columnMap.noIdx === -1 ||
    columnMap.lateIdx === -1 ||
    columnMap.noteIdx === -1 ||
    columnMap.updatedAtIdx === -1
  ) {
    const ensured = await ensureAttendanceColumns(
      accessToken,
      spreadsheetId,
      sheetTitle,
      currentHeaders,
      headerRowNumber
    );
    headers = ensured.headers;
    columnMap = ensured.columnMap;
  }

  const sheetPrefix = escapeSheetTitle(sheetTitle);
  const yesVal = payload.rsvp === 'yes' ? 'X' : '';
  const noVal = payload.rsvp === 'no' ? 'X' : '';
  const lateVal =
    payload.rsvp === 'yes' && payload.lateMinutes > 0 ? payload.lateMinutes : '';

  const data = [
    {
      range: `${sheetPrefix}!${columnIndexToLetter(columnMap.yesIdx)}${guestRowNumber}`,
      values: [[yesVal]],
    },
    {
      range: `${sheetPrefix}!${columnIndexToLetter(columnMap.noIdx)}${guestRowNumber}`,
      values: [[noVal]],
    },
    {
      range: `${sheetPrefix}!${columnIndexToLetter(columnMap.lateIdx)}${guestRowNumber}`,
      values: [[lateVal]],
    },
    {
      range: `${sheetPrefix}!${columnIndexToLetter(columnMap.noteIdx)}${guestRowNumber}`,
      values: [[payload.note]],
    },
    {
      range: `${sheetPrefix}!${columnIndexToLetter(columnMap.updatedAtIdx)}${guestRowNumber}`,
      values: [[payload.updatedAt]],
    },
  ];

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values:batchUpdate`;

  await sheetsFetch(url, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data,
    }),
  });

  return { headers, columnMap };
}

export async function createGoogleSheetFromRows(
  accessToken: string,
  spreadsheetTitle: string,
  rawRows: string[][]
): Promise<{ spreadsheetId: string; title: string; sheetTitle: string }> {
  const sheetTitle = 'Danh sách đại biểu';
  const createUrl = 'https://sheets.googleapis.com/v4/spreadsheets';
  const created = await sheetsFetch(createUrl, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: spreadsheetTitle },
      sheets: [{ properties: { title: sheetTitle } }],
    }),
  });

  const spreadsheetId: string = created.spreadsheetId;

  const baseHeaders = rawRows.length > 0 ? rawRows[0].map((h) => String(h ?? '').trim()) : ['STT', 'Họ và Tên', 'Chức Vụ', 'Đơn Vị'];
  const { columnMap } = detectColumns(baseHeaders);
  const finalHeaders = [...baseHeaders];

  if (columnMap.yesIdx === -1) finalHeaders.push(REQUIRED_ATTENDANCE_COLUMNS.yes);
  if (columnMap.noIdx === -1) finalHeaders.push(REQUIRED_ATTENDANCE_COLUMNS.no);
  if (columnMap.lateIdx === -1) finalHeaders.push(REQUIRED_ATTENDANCE_COLUMNS.late);
  if (columnMap.noteIdx === -1) finalHeaders.push(REQUIRED_ATTENDANCE_COLUMNS.note);
  if (columnMap.updatedAtIdx === -1) finalHeaders.push(REQUIRED_ATTENDANCE_COLUMNS.updatedAt);

  const bodyRows = rawRows.slice(1).map((r) => {
    const padded = [...r.map((cell) => (cell === null || cell === undefined ? '' : String(cell)))];
    while (padded.length < finalHeaders.length) {
      padded.push('');
    }
    return padded;
  });

  const values = [finalHeaders, ...bodyRows];
  const endCol = columnIndexToLetter(finalHeaders.length - 1);
  const range = `${escapeSheetTitle(sheetTitle)}!A1:${endCol}${values.length}`;

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );

  return { spreadsheetId, title: spreadsheetTitle, sheetTitle };
}

export async function syncAllRsvpsToSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  currentHeaders: string[],
  currentColumnMap: SheetColumnMap,
  guests: SheetGuest[],
  headerRowNumber = 1
): Promise<{ headers: string[]; columnMap: SheetColumnMap; updatedCount: number }> {
  let headers = currentHeaders;
  let columnMap = currentColumnMap;

  if (
    columnMap.yesIdx === -1 ||
    columnMap.noIdx === -1 ||
    columnMap.lateIdx === -1 ||
    columnMap.noteIdx === -1 ||
    columnMap.updatedAtIdx === -1
  ) {
    const ensured = await ensureAttendanceColumns(
      accessToken,
      spreadsheetId,
      sheetTitle,
      currentHeaders,
      headerRowNumber
    );
    headers = ensured.headers;
    columnMap = ensured.columnMap;
  }

  const sheetPrefix = escapeSheetTitle(sheetTitle);
  const data: { range: string; values: (string | number)[][] }[] = [];

  guests.forEach((guest) => {
    if (!guest.rowNumber || guest.rowNumber < 2) return;
    const yesVal = guest.rsvp === 'yes' ? 'X' : '';
    const noVal = guest.rsvp === 'no' ? 'X' : '';
    const lateVal =
      guest.rsvp === 'yes' && guest.lateMinutes > 0 ? guest.lateMinutes : '';

    data.push(
      {
        range: `${sheetPrefix}!${columnIndexToLetter(columnMap.yesIdx)}${guest.rowNumber}`,
        values: [[yesVal]],
      },
      {
        range: `${sheetPrefix}!${columnIndexToLetter(columnMap.noIdx)}${guest.rowNumber}`,
        values: [[noVal]],
      },
      {
        range: `${sheetPrefix}!${columnIndexToLetter(columnMap.lateIdx)}${guest.rowNumber}`,
        values: [[lateVal]],
      },
      {
        range: `${sheetPrefix}!${columnIndexToLetter(columnMap.noteIdx)}${guest.rowNumber}`,
        values: [[guest.note || '']],
      },
      {
        range: `${sheetPrefix}!${columnIndexToLetter(columnMap.updatedAtIdx)}${guest.rowNumber}`,
        values: [[guest.updatedAt || '']],
      }
    );
  });

  if (data.length > 0) {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`;
    await sheetsFetch(url, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data,
      }),
    });
  }

  return { headers, columnMap, updatedCount: guests.filter((g) => g.rowNumber >= 2).length };
}

