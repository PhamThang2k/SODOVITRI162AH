import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Loader2,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { SheetGuest, SpreadsheetMeta, extractSpreadsheetId } from '../lib/sheetsService';
import { normalizeVi } from '../lib/guestSearch';

interface SheetConfigDrawerProps {
  open: boolean;
  onClose: () => void;
  isGoogleConnected: boolean;
  isLoggingInGoogle: boolean;
  googleEmail: string | null;
  onConnectGoogle: () => void;
  onLogoutGoogle: () => void;
  spreadsheetId: string;
  spreadsheetMeta: SpreadsheetMeta | null;
  activeSheetTitle: string;
  publicSheetError: string | null;
  guests: SheetGuest[];
  backendSyncConfigured: boolean | null;
  stats: {
    total: number;
    yes: number;
    no: number;
    late: number;
    pending: number;
  };
  isLoading: boolean;
  onConnectSpreadsheet: (spreadsheetId: string) => void;
  onSelectSheetTab: (sheetTitle: string) => void;
  onRefresh: () => void;
  onNotify: (message: string, type: 'success' | 'error' | 'info') => void;
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function SheetConfigDrawer({
  open,
  onClose,
  isGoogleConnected,
  isLoggingInGoogle,
  googleEmail,
  onConnectGoogle,
  onLogoutGoogle,
  spreadsheetId,
  spreadsheetMeta,
  activeSheetTitle,
  publicSheetError,
  guests,
  backendSyncConfigured,
  stats,
  isLoading,
  onConnectSpreadsheet,
  onSelectSheetTab,
  onRefresh,
  onNotify,
}: SheetConfigDrawerProps) {
  const [linkInput, setLinkInput] = useState(spreadsheetId);
  const [statusFilter, setStatusFilter] = useState<'all' | 'yes' | 'no' | 'late' | 'pending'>(
    'all'
  );
  const [guestSearch, setGuestSearch] = useState('');

  useEffect(() => {
    setLinkInput(spreadsheetId);
  }, [spreadsheetId, open]);

  const filteredGuests = useMemo(() => {
    const queryNorm = normalizeVi(guestSearch);
    return guests.filter((g) => {
      if (statusFilter === 'yes' && g.rsvp !== 'yes') return false;
      if (statusFilter === 'no' && g.rsvp !== 'no') return false;
      if (statusFilter === 'late' && !(g.rsvp === 'yes' && g.lateMinutes > 0)) return false;
      if (statusFilter === 'pending' && g.rsvp !== 'pending') return false;
      if (!queryNorm) return true;
      const haystack = normalizeVi(`${g.name} ${g.title} ${g.unit} ${g.note}`);
      return haystack.includes(queryNorm);
    });
  }, [guests, statusFilter, guestSearch]);

  if (!open) return null;

  const handleSubmitLink = (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = extractSpreadsheetId(linkInput);
    if (!extracted) {
      onNotify('Vui lòng dán đường dẫn hoặc ID Google Sheet hợp lệ.', 'error');
      return;
    }
    onConnectSpreadsheet(extracted);
  };

  const sheetUrl = spreadsheetId
    ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`
    : '';

  return (
    <div
      className="fixed inset-0 z-[90] flex justify-end bg-slate-950/60 backdrop-blur-xs animate-fadeIn"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white w-full sm:max-w-xl md:max-w-2xl h-[100dvh] shadow-2xl flex flex-col text-slate-900 overflow-hidden">
        {/* Header */}
        <div className="pt-[max(0.875rem,env(safe-area-inset-top))] pb-3.5 sm:py-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-black text-slate-900 truncate">
                Quản lý riêng — Google Sheets
              </h2>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {isGoogleConnected
                  ? googleEmail || 'Đã kết nối Google Sheets'
                  : 'Liên kết ngầm danh sách & cột điểm danh'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/70 transition-colors"
            aria-label="Đóng quản lý"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
          {!isGoogleConnected ? (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h3 className="text-base font-black text-slate-900">
                  Đăng nhập quản trị Google Sheets
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed max-w-sm mx-auto">
                  Chỉ dành riêng cho Ban tổ chức để kết nối bảng tính nạp trước và đồng bộ các cột{' '}
                  <strong>&quot;Có tham gia&quot;</strong>, <strong>&quot;Không tham gia&quot;</strong>,{' '}
                  <strong>&quot;Đến muộn (phút)&quot;</strong>. Giao diện đại biểu không yêu cầu đăng nhập.
                </p>
              </div>
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={onConnectGoogle}
                  disabled={isLoggingInGoogle}
                  className="px-5 py-2.5 rounded-full bg-white hover:bg-slate-100 disabled:opacity-60 border border-slate-300 shadow-xs text-slate-800 font-bold text-xs flex items-center justify-center gap-2.5 transition-colors"
                >
                  {isLoggingInGoogle ? (
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  ) : (
                    <GoogleIcon />
                  )}
                  <span>Đăng nhập với Google</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Auto-Sync Status Banner */}
              {backendSyncConfigured === true && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 text-xs text-emerald-950 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    <strong>Đồng bộ tự động đang BẬT:</strong> Khi khách mời bấm Xác Nhận (không cần
                    đăng nhập Google), dữ liệu sẽ được ghi trực tiếp vào Google Sheets.
                  </span>
                </div>
              )}
              {backendSyncConfigured === false && (
                <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 text-xs text-amber-950 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    <strong>Chưa bật đồng bộ tự động cho khách mời:</strong> Hãy triển khai{' '}
                    <code className="font-mono font-bold">google-apps-script/Code.gs</code> và thêm
                    biến môi trường <code className="font-mono font-bold">GOOGLE_APPS_SCRIPT_URL</code>{' '}
                    trên Vercel rồi Redeploy.
                  </span>
                </div>
              )}

              {/* Live Summary Stats (clickable filters) */}
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 text-center">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`bg-slate-50 border rounded-xl py-2 px-1 transition-all ${
                    statusFilter === 'all'
                      ? 'border-slate-500 ring-2 ring-slate-300'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="text-sm font-black text-slate-900 tabular-nums">{stats.total}</div>
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Tổng</div>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('yes')}
                  className={`bg-emerald-50 border rounded-xl py-2 px-1 transition-all ${
                    statusFilter === 'yes'
                      ? 'border-emerald-500 ring-2 ring-emerald-200'
                      : 'border-emerald-200 hover:border-emerald-300'
                  }`}
                >
                  <div className="text-sm font-black text-emerald-700 tabular-nums">{stats.yes}</div>
                  <div className="text-[9px] font-bold text-emerald-700 uppercase">Tham gia</div>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('no')}
                  className={`bg-red-50 border rounded-xl py-2 px-1 transition-all ${
                    statusFilter === 'no'
                      ? 'border-red-500 ring-2 ring-red-200'
                      : 'border-red-200 hover:border-red-300'
                  }`}
                >
                  <div className="text-sm font-black text-red-700 tabular-nums">{stats.no}</div>
                  <div className="text-[9px] font-bold text-red-700 uppercase">Vắng</div>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('late')}
                  className={`bg-amber-50 border rounded-xl py-2 px-1 transition-all ${
                    statusFilter === 'late'
                      ? 'border-amber-500 ring-2 ring-amber-200'
                      : 'border-amber-200 hover:border-amber-300'
                  }`}
                >
                  <div className="text-sm font-black text-amber-700 tabular-nums">{stats.late}</div>
                  <div className="text-[9px] font-bold text-amber-700 uppercase">Muộn</div>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('pending')}
                  className={`bg-blue-50 border rounded-xl py-2 px-1 transition-all ${
                    statusFilter === 'pending'
                      ? 'border-blue-500 ring-2 ring-blue-200'
                      : 'border-blue-200 hover:border-blue-300'
                  }`}
                >
                  <div className="text-sm font-black text-blue-700 tabular-nums">{stats.pending}</div>
                  <div className="text-[9px] font-bold text-blue-700 uppercase">Chưa XN</div>
                </button>
              </div>

              {/* Live Guest RSVP List on App */}
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    <Users className="w-4 h-4 text-emerald-600" />
                    <span>Danh sách xác nhận trên App</span>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                    Hiển thị {filteredGuests.length} / {guests.length} đại biểu
                  </span>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Tìm theo tên, chức vụ hoặc ghi chú..."
                    value={guestSearch}
                    onChange={(e) => setGuestSearch(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-base sm:text-xs text-slate-900 font-medium focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'Tất cả' },
                      { id: 'yes', label: 'Có tham gia' },
                      { id: 'no', label: 'Không tham gia' },
                      { id: 'late', label: 'Đến muộn' },
                      { id: 'pending', label: 'Chưa XN' },
                    ] as const
                  ).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setStatusFilter(chip.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                        statusFilter === chip.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <div className="max-h-[40vh] overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 bg-white">
                  {filteredGuests.length > 0 ? (
                    filteredGuests.map((g) => (
                      <div key={g.id} className="p-3 space-y-1.5 hover:bg-slate-50/80 transition-colors">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-extrabold text-slate-900 leading-snug break-words">
                              {g.name}
                            </p>
                            {g.title && (
                              <p className="text-[11px] font-medium text-slate-500 leading-snug break-words">
                                {g.title}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {g.rsvp === 'yes' ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 whitespace-nowrap">
                                Có tham gia
                              </span>
                            ) : g.rsvp === 'no' ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-red-100 text-red-700 whitespace-nowrap">
                                Không tham gia
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 whitespace-nowrap">
                                Chưa XN
                              </span>
                            )}
                            {g.rsvp === 'yes' && g.lateMinutes > 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 whitespace-nowrap">
                                Muộn {g.lateMinutes} phút
                              </span>
                            )}
                          </div>
                        </div>

                        {(g.note || g.updatedAt) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-500">
                            {g.note ? (
                              <span className="inline-flex items-start gap-1 text-slate-700 min-w-0 break-words">
                                <MessageSquare className="w-3 h-3 shrink-0 mt-0.5 text-slate-400" />
                                <span>{g.note}</span>
                              </span>
                            ) : (
                              <span />
                            )}
                            {g.updatedAt && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400 shrink-0">
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>{g.updatedAt}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Không có đại biểu phù hợp với bộ lọc hiện tại.
                    </div>
                  )}
                </div>
              </section>

              {/* Connect Existing Sheet */}
              <section className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  <Link2 className="w-4 h-4 text-blue-600" />
                  <span>Liên kết Google Sheet nạp trước</span>
                </div>
                <form onSubmit={handleSubmitLink} className="space-y-2.5">
                  <input
                    type="text"
                    placeholder="Dán URL hoặc ID Google Sheets..."
                    value={linkInput}
                    onChange={(e) => setLinkInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-900 font-medium focus:outline-none focus:border-blue-500"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={isLoading || isLoggingInGoogle}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                    >
                      {isLoading || isLoggingInGoogle ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      <span>Kết nối &amp; tải danh sách</span>
                    </button>
                    {spreadsheetId && (
                      <button
                        type="button"
                        onClick={onRefresh}
                        disabled={isLoading || isLoggingInGoogle}
                        className="py-2.5 px-3.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5"
                        title="Tải lại dữ liệu từ Google Sheets"
                      >
                        <RefreshCw
                          className={`w-4 h-4 ${
                            isLoading || isLoggingInGoogle ? 'animate-spin' : ''
                          }`}
                        />
                      </button>
                    )}
                  </div>
                </form>

                {publicSheetError && (
                  <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3 text-xs text-amber-950 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{publicSheetError}</span>
                  </div>
                )}

                {spreadsheetMeta && spreadsheetMeta.sheets.length > 1 && (
                  <div className="space-y-1 pt-1">
                    <label className="block text-[11px] font-bold text-slate-600">
                      Trang tính (Tab)
                    </label>
                    <select
                      value={activeSheetTitle}
                      onChange={(e) => onSelectSheetTab(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-base sm:text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-500"
                    >
                      {spreadsheetMeta.sheets.map((s) => (
                        <option key={s.sheetId} value={s.title}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {sheetUrl && (
                  <a
                    href={sheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors shadow-sm"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Mở trên Google Sheets</span>
                  </a>
                )}
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500">
            Mở nhanh bằng đường dẫn <span className="font-mono font-bold">?admin=1</span>
          </span>
          {isGoogleConnected && (
            <button
              type="button"
              onClick={onLogoutGoogle}
              className="text-xs font-bold text-red-600 hover:text-red-700 flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-red-50 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Đăng xuất</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
