import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { SheetGuest, SpreadsheetMeta, extractSpreadsheetId } from '../lib/sheetsService';
import { normalizeVi } from '../lib/guestSearch';

interface SheetConfigDrawerProps {
  open: boolean;
  onClose: () => void;
  isAdminAuthenticated: boolean;
  isCheckingAdminAuth: boolean;
  isLoggingInAdmin: boolean;
  adminAuthError: string | null;
  onAdminLogin: (password: string) => Promise<void> | void;
  onAdminLogout: () => void;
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
  isAdminAuthenticated,
  isCheckingAdminAuth,
  isLoggingInAdmin,
  adminAuthError,
  onAdminLogin,
  onAdminLogout,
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
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'yes' | 'no' | 'late' | 'pending'>(
    'all'
  );
  const [guestSearch, setGuestSearch] = useState('');

  useEffect(() => {
    setLinkInput(spreadsheetId);
  }, [spreadsheetId, open]);

  useEffect(() => {
    if (!isAdminAuthenticated || !open) {
      setPasswordInput('');
      setShowPassword(false);
    }
  }, [isAdminAuthenticated, open]);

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

  const handleSubmitLogin = (e: React.FormEvent) => {
    e.preventDefault();
    void onAdminLogin(passwordInput);
  };

  const respondedCount = stats.yes + stats.no;
  const responsePercent =
    stats.total > 0 ? Math.round((respondedCount / stats.total) * 100) : 0;
  const yesPercent = stats.total > 0 ? (stats.yes / stats.total) * 100 : 0;
  const noPercent = stats.total > 0 ? (stats.no / stats.total) * 100 : 0;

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
                Quản trị viên — Tổng quan xác nhận
              </h2>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {isAdminAuthenticated
                  ? 'Đã đăng nhập quản trị viên'
                  : 'Đăng nhập bằng mật khẩu quản trị'}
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
          {isCheckingAdminAuth ? (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8 text-center space-y-3">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600 mx-auto" />
              <p className="text-xs font-semibold text-slate-600">
                Đang kiểm tra phiên đăng nhập quản trị...
              </p>
            </div>
          ) : !isAdminAuthenticated ? (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
              <div className="text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-base font-black text-slate-900">
                  Đăng nhập Quản trị viên
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed max-w-sm mx-auto">
                  Nhập mật khẩu quản trị để xem tổng quan tình hình xác nhận tham gia trực tiếp
                  trên web và mở Google Sheets. Giao diện khách mời không yêu cầu đăng nhập.
                </p>
              </div>

              <form onSubmit={handleSubmitLogin} className="space-y-3 max-w-sm mx-auto">
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Nhập mật khẩu quản trị..."
                    autoComplete="current-password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    disabled={isLoggingInAdmin}
                    className="w-full bg-white border border-slate-300 rounded-xl pl-3.5 pr-10 py-2.5 text-base sm:text-sm text-slate-900 font-semibold focus:outline-none focus:border-emerald-500"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {adminAuthError && (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-2.5 text-xs text-red-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-snug">{adminAuthError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLoggingInAdmin || !passwordInput.trim()}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  {isLoggingInAdmin ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang xác thực...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Đăng nhập Quản trị</span>
                    </>
                  )}
                </button>
              </form>
            </div>
          ) : (
            <>
              {/* Quick Action Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={isLoading}
                  className="flex-1 min-w-[140px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>{isLoading ? 'Đang tải...' : 'Tải lại dữ liệu'}</span>
                </button>
                {sheetUrl && (
                  <a
                    href={sheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-[160px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors shadow-sm"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Mở trên Google Sheets</span>
                  </a>
                )}
              </div>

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

              {/* Response Progress Overview */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-extrabold text-slate-700">Tiến độ xác nhận tổng quan</span>
                  <span className="font-black text-slate-900 tabular-nums">
                    {respondedCount}/{stats.total} đại biểu ({responsePercent}%)
                  </span>
                </div>
                <div className="w-full h-3 rounded-full bg-slate-200 overflow-hidden flex">
                  {yesPercent > 0 && (
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${yesPercent}%` }}
                      title={`Có tham gia: ${stats.yes}`}
                    />
                  )}
                  {noPercent > 0 && (
                    <div
                      className="h-full bg-red-500 transition-all duration-300"
                      style={{ width: `${noPercent}%` }}
                      title={`Không tham gia: ${stats.no}`}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    Có tham gia ({stats.yes})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                    Không tham gia ({stats.no})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                    Chưa XN ({stats.pending})
                  </span>
                </div>
              </div>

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

              {/* Collapsible Advanced Google Sheets Settings */}
              <details className="bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden group">
                <summary className="cursor-pointer select-none px-4 py-3 text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center justify-between gap-2 hover:bg-slate-100/80 transition-colors">
                  <span className="flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-blue-600" />
                    <span>Cài đặt nâng cao Google Sheets</span>
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 normal-case">
                    {isGoogleConnected ? googleEmail || 'Đã kết nối Google' : 'Tùy chọn'}
                  </span>
                </summary>
                <div className="p-4 pt-2 space-y-3 border-t border-slate-200 bg-white">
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

                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    {!isGoogleConnected ? (
                      <button
                        type="button"
                        onClick={onConnectGoogle}
                        disabled={isLoggingInGoogle}
                        className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-60 border border-slate-300 text-slate-800 font-bold text-xs flex items-center gap-2 transition-colors"
                      >
                        {isLoggingInGoogle ? (
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                        ) : (
                          <GoogleIcon />
                        )}
                        <span>Kết nối Google (tùy chọn để đổi Tab)</span>
                      </button>
                    ) : (
                      <>
                        <span className="text-[11px] font-medium text-slate-600 truncate">
                          Google: <strong>{googleEmail || 'Đã đăng nhập'}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={onLogoutGoogle}
                          className="text-xs font-bold text-slate-600 hover:text-red-600 flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-red-50 transition-colors"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Ngắt Google</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </details>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500">
            Mở nhanh bằng đường dẫn <span className="font-mono font-bold">?admin=1</span>
          </span>
          {isAdminAuthenticated && (
            <button
              type="button"
              onClick={onAdminLogout}
              className="text-xs font-bold text-red-600 hover:text-red-700 flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-red-50 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Đăng xuất quản trị</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
