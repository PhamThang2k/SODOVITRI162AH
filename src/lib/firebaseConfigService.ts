import { getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const PBKDF2_ITERATIONS = 100_000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 10;

let failedCount = 0;
let rateLimitResetAt = 0;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface SharedSheetSettings {
  spreadsheetId: string;
  activeSheetTitle: string;
}

interface AdminAuthRecord {
  saltHex: string;
  hashHex: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(hex.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveHashHex(password: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Trình duyệt không hỗ trợ mã hóa mật khẩu (vui lòng mở qua HTTPS).');
  }
  const encoder = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function createEphemeralToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return `fb:${bytesToHex(bytes)}`;
}

export function isPermissionDeniedError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
}

export async function fetchSharedSheetSettings(): Promise<SharedSheetSettings | null> {
  const path = 'settings/sheet';
  try {
    const snap = await getDoc(doc(db, 'settings', 'sheet'));
    if (!snap.exists()) return null;
    const data = snap.data();
    const spreadsheetId = typeof data?.spreadsheetId === 'string' ? data.spreadsheetId.trim() : '';
    const activeSheetTitle =
      typeof data?.activeSheetTitle === 'string' ? data.activeSheetTitle.trim() : '';
    if (!spreadsheetId) return null;
    return { spreadsheetId, activeSheetTitle };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.GET, path);
    }
    return null;
  }
}

export async function saveSharedSheetSettings(
  spreadsheetId: string,
  activeSheetTitle: string
): Promise<void> {
  const path = 'settings/sheet';
  try {
    await setDoc(doc(db, 'settings', 'sheet'), {
      spreadsheetId: spreadsheetId.trim(),
      activeSheetTitle: activeSheetTitle.trim(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function fetchAdminAuthRecord(): Promise<AdminAuthRecord | null> {
  const path = 'settings/adminAuth';
  try {
    const snap = await getDoc(doc(db, 'settings', 'adminAuth'));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (
      typeof data?.saltHex === 'string' &&
      typeof data?.hashHex === 'string' &&
      data.saltHex.length >= 32 &&
      data.hashHex.length >= 64
    ) {
      return { saltHex: data.saltHex, hashHex: data.hashHex };
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function checkSharedAdminPasswordConfigured(): Promise<boolean> {
  const record = await fetchAdminAuthRecord();
  return record !== null;
}

export async function verifySharedAdminPassword(
  password: string
): Promise<{ ok: boolean; token?: string; error?: string; notConfigured?: boolean }> {
  const now = Date.now();
  if (rateLimitResetAt && now > rateLimitResetAt) {
    failedCount = 0;
    rateLimitResetAt = 0;
  }
  if (failedCount >= MAX_FAILED_ATTEMPTS) {
    return {
      ok: false,
      error: 'Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
    };
  }

  const record = await fetchAdminAuthRecord();
  if (!record) {
    return {
      ok: false,
      notConfigured: true,
      error: 'Chưa thiết lập mật khẩu quản lý chung. Vui lòng tạo mật khẩu lần đầu.',
    };
  }

  const derivedHex = await deriveHashHex(password, hexToBytes(record.saltHex));
  if (!timingSafeEqualHex(derivedHex, record.hashHex)) {
    failedCount += 1;
    if (failedCount >= MAX_FAILED_ATTEMPTS) {
      rateLimitResetAt = now + RATE_LIMIT_WINDOW_MS;
    }
    return { ok: false, error: 'Mật khẩu không chính xác. Vui lòng thử lại.' };
  }

  failedCount = 0;
  rateLimitResetAt = 0;
  return { ok: true, token: createEphemeralToken() };
}

export async function saveSharedAdminPassword(newPassword: string): Promise<string> {
  if (newPassword.length < 6 || newPassword.length > 128) {
    throw new Error('Mật khẩu phải có từ 6 đến 128 ký tự.');
  }
  const saltBuffer = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuffer);
  globalThis.crypto.getRandomValues(salt);
  const hashHex = await deriveHashHex(newPassword, salt);
  const path = 'settings/adminAuth';
  try {
    await setDoc(doc(db, 'settings', 'adminAuth'), {
      saltHex: bytesToHex(salt),
      hashHex,
      updatedAt: serverTimestamp(),
    });
    failedCount = 0;
    rateLimitResetAt = 0;
    return createEphemeralToken();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
