/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Lock,
  Search,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import bronzeDrumBg from './assets/images/bronze_drum_bg_1798390169009.jpg';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout as googleLogout,
} from './lib/googleAuth';
import {
  DEFAULT_SPREADSHEET_ID,
  SheetColumnMap,
  SheetGuest,
  SheetsApiError,
  SpreadsheetMeta,
  cleanAndValidateGuestName,
  extractSpreadsheetId,
  fetchBackendSyncStatus,
  fetchSpreadsheetMeta,
  formatGuestDisplayName,
  formatGuestFullLine,
  loadGuestsFromBackend,
  loadGuestsFromPublicSheet,
  loadGuestsFromSheet,
  splitNameAndTitle,
  submitGuestRsvpToBackend,
  updateGuestRsvpInSheet,
} from './lib/sheetsService';
import { getHighlightSegments, normalizeVi, searchGuestsByName } from './lib/guestSearch';
import {
  fetchSharedSheetSettings,
  saveSharedSheetSettings,
} from './lib/firebaseConfigService';
import { SheetConfigDrawer } from './components/SheetConfigDrawer';

const GUESTS_STORAGE_KEY = 'brigade162_guests_v12';
const SHEET_ID_STORAGE_KEY = 'brigade162_sheet_id';
const SHEET_TAB_STORAGE_KEY = 'brigade162_sheet_tab';
const ADMIN_TOKEN_STORAGE_KEY = 'brigade162_admin_token';
const ENV_SHEET_ID = (import.meta.env.VITE_GOOGLE_SHEET_ID as string | undefined) || '';

const DEFAULT_GUESTS: SheetGuest[] = [
  {
    id: '1',
    rowNumber: 2,
    name: 'Đồng chí Đại tướng Phan Văn Giang',
    salutation: 'Đồng chí',
    rank: 'Đại tướng',
    fullName: 'Phan Văn Giang',
    title: 'Bộ trưởng Bộ Quốc phòng',
    unit: 'Bộ Quốc phòng',
    rsvp: 'pending',
    lateMinutes: 0,
    note: '',
    updatedAt: '',
  },
  {
    id: '2',
    rowNumber: 3,
    name: 'Đồng chí Đô đốc Trần Đăng Minh',
    salutation: 'Đồng chí',
    rank: 'Đô đốc',
    fullName: 'Trần Đăng Minh',
    title: 'Tư lệnh Quân chủng Hải quân',
    unit: 'Bộ Tư lệnh Quân chủng',
    rsvp: 'pending',
    lateMinutes: 0,
    note: '',
    updatedAt: '',
  },
  {
    id: '3',
    rowNumber: 4,
    name: 'Đồng chí Trung tướng Nguyễn Văn Bổng',
    salutation: 'Đồng chí',
    rank: 'Trung tướng',
    fullName: 'Nguyễn Văn Bổng',
    title: 'Chính ủy Quân chủng Hải quân',
    unit: 'Bộ Tư lệnh Quân chủng',
    rsvp: 'pending',
    lateMinutes: 0,
    note: '',
    updatedAt: '',
  },
  {
    id: '4',
    rowNumber: 5,
    name: 'Đồng chí Đại tá Nguyễn Văn Dũng',
    salutation: 'Đồng chí',
    rank: 'Đại tá',
    fullName: 'Nguyễn Văn Dũng',
    title: 'Lữ đoàn trưởng Lữ đoàn 162',
    unit: 'Lữ đoàn 162, Vùng 4',
    rsvp: 'pending',
    lateMinutes: 0,
    note: '',
    updatedAt: '',
  },
  {
    id: '5',
    rowNumber: 6,
    name: 'Đồng chí Thượng tá Lê Bá Hải',
    salutation: 'Đồng chí',
    rank: 'Thượng tá',
    fullName: 'Lê Bá Hải',
    title: 'Chính ủy Lữ đoàn 162',
    unit: 'Lữ đoàn 162, Vùng 4',
    rsvp: 'pending',
    lateMinutes: 0,
    note: '',
    updatedAt: '',
  },
];

function getInitialSpreadsheetId(): string {
  const params = new URLSearchParams(window.location.search);
  const urlSheet = params.get('sheetId') || params.get('sheet');
  if (urlSheet) {
    const id = extractSpreadsheetId(urlSheet);
    if (id) {
      localStorage.setItem(SHEET_ID_STORAGE_KEY, id);
      return id;
    }
  }
  const saved = localStorage.getItem(SHEET_ID_STORAGE_KEY);
  if (saved) return extractSpreadsheetId(saved);
  return extractSpreadsheetId(ENV_SHEET_ID) || DEFAULT_SPREADSHEET_ID;
}

type ToastState = {
  message: string;
  type: 'success' | 'error' | 'info';
} | null;

type SubmittedRsvpState = {
  name: string;
  title: string;
  unit: string;
  rsvp: 'yes' | 'no';
  lateMinutes: number;
  note: string;
  updatedAt: string;
} | null;

function shouldShowUnit(name: string, title: string, unit: string): boolean {
  const norm = (v: string) =>
    normalizeVi(v).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const u = norm(unit);
  if (!u) return false;
  const n = norm(name);
  const t = norm(title);
  if (n && (u === n || u.includes(n))) return false;
  if (t && (u === t || u.includes(t))) return false;
  return true;
}

export default function App() {
  const [guests, setGuests] = useState<SheetGuest[]>(() => {
    const saved = localStorage.getItem(GUESTS_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const cleaned = parsed
            .map((g: any, idx: number) => {
              const rawTitle = String(g.title || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
              const unit = String(g.unit || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
              const salutation = String(g.salutation || '').trim();
              const rank = String(g.rank || '').trim();
              const rawCore = String(g.fullName || g.name || '').trim();
              const { titlePart } = splitNameAndTitle(rawCore);
              const title = titlePart && !rawTitle ? titlePart : rawTitle;
              const validCore = cleanAndValidateGuestName(
                rawCore,
                Boolean(salutation || rank || title || unit)
              );
              if (!validCore) return null;
              const formatted = formatGuestDisplayName(salutation, rank, validCore);
              if (!formatted) return null;
              return {
                id: String(g.id ?? idx + 1),
                rowNumber: Number(g.rowNumber) || idx + 2,
                name: formatted,
                salutation,
                rank,
                fullName: validCore,
                title,
                unit,
                inviteLevel: String(g.inviteLevel || '').trim(),
                region: String(g.region || '').trim(),
                rsvp: g.rsvp === 'yes' || g.rsvp === 'no' ? g.rsvp : 'pending',
                lateMinutes: Number(g.lateMinutes) || 0,
                note: String(g.note || ''),
                updatedAt: String(g.updatedAt || ''),
              } as SheetGuest;
            })
            .filter((g): g is SheetGuest => g !== null);
          if (cleaned.length > 0) return cleaned;
        }
      } catch {
        return DEFAULT_GUESTS;
      }
    }
    return DEFAULT_GUESTS;
  });

  const [selectedId, setSelectedId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('guest') || params.get('delegate') || '';
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isAddingNewGuest, setIsAddingNewGuest] = useState(false);
  const [newGuestName, setNewGuestName] = useState('');
  const [newGuestUnit, setNewGuestUnit] = useState('');

  // Private organizer drawer state (passcode authentication)
  const [isConfigOpen, setIsConfigOpen] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('admin') === '1';
  });
  const [adminToken, setAdminToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [isCheckingAdminAuth, setIsCheckingAdminAuth] = useState(false);
  const [isLoggingInAdmin, setIsLoggingInAdmin] = useState(false);
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);

  // Google Sheets session (in-memory only)
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingInGoogle, setIsLoggingInGoogle] = useState(false);

  const [spreadsheetId, setSpreadsheetId] = useState<string>(getInitialSpreadsheetId);
  const [spreadsheetMeta, setSpreadsheetMeta] = useState<SpreadsheetMeta | null>(null);
  const [activeSheetTitle, setActiveSheetTitle] = useState<string>(
    () => localStorage.getItem(SHEET_TAB_STORAGE_KEY) || ''
  );
  const [headers, setHeaders] = useState<string[]>([]);
  const [headerRowNumber, setHeaderRowNumber] = useState<number>(1);
  const [columnMap, setColumnMap] = useState<SheetColumnMap>({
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
  });
  const [isLoadingSheet, setIsLoadingSheet] = useState(false);
  const [publicSheetError, setPublicSheetError] = useState<string | null>(null);
  const [backendSyncConfigured, setBackendSyncConfigured] = useState<boolean | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  const [toast, setToast] = useState<ToastState>(null);

  // RSVP Form local state for selected guest
  const currentGuest = useMemo(
    () => guests.find((g) => g.id === selectedId),
    [guests, selectedId]
  );

  const [rsvpStatus, setRsvpStatus] = useState<'yes' | 'no' | 'pending'>(
    currentGuest?.rsvp || 'pending'
  );
  const [lateMinutes, setLateMinutes] = useState<number>(currentGuest?.lateMinutes || 0);
  const [guestNote, setGuestNote] = useState<string>(currentGuest?.note || '');
  const [submittedRsvp, setSubmittedRsvp] = useState<SubmittedRsvpState>(null);

  const searchRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'success') => {
      setToast({ message, type });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (currentGuest) {
      setRsvpStatus(currentGuest.rsvp || 'pending');
      setLateMinutes(currentGuest.lateMinutes || 0);
      setGuestNote(currentGuest.note || '');
    } else {
      setRsvpStatus('pending');
      setLateMinutes(0);
      setGuestNote('');
    }
  }, [currentGuest]);

  useEffect(() => {
    localStorage.setItem(GUESTS_STORAGE_KEY, JSON.stringify(guests));
  }, [guests]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const guestParam = params.get('guest') || params.get('delegate');
    if (guestParam && guests.some((g) => g.id === guestParam)) {
      setSelectedId(guestParam);
    }
  }, [guests]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Auth listener (in-memory only, never blocks the delegate RSVP screen)
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
      },
      () => {
        setUser(null);
        setToken(null);
      }
    );
    return unsubscribe;
  }, []);

  const handleApiError = useCallback(
    (err: unknown) => {
      if (err instanceof SheetsApiError && err.status === 401) {
        clearAccessToken();
        setToken(null);
        showToast('Phiên Google đã hết hạn, vui lòng kết nối lại trong mục quản lý.', 'error');
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Không thể kết nối tới Google Sheets.';
      showToast(message, 'error');
    },
    [showToast]
  );

  const fetchSheetData = useCallback(
    async (accessToken: string, targetSheetId: string, preferredTab?: string) => {
      if (!targetSheetId) return;
      setIsLoadingSheet(true);
      try {
        const meta = await fetchSpreadsheetMeta(accessToken, targetSheetId);
        setSpreadsheetMeta(meta);

        const tabExists =
          preferredTab && meta.sheets.some((s) => s.title === preferredTab);
        const tabToLoad = tabExists
          ? preferredTab!
          : meta.sheets[0]?.title || 'Sheet1';

        setActiveSheetTitle(tabToLoad);
        localStorage.setItem(SHEET_TAB_STORAGE_KEY, tabToLoad);
        localStorage.setItem(SHEET_ID_STORAGE_KEY, targetSheetId);

        const loaded = await loadGuestsFromSheet(accessToken, targetSheetId, tabToLoad);
        setHeaders(loaded.headers);
        setHeaderRowNumber(loaded.headerRowNumber);
        setColumnMap(loaded.columnMap);
        if (loaded.guests.length > 0) {
          setGuests(loaded.guests);
        }
        setPublicSheetError(null);
        setLastSyncedAt(new Date().toLocaleTimeString('vi-VN'));
        saveSharedSheetSettings(targetSheetId, tabToLoad).catch(() => {
          // Ignore if signed-in Google account lacks organizer write permission
        });
        showToast(`Đã tải ${loaded.guests.length} đại biểu từ Google Sheets.`, 'success');
      } catch (err) {
        handleApiError(err);
      } finally {
        setIsLoadingSheet(false);
      }
    },
    [handleApiError, showToast]
  );

  // Automatically sync shared Google Sheet ID & tab from Firestore across all devices
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const hasUrlSheet = Boolean(params.get('sheetId') || params.get('sheet'));
    fetchSharedSheetSettings()
      .then((shared) => {
        if (cancelled || !shared || hasUrlSheet) return;
        const cleanId = extractSpreadsheetId(shared.spreadsheetId);
        if (!cleanId) return;
        setSpreadsheetId(cleanId);
        localStorage.setItem(SHEET_ID_STORAGE_KEY, cleanId);
        if (shared.activeSheetTitle) {
          setActiveSheetTitle(shared.activeSheetTitle);
          localStorage.setItem(SHEET_TAB_STORAGE_KEY, shared.activeSheetTitle);
        }
      })
      .catch(() => {
        // Ignore offline/unavailable Firestore silently for delegate screen
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Check server-side Apps Script RSVP sync availability
  useEffect(() => {
    let cancelled = false;
    fetchBackendSyncStatus().then((status) => {
      if (!cancelled) {
        setBackendSyncConfigured(status.configured);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isConfigOpen]);

  // Automatically pull the latest guest list from Google Sheets on every device (prefers live backend API, falls back to public CSV)
  const loadPublicSheet = useCallback(
    async (targetId: string, preferredTab?: string, notifyOnResult = false) => {
      if (!targetId) return;
      if (notifyOnResult) setIsLoadingSheet(true);
      try {
        const backendLoaded = await loadGuestsFromBackend(targetId, preferredTab || undefined);
        if (backendLoaded && backendLoaded.guests.length > 0) {
          setHeaders(backendLoaded.headers);
          setHeaderRowNumber(backendLoaded.headerRowNumber);
          setColumnMap(backendLoaded.columnMap);
          setGuests(backendLoaded.guests);
          setPublicSheetError(null);
          setBackendSyncConfigured(true);
          setLastSyncedAt(new Date().toLocaleTimeString('vi-VN'));
          if (backendLoaded.sheetTitle && !preferredTab) {
            setActiveSheetTitle(backendLoaded.sheetTitle);
            localStorage.setItem(SHEET_TAB_STORAGE_KEY, backendLoaded.sheetTitle);
          }
          if (notifyOnResult) {
            showToast(
              `Đã tải ${backendLoaded.guests.length} đại biểu mới nhất từ Google Sheets.`,
              'success'
            );
          }
          return;
        }

        const loaded = await loadGuestsFromPublicSheet(targetId, preferredTab || undefined);
        if (loaded.guests.length > 0) {
          setHeaders(loaded.headers);
          setHeaderRowNumber(loaded.headerRowNumber);
          setColumnMap(loaded.columnMap);
          setGuests(loaded.guests);
          setPublicSheetError(null);
          setLastSyncedAt(new Date().toLocaleTimeString('vi-VN'));
          if (notifyOnResult) {
            showToast(`Đã tải ${loaded.guests.length} đại biểu từ Google Sheets.`, 'success');
          }
        } else {
          setPublicSheetError('Chưa tìm thấy dòng đại biểu hợp lệ trong bảng tính.');
          if (notifyOnResult) {
            showToast('Chưa tìm thấy dòng đại biểu hợp lệ trong bảng tính.', 'info');
          }
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Bảng tính đang ở chế độ riêng tư nên chưa thể tự tải.';
        setPublicSheetError(msg);
        if (notifyOnResult) {
          showToast(msg, 'error');
        }
      } finally {
        if (notifyOnResult) setIsLoadingSheet(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!spreadsheetId || token) return;
    void loadPublicSheet(spreadsheetId, activeSheetTitle || undefined, false);
  }, [spreadsheetId, activeSheetTitle, token, loadPublicSheet]);

  useEffect(() => {
    if (isConfigOpen && token && spreadsheetId && !spreadsheetMeta) {
      fetchSheetData(token, spreadsheetId, activeSheetTitle || undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConfigOpen, token, spreadsheetId]);

  // Verify stored admin session token whenever the organizer drawer opens
  useEffect(() => {
    if (!isConfigOpen) return;
    if (!adminToken) {
      setIsAdminAuthenticated(false);
      setIsCheckingAdminAuth(false);
      return;
    }
    let cancelled = false;
    setIsCheckingAdminAuth(true);
    fetch('/api/admin/status', {
      headers: { Authorization: `Bearer ${adminToken}` },
      cache: 'no-store',
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.authenticated === true) {
          setIsAdminAuthenticated(true);
          setAdminAuthError(null);
        } else {
          try {
            sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
          } catch {
            // ignore storage errors
          }
          setAdminToken('');
          setIsAdminAuthenticated(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsAdminAuthenticated(false);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsCheckingAdminAuth(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isConfigOpen, adminToken]);

  // Auto-refresh live guest RSVP data when admin drawer opens and every 30s while open
  useEffect(() => {
    if (!isConfigOpen || !isAdminAuthenticated || !spreadsheetId) return;
    const refreshLive = () => {
      if (token) {
        void fetchSheetData(token, spreadsheetId, activeSheetTitle || undefined);
      } else {
        void loadPublicSheet(spreadsheetId, activeSheetTitle || undefined, false);
      }
    };
    refreshLive();
    const intervalId = window.setInterval(refreshLive, 30_000);
    return () => window.clearInterval(intervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConfigOpen, isAdminAuthenticated, spreadsheetId]);

  const handleAdminLogin = useCallback(
    async (password: string) => {
      const trimmed = password.trim();
      if (!trimmed) {
        setAdminAuthError('Vui lòng nhập mật khẩu quản trị.');
        return;
      }
      setIsLoggingInAdmin(true);
      setAdminAuthError(null);
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: trimmed }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.token) {
          setAdminAuthError(
            typeof data?.error === 'string' && data.error
              ? data.error
              : 'Mật khẩu không chính xác. Vui lòng thử lại.'
          );
          return;
        }
        try {
          sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, data.token);
        } catch {
          // ignore storage errors
        }
        setAdminToken(data.token);
        setIsAdminAuthenticated(true);
        setAdminAuthError(null);
        showToast('Đăng nhập quản trị thành công.', 'success');
        if (token && spreadsheetId) {
          void fetchSheetData(token, spreadsheetId, activeSheetTitle || undefined);
        } else if (spreadsheetId) {
          void loadPublicSheet(spreadsheetId, activeSheetTitle || undefined, false);
        }
      } catch {
        setAdminAuthError('Không thể kết nối máy chủ xác thực. Vui lòng thử lại.');
      } finally {
        setIsLoggingInAdmin(false);
      }
    },
    [token, spreadsheetId, activeSheetTitle, fetchSheetData, loadPublicSheet, showToast]
  );

  const handleAdminLogout = useCallback(() => {
    const activeAdminToken = adminToken;
    if (activeAdminToken) {
      fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeAdminToken}` },
      }).catch(() => {
        // ignore network errors during logout
      });
    }
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    setAdminToken('');
    setIsAdminAuthenticated(false);
    setAdminAuthError(null);
    showToast('Đã đăng xuất phiên quản trị.', 'info');
  }, [adminToken, showToast]);

  const filteredGuests = useMemo(
    () => searchGuestsByName(guests, searchQuery),
    [guests, searchQuery]
  );

  const stats = useMemo(() => {
    const yes = guests.filter((g) => g.rsvp === 'yes').length;
    const no = guests.filter((g) => g.rsvp === 'no').length;
    const late = guests.filter((g) => g.rsvp === 'yes' && g.lateMinutes > 0).length;
    const pending = guests.length - yes - no;
    return { total: guests.length, yes, no, late, pending };
  }, [guests]);

  const handleSelectGuest = (id: string) => {
    setSelectedId(id);
    setIsAddingNewGuest(false);
    setSubmittedRsvp(null);
    setIsDropdownOpen(false);
    setSearchQuery('');
    const params = new URLSearchParams(window.location.search);
    params.set('guest', id);
    window.history.pushState(null, '', `${window.location.pathname}?${params.toString()}`);
  };

  const handleStartAddNewGuest = (prefill?: string) => {
    setSelectedId('');
    setSubmittedRsvp(null);
    setIsDropdownOpen(false);
    setIsAddingNewGuest(true);
    setNewGuestName((prefill ?? searchQuery).replace(/\s+/g, ' ').trim());
    setNewGuestUnit('');
    setRsvpStatus('pending');
    setLateMinutes(0);
    setGuestNote('');
  };

  // Delegate RSVP Save (updates UI immediately like the original flow; syncs silently in background to Google Sheets)
  const handleSaveRsvp = () => {
    if (isAddingNewGuest) {
      const cleanName = newGuestName.replace(/[\r\n]+/g, ' ').replace(/:/g, ' ').replace(/\s+/g, ' ').trim();
      const cleanUnit = newGuestUnit.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
      if ((cleanName.match(/\p{L}/gu) || []).length < 2) {
        showToast('Vui lòng nhập đầy đủ họ và tên đại biểu.', 'info');
        return;
      }
      if (!cleanUnit) {
        showToast('Vui lòng nhập chức vụ hoặc đơn vị công tác.', 'info');
        return;
      }
      if (rsvpStatus !== 'yes' && rsvpStatus !== 'no') {
        showToast('Vui lòng chọn "Có tham gia" hoặc "Không tham gia".', 'info');
        return;
      }

      const sanitizedLate =
        rsvpStatus === 'yes' ? Math.max(0, Math.floor(Number(lateMinutes) || 0)) : 0;
      const cleanNote = guestNote.trim();
      const initialUpdatedAt = new Date().toLocaleString('vi-VN');
      const targetSheetId = spreadsheetId || DEFAULT_SPREADSHEET_ID;
      const tempId = `new-${Date.now()}`;

      const newGuest: SheetGuest = {
        id: tempId,
        rowNumber: 0,
        name: cleanName,
        salutation: '',
        rank: '',
        fullName: cleanName,
        title: cleanUnit,
        unit: cleanUnit,
        inviteLevel: 'Bổ sung',
        region: 'VI. KHÁCH MỜI BỔ SUNG',
        rsvp: rsvpStatus,
        lateMinutes: sanitizedLate,
        note: cleanNote,
        updatedAt: initialUpdatedAt,
      };

      setGuests((prev) => [...prev, newGuest]);
      setSelectedId(tempId);
      setIsAddingNewGuest(false);
      setIsDropdownOpen(false);
      setSearchQuery('');
      setNewGuestName('');
      setNewGuestUnit('');
      setSubmittedRsvp({
        name: cleanName,
        title: cleanUnit,
        unit: cleanUnit,
        rsvp: rsvpStatus,
        lateMinutes: sanitizedLate,
        note: cleanNote,
        updatedAt: initialUpdatedAt,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // Append new guest silently to the bottom of Google Sheets
      void (async () => {
        try {
          const backendResult = await submitGuestRsvpToBackend({
            mode: 'append',
            spreadsheetId: targetSheetId,
            sheetTitle: activeSheetTitle || undefined,
            guestName: cleanName,
            fullName: cleanName,
            guestUnit: cleanUnit,
            rsvp: rsvpStatus,
            lateMinutes: sanitizedLate,
            note: cleanNote,
          });
          if (backendResult.ok && backendResult.rowNumber) {
            const realRow = backendResult.rowNumber;
            const realId = String(realRow);
            const realUpdatedAt = backendResult.updatedAt || initialUpdatedAt;
            setBackendSyncConfigured(true);
            if (backendResult.sheetTitle && !activeSheetTitle) {
              setActiveSheetTitle(backendResult.sheetTitle);
              localStorage.setItem(SHEET_TAB_STORAGE_KEY, backendResult.sheetTitle);
            }
            setGuests((prev) =>
              prev.map((g) =>
                g.id === tempId
                  ? { ...g, id: realId, rowNumber: realRow, updatedAt: realUpdatedAt }
                  : g
              )
            );
            setSelectedId((prev) => (prev === tempId ? realId : prev));
          } else {
            console.error('Background append guest sync error:', backendResult.error);
          }
        } catch (err) {
          console.error('Background append guest sync error:', err);
        }
      })();
      return;
    }

    if (!currentGuest) return;
    if (rsvpStatus !== 'yes' && rsvpStatus !== 'no') {
      showToast('Vui lòng chọn "Có tham gia" hoặc "Không tham gia".', 'info');
      return;
    }

    const sanitizedLate =
      rsvpStatus === 'yes' ? Math.max(0, Math.floor(Number(lateMinutes) || 0)) : 0;
    const cleanNote = guestNote.trim();
    const initialUpdatedAt = new Date().toLocaleString('vi-VN');
    const targetSheetId = spreadsheetId || DEFAULT_SPREADSHEET_ID;
    const guestSnapshot = {
      id: currentGuest.id,
      rowNumber: currentGuest.rowNumber,
      name: currentGuest.name,
      fullName: currentGuest.fullName,
    };

    // Update UI immediately without blocking or exposing internal sync details
    setGuests((prev) =>
      prev.map((g) => {
        if (g.id === guestSnapshot.id) {
          return {
            ...g,
            rsvp: rsvpStatus,
            lateMinutes: sanitizedLate,
            note: cleanNote,
            updatedAt: initialUpdatedAt,
          };
        }
        return g;
      })
    );
    setIsDropdownOpen(false);
    setSubmittedRsvp({
      name: currentGuest.name,
      title: currentGuest.title,
      unit: currentGuest.unit,
      rsvp: rsvpStatus,
      lateMinutes: sanitizedLate,
      note: cleanNote,
      updatedAt: initialUpdatedAt,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Run Google Sheets synchronization silently in the background
    void (async () => {
      try {
        const backendResult = await submitGuestRsvpToBackend({
          spreadsheetId: targetSheetId,
          sheetTitle: activeSheetTitle || undefined,
          rowNumber: guestSnapshot.rowNumber,
          guestName: guestSnapshot.name,
          fullName: guestSnapshot.fullName,
          rsvp: rsvpStatus,
          lateMinutes: sanitizedLate,
          note: cleanNote,
        });

        if (backendResult.ok) {
          const finalUpdatedAt = backendResult.updatedAt || initialUpdatedAt;
          const finalRowNumber = backendResult.rowNumber || guestSnapshot.rowNumber;
          setBackendSyncConfigured(true);
          if (backendResult.sheetTitle && !activeSheetTitle) {
            setActiveSheetTitle(backendResult.sheetTitle);
            localStorage.setItem(SHEET_TAB_STORAGE_KEY, backendResult.sheetTitle);
          }
          setGuests((prev) =>
            prev.map((g) =>
              g.id === guestSnapshot.id
                ? { ...g, rowNumber: finalRowNumber, updatedAt: finalUpdatedAt }
                : g
            )
          );
          return;
        }

        if (backendResult.configured === false) {
          setBackendSyncConfigured(false);
        }

        // Fallback: direct Google Sheets API when organizer is signed in on this browser
        const activeToken = token || getAccessToken();
        if (activeToken && targetSheetId && activeSheetTitle && guestSnapshot.rowNumber >= 2) {
          const res = await updateGuestRsvpInSheet(
            activeToken,
            targetSheetId,
            activeSheetTitle,
            headers,
            columnMap,
            guestSnapshot.rowNumber,
            {
              rsvp: rsvpStatus,
              lateMinutes: sanitizedLate,
              note: cleanNote,
              updatedAt: initialUpdatedAt,
            },
            headerRowNumber
          );
          setHeaders(res.headers);
          setColumnMap(res.columnMap);
        } else {
          console.error('Background RSVP sync error:', backendResult.error);
        }
      } catch (err) {
        console.error('Background Google Sheets sync error:', err);
      }
    })();
  };

  const handleLogoutGoogle = async () => {
    try {
      await googleLogout();
    } catch {
      clearAccessToken();
    }
    setUser(null);
    setToken(null);
    showToast('Đã đăng xuất tài khoản Google.', 'info');
  };

  const handleConnectGoogle = async () => {
    setIsLoggingInGoogle(true);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setToken(result.accessToken);
      showToast('Đã kết nối tài khoản Google.', 'success');
      if (spreadsheetId) {
        await fetchSheetData(
          result.accessToken,
          spreadsheetId,
          activeSheetTitle || undefined
        );
      }
    } catch {
      showToast('Kết nối Google đã bị hủy hoặc bị chặn cửa sổ bật lên.', 'error');
    } finally {
      setIsLoggingInGoogle(false);
    }
  };

  const handleConnectSpreadsheet = (nextId: string) => {
    const cleaned = extractSpreadsheetId(nextId);
    if (!cleaned) return;
    setSpreadsheetId(cleaned);
    localStorage.setItem(SHEET_ID_STORAGE_KEY, cleaned);
    if (token) {
      fetchSheetData(token, cleaned);
    } else {
      void loadPublicSheet(cleaned, undefined, true);
    }
  };

  const handleSelectSheetTab = (tabTitle: string) => {
    if (!token || !spreadsheetId) return;
    setActiveSheetTitle(tabTitle);
    localStorage.setItem(SHEET_TAB_STORAGE_KEY, tabTitle);
    fetchSheetData(token, spreadsheetId, tabTitle);
    saveSharedSheetSettings(spreadsheetId, tabTitle).catch(() => {
      // Ignore if signed-in account lacks admin write permission
    });
  };

  return (
    <div className="min-h-[100dvh] w-full bg-slate-900 text-slate-100 flex flex-col font-sans relative overflow-x-clip">
      {/* Background with Bronze Drum motif image — lvh prevents jumping when mobile address bar toggles */}
      <div
        className="fixed inset-x-0 top-0 h-[100lvh] w-full z-0 opacity-25 pointer-events-none bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: `url(${bronzeDrumBg})` }}
        aria-hidden="true"
      ></div>

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))] right-[max(1rem,env(safe-area-inset-right))] sm:left-auto sm:bottom-5 sm:right-5 z-[110] sm:max-w-sm rounded-2xl px-4 py-3 shadow-2xl border flex items-center gap-2.5 text-xs font-bold animate-fadeIn ${
            toast.type === 'success'
              ? 'bg-emerald-600 border-emerald-500 text-white'
              : toast.type === 'error'
              ? 'bg-red-600 border-red-500 text-white'
              : 'bg-slate-800 border-slate-700 text-white'
          }`}
        >
          {toast.type === 'success' ? (
            <Check className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="flex-1 leading-snug break-words">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="opacity-80 hover:opacity-100 p-0.5 shrink-0"
            aria-label="Đóng thông báo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Clean Header with Naval Fleet Banner Background */}
      <header
        className="sticky top-0 z-50 w-full border-b border-blue-200/80 shadow-md pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 sm:py-3.5 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-5 md:px-6 bg-cover bg-center bg-no-repeat overflow-hidden"
        style={{ backgroundImage: `url('/assets/aistudio/image_5a6b8222.png')` }}
      >
        <div className="max-w-3xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-1.5 sm:gap-4 md:gap-5 text-center">
          <div className="flex items-center justify-center gap-2 sm:gap-2.5 md:gap-3 shrink-0">
            <img
              src="/assets/aistudio/LOGO_ANH_H_NG_TH_NG_15.12_f97af668.png"
              alt="Logo Lữ đoàn 162 Vùng 4 Hải quân"
              className="h-10 sm:h-12 md:h-14 w-auto max-w-none object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.8)]"
            />
            <img
              src="/assets/aistudio/AHLLVTND2__1__d3917a0f.png"
              alt="Huân chương Anh hùng Lực lượng vũ trang nhân dân"
              className="h-10 sm:h-12 md:h-14 w-auto max-w-none object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.8)]"
            />
          </div>
          <div className="min-w-0 w-full sm:w-auto text-center">
            <h1 className="text-[15px] sm:text-base md:text-lg lg:text-[21px] font-black leading-snug py-0.5 tracking-wide bg-gradient-to-b from-amber-100 via-yellow-300 to-amber-500 bg-clip-text text-transparent [filter:drop-shadow(0_2px_3px_rgba(0,0,0,0.92))_drop-shadow(0_0_2px_rgba(0,0,0,0.85))]">
              LỮ ĐOÀN 162 VÙNG 4 HẢI QUÂN
            </h1>
            <div className="mt-1 space-y-1 text-center">
              <p className="font-serif italic font-semibold text-[10.5px] sm:text-[11.5px] md:text-[12.5px] text-amber-200 leading-snug [text-shadow:0_2px_4px_rgba(0,0,0,0.95),0_1px_2px_rgba(0,0,0,0.95)]">
                <span className="block">
                  “Chung một lý tưởng, Vững một niềm tin, Cùng một khát vọng,
                </span>
                <span className="block">
                  Biến ý chí thành sức mạnh trên từng hải trình”
                </span>
              </p>
              <p className="italic font-black text-[9.5px] sm:text-[10.5px] md:text-[11.5px] text-white tracking-wide leading-snug [text-shadow:0_2px_4px_rgba(0,0,0,0.95),0_1px_2px_rgba(0,0,0,0.95)]">
                <span className="block">
                  “SẴN SÀNG CHIẾN ĐẤU, CHÍNH QUY TINH NHUỆ,
                </span>
                <span className="block">
                  ĐOÀN KẾT HIỆP ĐỒNG, QUYẾT CHIẾN QUYẾT THẮNG”
                </span>
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-3xl mx-auto pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-5 md:px-6 py-4 sm:py-6 md:py-8 relative z-20 flex flex-col justify-start">
        <div className="w-full bg-white/95 backdrop-blur border-2 border-blue-300 rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-2xl relative space-y-4 sm:space-y-6">

          {submittedRsvp ? (
            <div className="py-3 sm:py-6 md:py-8 text-center space-y-5 sm:space-y-6 animate-fadeIn">
              <div className="flex flex-col items-center space-y-3 sm:space-y-4">
                <div
                  className={`w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center shadow-xl ${
                    submittedRsvp.rsvp === 'yes'
                      ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-emerald-500/30'
                      : 'bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-blue-500/30'
                  }`}
                >
                  <CheckCircle2 className="w-9 h-9 sm:w-11 sm:h-11 stroke-[2.2]" />
                </div>

                <div className="space-y-2 max-w-2xl px-1">
                  <h2 className="text-xl sm:text-2xl md:text-3xl lg:text-4xl font-black text-slate-900 tracking-tight leading-tight">
                    TRÂN TRỌNG CẢM ƠN THỦ TRƯỞNG!
                  </h2>
                  <p className="text-xs sm:text-sm md:text-base text-slate-600 font-medium leading-relaxed">
                    {submittedRsvp.rsvp === 'yes' ? (
                      <>
                        <span className="block">Ban Tổ chức trân trọng đón tiếp Thủ trưởng</span>
                        <span className="block">
                          tại Lễ đón nhận danh hiệu AHLLVT Nhân dân của Lữ đoàn 162
                          {submittedRsvp.lateMinutes > 0
                            ? ` (đã ghi nhận dự kiến đến muộn ${submittedRsvp.lateMinutes} phút)`
                            : ''}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="block">
                          Ban Tổ chức đã ghi nhận thông tin phản hồi của Thủ trưởng.
                        </span>
                        <span className="block">
                          Kính chúc Thủ trưởng sức khỏe, hạnh phúc và hoàn thành xuất sắc mọi nhiệm vụ!
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="max-w-lg mx-auto bg-gradient-to-br from-blue-50 via-slate-50 to-indigo-50/70 border-2 border-blue-200 rounded-2xl p-4 sm:p-5 md:p-6 text-left space-y-3 shadow-inner">
                <div className="pb-3 border-b border-blue-200/80 text-center space-y-1">
                  <span className="text-[10px] sm:text-[11px] font-extrabold text-blue-700 uppercase tracking-wider block">
                    Thông tin xác nhận
                  </span>
                  <p className="text-base sm:text-lg md:text-xl font-black text-slate-900 break-words">
                    {submittedRsvp.name}
                  </p>
                  {submittedRsvp.title && (
                    <p className="text-xs sm:text-sm font-bold text-blue-700 leading-snug">
                      {submittedRsvp.title}
                    </p>
                  )}
                  {shouldShowUnit(submittedRsvp.name, submittedRsvp.title, submittedRsvp.unit) && (
                    <p className="text-xs font-medium text-slate-500">{submittedRsvp.unit}</p>
                  )}
                </div>

                <div className="space-y-2 text-xs sm:text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-500 font-semibold shrink-0">Trạng thái:</span>
                    <span
                      className={`font-black px-2.5 py-1 rounded-full ${
                        submittedRsvp.rsvp === 'yes'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {submittedRsvp.rsvp === 'yes' ? 'Có tham gia' : 'Không tham gia'}
                    </span>
                  </div>

                  {submittedRsvp.rsvp === 'yes' && submittedRsvp.lateMinutes > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-500 font-semibold shrink-0">Thời gian đến:</span>
                      <span className="text-slate-900 font-bold text-right break-words">
                        Dự kiến đến muộn {submittedRsvp.lateMinutes} phút
                      </span>
                    </div>
                  )}

                  {submittedRsvp.note && (
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-slate-500 font-semibold shrink-0">Ghi chú:</span>
                      <span className="text-slate-800 font-medium text-right break-words min-w-0">
                        {submittedRsvp.note}
                      </span>
                    </div>
                  )}

                  {submittedRsvp.updatedAt && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                      <span className="text-slate-400 font-medium shrink-0">Thời gian</span>
                      <span className="text-slate-600 font-semibold text-right">
                        {submittedRsvp.updatedAt}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setSubmittedRsvp(null)}
                  className="w-full sm:w-auto px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-lg shadow-blue-500/20 transition-all active:scale-95 flex items-center justify-center gap-2"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Thay đổi xác nhận</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="text-center space-y-2 sm:space-y-2.5">
                <span className="inline-block bg-blue-100 text-blue-900 text-xs sm:text-sm md:text-base font-black px-4 sm:px-5 md:px-6 py-1.5 sm:py-2 rounded-full uppercase tracking-wider border border-blue-300 shadow-sm">
                  KÍNH MỜI THỦ TRƯỞNG & ĐẠI BIỂU
                </span>
                <p className="text-xs sm:text-sm md:text-base font-black text-red-600 tracking-tight leading-snug">
                  <span className="block">XÁC NHẬN THAM GIA LỄ ĐÓN NHẬN</span>
                  <span className="block">DANH HIỆU AHLLVT NHÂN DÂN</span>
                </p>
              </div>

              {/* Search Bar with Autocomplete Dropdown */}
              <div className="relative" ref={searchRef}>
                <div className="bg-slate-50 border-2 border-blue-400 rounded-xl sm:rounded-2xl p-2.5 sm:p-3 md:p-3.5 shadow-inner flex items-center gap-2.5 sm:gap-3">
                  <Search className="w-4 h-4 sm:w-5 sm:h-5 text-blue-600 ml-1 sm:ml-2 shrink-0" />
                  <input
                    type="text"
                    placeholder="Mời Thủ trưởng & Đại biểu nhập họ và tên"
                    aria-label="Mời Thủ trưởng & Đại biểu nhập họ và tên"
                    value={searchQuery}
                    onFocus={() => setIsDropdownOpen(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setIsDropdownOpen(true);
                    }}
                    className="w-full bg-transparent text-slate-900 placeholder-slate-400 placeholder:text-[13px] sm:placeholder:text-base text-base focus:outline-none font-medium"
                  />
                </div>

                {/* Autocomplete Suggestion List — adapts height to each device screen */}
                {isDropdownOpen && (
                  <div className="mt-2 bg-white border-2 border-blue-300 rounded-xl sm:rounded-2xl shadow-xl overflow-hidden animate-fadeIn">
                    <div className="max-h-[42dvh] sm:max-h-[48dvh] md:max-h-[460px] overflow-y-auto divide-y divide-slate-100 overscroll-contain">
                      {filteredGuests.length > 0 ? (
                        filteredGuests.map((g) => (
                          <div
                            key={g.id}
                            onClick={() => handleSelectGuest(g.id)}
                            className={`px-3 sm:px-4 py-2.5 sm:py-3 cursor-pointer transition-colors flex items-center justify-between gap-2.5 sm:gap-3 hover:bg-blue-50 ${
                              g.id === selectedId
                                ? 'bg-blue-100/80 font-bold text-blue-950'
                                : 'text-slate-800'
                            }`}
                          >
                            <span className="text-[13px] sm:text-sm md:text-[15px] font-semibold text-slate-900 leading-snug break-words min-w-0 flex-1">
                              {getHighlightSegments(
                                formatGuestFullLine(g.name, g.title),
                                searchQuery
                              ).map((seg, idx) =>
                                seg.highlight ? (
                                  <span key={idx} className="text-red-600 font-extrabold">
                                    {seg.text}
                                  </span>
                                ) : (
                                  <React.Fragment key={idx}>{seg.text}</React.Fragment>
                                )
                              )}
                            </span>
                            <Check
                              className={`w-4 h-4 text-blue-600 shrink-0 ${
                                g.id === selectedId ? 'opacity-100' : 'opacity-0'
                              }`}
                            />
                          </div>
                        ))
                      ) : (
                        <div className="p-4 text-center text-xs text-slate-500">
                          Không tìm thấy tên phù hợp.
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleStartAddNewGuest(searchQuery)}
                      className="w-full px-3 sm:px-4 py-3 bg-blue-50/90 hover:bg-blue-100 text-blue-800 font-bold text-xs sm:text-[13px] flex items-center justify-center gap-2 transition-colors border-t-2 border-blue-200"
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <span>
                        {searchQuery.trim()
                          ? `Không thấy "${searchQuery.trim()}"? Tự nhập họ tên & đơn vị`
                          : 'Không thấy tên trong danh sách? Tự nhập họ tên & đơn vị'}
                      </span>
                    </button>
                  </div>
                )}

                {/* Always-visible helper trigger when not currently adding a new guest */}
                {!isAddingNewGuest && !isDropdownOpen && (
                  <div className="mt-2.5 text-center">
                    <button
                      type="button"
                      onClick={() => handleStartAddNewGuest(searchQuery)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-100 hover:bg-blue-50 border border-slate-300 hover:border-blue-300 text-slate-700 hover:text-blue-800 text-[11px] sm:text-xs font-bold transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {searchQuery.trim()
                          ? `Không tìm thấy "${searchQuery.trim()}"? Tự thêm thông tin`
                          : 'Không tìm thấy tên trong danh sách? Tự thêm thông tin'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Self-Add Guest Form (when delegate name is not in the preloaded list) */}
              {isAddingNewGuest && (
                <div className="bg-gradient-to-br from-blue-50 via-indigo-50/70 to-blue-50 border-2 border-blue-300 rounded-2xl p-4 sm:p-5 md:p-6 space-y-3.5 sm:space-y-4 animate-fadeIn shadow-inner">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-blue-950 text-[11px] sm:text-xs font-extrabold uppercase tracking-wider">
                      <UserPlus className="w-4 h-4 text-blue-600 shrink-0" />
                      <span>Thông tin đại biểu bổ sung</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsAddingNewGuest(false)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-blue-700 transition-colors"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Quay lại</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="new-guest-name"
                        className="block text-[11px] sm:text-xs font-bold text-slate-700 mb-1"
                      >
                        Họ và tên <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="new-guest-name"
                        type="text"
                        placeholder="VD: Đồng chí Đại tá Lê Văn Đồng"
                        value={newGuestName}
                        onChange={(e) => setNewGuestName(e.target.value)}
                        className="w-full bg-white border border-blue-300 rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-slate-900 font-semibold focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="new-guest-unit"
                        className="block text-[11px] sm:text-xs font-bold text-slate-700 mb-1"
                      >
                        Chức vụ / Đơn vị công tác <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="new-guest-unit"
                        type="text"
                        placeholder="VD: Lữ đoàn 162, Vùng 4 Hải quân"
                        value={newGuestUnit}
                        onChange={(e) => setNewGuestUnit(e.target.value)}
                        className="w-full bg-white border border-blue-300 rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-slate-900 font-semibold focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Selected Guest Details */}
              {currentGuest && !isAddingNewGuest && (
                <div className="bg-gradient-to-br from-blue-50 via-indigo-50/70 to-blue-50 border-2 border-blue-300 rounded-2xl p-4 sm:p-6 md:p-7 text-center space-y-1.5 sm:space-y-2 animate-fadeIn shadow-inner">
                  <h2 className="text-xl sm:text-2xl md:text-3xl lg:text-4xl font-black text-slate-900 leading-tight break-words">
                    {currentGuest.name}
                  </h2>
                  {currentGuest.title && (
                    <p className="text-sm sm:text-base md:text-lg font-extrabold text-blue-700 leading-snug">
                      {currentGuest.title}
                    </p>
                  )}
                  {shouldShowUnit(currentGuest.name, currentGuest.title, currentGuest.unit) && (
                    <p className="text-xs font-semibold text-slate-600">{currentGuest.unit}</p>
                  )}
                </div>
              )}

              {/* RSVP Section */}
              {(currentGuest || isAddingNewGuest) && (
                <div className="bg-blue-50/80 border-2 border-blue-200 rounded-2xl p-4 sm:p-5 md:p-6 shadow-inner space-y-4 sm:space-y-5 animate-fadeIn">
                  <div className="flex items-center gap-2 text-blue-950 text-[11px] sm:text-xs font-bold uppercase tracking-wider">
                    <UserCheck className="w-4 h-4 sm:w-5 sm:h-5 text-blue-600 shrink-0" /> Xác Nhận Tham Gia
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <button
                      type="button"
                      onClick={() => setRsvpStatus('yes')}
                      className={`flex items-center justify-center gap-2.5 p-3.5 sm:p-4 rounded-xl sm:rounded-2xl border-2 font-bold text-sm sm:text-base transition-colors ${
                        rsvpStatus === 'yes'
                          ? 'bg-emerald-600 border-emerald-700 text-white shadow-lg shadow-emerald-500/30'
                          : 'bg-white border-blue-300 text-slate-700 hover:bg-blue-50'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          rsvpStatus === 'yes'
                            ? 'bg-white text-emerald-700 border-white'
                            : 'border-slate-300'
                        }`}
                      >
                        {rsvpStatus === 'yes' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                      <span>Có tham gia</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRsvpStatus('no')}
                      className={`flex items-center justify-center gap-2.5 p-3.5 sm:p-4 rounded-xl sm:rounded-2xl border-2 font-bold text-sm sm:text-base transition-colors ${
                        rsvpStatus === 'no'
                          ? 'bg-red-600 border-red-700 text-white shadow-lg shadow-red-500/30'
                          : 'bg-white border-blue-300 text-slate-700 hover:bg-blue-50'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          rsvpStatus === 'no'
                            ? 'bg-white text-red-700 border-white'
                            : 'border-slate-300'
                        }`}
                      >
                        {rsvpStatus === 'no' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                      <span>Không tham gia</span>
                    </button>
                  </div>

                  {/* Late arrival (minutes) when attending */}
                  {rsvpStatus === 'yes' && (
                    <div className="bg-white p-4 rounded-2xl border border-blue-300 space-y-2 animate-fadeIn shadow-sm">
                      <label
                        htmlFor="late-minutes-input"
                        className="flex items-center gap-2 text-xs font-bold text-blue-950"
                      >
                        <Clock className="w-4 h-4 text-blue-600" />
                        <span>Đến muộn (phút)</span>
                      </label>
                      <input
                        id="late-minutes-input"
                        type="number"
                        min={0}
                        max={480}
                        value={lateMinutes}
                        onChange={(e) =>
                          setLateMinutes(Math.max(0, parseInt(e.target.value, 10) || 0))
                        }
                        className="w-full sm:w-44 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-base sm:text-sm text-slate-900 font-bold focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  )}

                  {/* General Note */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Ghi chú thêm (nếu có)
                    </label>
                    <input
                      type="text"
                      placeholder="VD: Đến muộn 15 phút do công tác..."
                      value={guestNote}
                      onChange={(e) => setGuestNote(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-base sm:text-sm text-slate-900 font-medium focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveRsvp}
                    className="w-full py-3.5 sm:py-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs sm:text-sm shadow-lg shadow-blue-500/25 transition-transform active:scale-95 flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>Xác Nhận</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Footer with discreet organizer trigger */}
      <footer className="bg-white/90 backdrop-blur border-t border-blue-100 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-5 text-[11px] sm:text-xs text-slate-500 relative z-10 w-full">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <span className="w-7 shrink-0" aria-hidden="true" />
          <span className="text-center font-medium leading-snug">
            LỮ ĐOÀN 162 VÙNG 4 HẢI QUÂN © 2026
          </span>
          <button
            type="button"
            onClick={() => setIsConfigOpen(true)}
            className="p-1.5 rounded-lg text-slate-300 hover:text-slate-600 hover:bg-slate-100 transition-colors shrink-0"
            title="Quản lý"
            aria-label="Mở quản lý riêng"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
        </div>
      </footer>

      {/* Private Organizer Drawer (Passcode Login & Live Overview) */}
      <SheetConfigDrawer
        open={isConfigOpen}
        onClose={() => setIsConfigOpen(false)}
        isAdminAuthenticated={isAdminAuthenticated}
        isCheckingAdminAuth={isCheckingAdminAuth}
        isLoggingInAdmin={isLoggingInAdmin}
        adminAuthError={adminAuthError}
        onAdminLogin={handleAdminLogin}
        onAdminLogout={handleAdminLogout}
        isGoogleConnected={Boolean(user && token)}
        isLoggingInGoogle={isLoggingInGoogle}
        googleEmail={user?.email || null}
        onConnectGoogle={handleConnectGoogle}
        onLogoutGoogle={handleLogoutGoogle}
        spreadsheetId={spreadsheetId}
        spreadsheetMeta={spreadsheetMeta}
        activeSheetTitle={activeSheetTitle}
        publicSheetError={publicSheetError}
        guests={guests}
        backendSyncConfigured={backendSyncConfigured}
        lastSyncedAt={lastSyncedAt}
        stats={stats}
        isLoading={isLoadingSheet}
        onConnectSpreadsheet={handleConnectSpreadsheet}
        onSelectSheetTab={handleSelectSheetTab}
        onRefresh={() => {
          if (token && spreadsheetId) {
            fetchSheetData(token, spreadsheetId, activeSheetTitle || undefined);
          } else if (spreadsheetId) {
            void loadPublicSheet(spreadsheetId, activeSheetTitle || undefined, true);
          }
        }}
        onNotify={showToast}
      />
    </div>
  );
}
