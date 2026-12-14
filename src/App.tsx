/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Anchor, Search, QrCode, FileSpreadsheet, Check, Download, Upload, RefreshCw, UserCheck, Users, Printer, ExternalLink } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import * as XLSX from 'xlsx';

interface Guest {
  id: string;
  name: string;
  title: string;
  unit: string;
  rsvp?: 'yes' | 'no' | 'pending';
  familyCount?: number;
  familyNames?: string;
  note?: string;
  updatedAt?: string;
}

const DEFAULT_GUESTS: Guest[] = [
  {
    id: '1',
    name: 'Đại tướng Phan Văn Giang',
    title: 'Bộ trưởng Bộ Quốc phòng',
    unit: 'Bộ Quốc phòng',
    rsvp: 'yes',
    familyCount: 0,
    familyNames: '',
    note: 'Đã xác nhận',
    updatedAt: '2026-12-14 08:00',
  },
  {
    id: '2',
    name: 'Đô đốc Trần Đăng Minh',
    title: 'Tư lệnh Quân chủng Hải quân',
    unit: 'Bộ Tư lệnh Quân chủng',
    rsvp: 'yes',
    familyCount: 1,
    familyNames: 'Phu nhân đi cùng',
    note: '',
    updatedAt: '2026-12-14 08:05',
  },
  {
    id: '3',
    name: 'Trung tướng Nguyễn Văn Bổng',
    title: 'Chính ủy Quân chủng Hải quân',
    unit: 'Bộ Tư lệnh Quân chủng',
    rsvp: 'pending',
    familyCount: 0,
    familyNames: '',
    note: '',
  },
  {
    id: '4',
    name: 'Đại tá Nguyễn Văn Dũng',
    title: 'Lữ đoàn trưởng Lữ đoàn 162',
    unit: 'Lữ đoàn 162, Vùng 4',
    rsvp: 'yes',
    familyCount: 0,
    familyNames: '',
    note: '',
  },
  {
    id: '5',
    name: 'Thượng tá Lê Bá Hải',
    title: 'Chính ủy Lữ đoàn 162',
    unit: 'Lữ đoàn 162, Vùng 4',
    rsvp: 'yes',
    familyCount: 0,
    familyNames: '',
    note: '',
  },
];

export default function App() {
  const [guests, setGuests] = useState<Guest[]>(() => {
    const saved = localStorage.getItem('brigade162_guests_v6');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { return DEFAULT_GUESTS; }
    }
    return DEFAULT_GUESTS;
  });

  const [selectedId, setSelectedId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    const guestParam = params.get('guest') || params.get('delegate');
    return guestParam || DEFAULT_GUESTS[0].id;
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [activeTab, setActiveTab] = useState<'lookup' | 'table'>('lookup');

  // Google Sheets integration state
  const [spreadsheetId, setSpreadsheetId] = useState<string>(() => localStorage.getItem('brigade162_sheet_id') || '');
  const [sheetUrl, setSheetUrl] = useState<string>(() => localStorage.getItem('brigade162_sheet_url') || '');
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<string>('');

  // RSVP Form local state for selected guest
  const currentGuest = guests.find(g => g.id === selectedId) || guests[0];
  
  const [rsvpStatus, setRsvpStatus] = useState<'yes' | 'no' | 'pending'>(currentGuest?.rsvp || 'pending');
  const [familyCount, setFamilyCount] = useState<number>(currentGuest?.familyCount || 0);
  const [familyNames, setFamilyNames] = useState<string>(currentGuest?.familyNames || '');
  const [guestNote, setGuestNote] = useState<string>(currentGuest?.note || '');

  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (currentGuest) {
      setRsvpStatus(currentGuest.rsvp || 'pending');
      setFamilyCount(currentGuest.familyCount || 0);
      setFamilyNames(currentGuest.familyNames || '');
      setGuestNote(currentGuest.note || '');
    }
  }, [selectedId, guests]);

  useEffect(() => {
    localStorage.setItem('brigade162_guests_v6', JSON.stringify(guests));
  }, [guests]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const guestParam = params.get('guest') || params.get('delegate');
    if (guestParam && guests.some(g => g.id === guestParam)) {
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

  const filteredGuests = guests.filter(
    g =>
      g.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      g.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      g.unit.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleSelectGuest = (id: string) => {
    setSelectedId(id);
    setIsDropdownOpen(false);
    setSearchQuery('');
    const newUrl = `${window.location.pathname}?guest=${id}`;
    window.history.pushState({ path: newUrl }, '', newUrl);
  };

  // Save RSVP update and auto sync if spreadsheet connected
  const handleSaveRsvp = async () => {
    const updated = guests.map(g => {
      if (g.id === currentGuest.id) {
        return {
          ...g,
          rsvp: rsvpStatus,
          familyCount: rsvpStatus === 'yes' ? familyCount : 0,
          familyNames: rsvpStatus === 'yes' ? familyNames : '',
          note: guestNote,
          updatedAt: new Date().toLocaleString('vi-VN'),
        };
      }
      return g;
    });
    setGuests(updated);
    alert('Đã xác nhận tham gia thành công!');

    if (spreadsheetId) {
      await syncToGoogleSheets(updated);
    }
  };

  // Google Sheets sync
  const getOAuthToken = async (): Promise<string | null> => {
    try {
      return (window as any).__google_oauth_token || localStorage.getItem('google_oauth_token');
    } catch (e) {
      return null;
    }
  };

  const createOrSyncGoogleSheet = async (dataToSync: Guest[]) => {
    setIsSyncing(true);
    setSyncStatus('Đang kết nối Google Sheets...');

    try {
      const token = await getOAuthToken();
      if (!token) {
        setSyncStatus('Chưa có token OAuth. Vui lòng cấp quyền Google Sheets ở lần đầu tiên.');
        setIsSyncing(false);
        handleExportExcel();
        return;
      }

      let targetSpreadsheetId = spreadsheetId;

      if (!targetSpreadsheetId) {
        setSyncStatus('Đang tạo Google Sheet mới...');
        const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            properties: {
              title: `Xác Nhận Tham Gia Lễ Đón Nhận Lữ Đoàn 162 - ${new Date().toLocaleDateString('vi-VN')}`
            }
          })
        });

        const createData = await createRes.json();
        if (createData.spreadsheetId) {
          targetSpreadsheetId = createData.spreadsheetId;
          const url = createData.spreadsheetUrl;
          setSpreadsheetId(targetSpreadsheetId);
          setSheetUrl(url);
          localStorage.setItem('brigade162_sheet_id', targetSpreadsheetId);
          localStorage.setItem('brigade162_sheet_url', url);
        } else {
          throw new Error('Không thể tạo Google Sheet');
        }
      }

      // Sheet columns configured precisely with individual columns for family members & counts
      setSyncStatus('Đang ghi dữ liệu vào Google Sheets...');
      const rows = [
        ["STT", "Họ và Tên", "Chức Vụ", "Đơn Vị", "Xác Nhận Tham Gia", "Số Lượng Người Thân Đi Cùng", "Tên / Ghi Chú Người Thân", "Ghi Chú Khác", "Cập Nhật Lần Cuối"],
        ...dataToSync.map((g, idx) => [
          idx + 1,
          g.name,
          g.title,
          g.unit,
          g.rsvp === 'yes' ? 'Có tham gia' : g.rsvp === 'no' ? 'Không tham gia' : 'Chưa xác nhận',
          g.familyCount || 0,
          g.familyNames || '',
          g.note || '',
          g.updatedAt || 'Chưa cập nhật'
        ])
      ];

      const updateRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${targetSpreadsheetId}/values/A1:I${rows.length}?valueInputOption=USER_ENTERED`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          range: `A1:I${rows.length}`,
          majorDimension: 'ROWS',
          values: rows,
        })
      });

      if (updateRes.ok) {
        setSyncStatus('Đồng bộ Google Sheets thành công!');
        alert('Đã đồng bộ thành công lên Google Sheets!');
      } else {
        throw new Error('Lỗi ghi dữ liệu Sheets API');
      }

    } catch (err: any) {
      console.error(err);
      setSyncStatus('Lỗi đồng bộ: ' + (err.message || 'Vui lòng xuất Excel dự phòng'));
      handleExportExcel();
    } finally {
      setIsSyncing(false);
    }
  };

  const syncToGoogleSheets = async (dataToSync: Guest[]) => {
    if (!spreadsheetId) return;
    await createOrSyncGoogleSheet(dataToSync);
  };

  // Download Excel Template
  const handleDownloadTemplate = () => {
    const templateData = [
      {
        "Họ và tên": "Đại tướng Phan Văn Giang",
        "Chức vụ": "Bộ trưởng Bộ Quốc phòng",
        "Đơn vị": "Bộ Quốc phòng",
        "Xác nhận tham gia (Có/Không)": "Có",
        "Số lượng người thân đi cùng": 0,
        "Tên / Ghi chú người thân": "",
        "Ghi chú": "Đã xác nhận"
      },
      {
        "Họ và tên": "Đô đốc Trần Đăng Minh",
        "Chức vụ": "Tư lệnh Quân chủng Hải quân",
        "Đơn vị": "Bộ Tư lệnh Quân chủng",
        "Xác nhận tham gia (Có/Không)": "Có",
        "Số lượng người thân đi cùng": 1,
        "Tên / Ghi chú người thân": "Phu nhân đi cùng",
        "Ghi chú": ""
      }
    ];

    const worksheet = XLSX.utils.json_to_sheet(templateData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "DanhSachKhachMoi");
    XLSX.writeFile(workbook, "Mau_Danh_Sach_Khach_Moi_Lu_Doan_162.xlsx");
  };

  // Export to Excel
  const handleExportExcel = () => {
    const exportData = guests.map((g, idx) => ({
      "STT": idx + 1,
      "Họ và tên": g.name,
      "Chức vụ": g.title,
      "Đơn vị": g.unit,
      "Xác nhận tham gia": g.rsvp === 'yes' ? 'Có' : g.rsvp === 'no' ? 'Không' : 'Chưa xác nhận',
      "Số lượng người thân đi cùng": g.familyCount || 0,
      "Tên / Ghi chú người thân": g.familyNames || '',
      "Ghi chú": g.note || '',
      "Cập nhật lần cuối": g.updatedAt || '',
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "XacNhanThamGia");
    XLSX.writeFile(workbook, `Danh_Sach_Xac_Nhan_L162_${new Date().toISOString().slice(0,10)}.xlsx`);
  };

  // Handle Excel File Upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const workbook = XLSX.read(bstr, { type: 'binary' });
        const wsname = workbook.SheetNames[0];
        const ws = workbook.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json<any>(ws);

        if (data.length > 0) {
          const parsedGuests: Guest[] = data.map((row, idx) => {
            const rsvpRaw = String(row['Xác nhận tham gia (Có/Không)'] || row['Xác nhận tham gia'] || row['Xac nhan tham gia'] || 'Chưa xác nhận').toLowerCase();
            const isYes = rsvpRaw.includes('có') || rsvpRaw.includes('yes') || rsvpRaw.includes('tham gia');
            const isNo = rsvpRaw.includes('không') || rsvpRaw.includes('ko') || rsvpRaw.includes('no');

            return {
              id: `excel-${Date.now()}-${idx}`,
              name: row['Họ và tên'] || row['Ho va ten'] || row['Name'] || `Khách mời ${idx + 1}`,
              title: row['Chức vụ'] || row['Chuc vu'] || row['Title'] || 'Đại biểu',
              unit: row['Đơn vị'] || row['Don vi'] || row['Unit'] || 'Lữ đoàn 162',
              rsvp: isYes ? 'yes' : isNo ? 'no' : 'pending',
              familyCount: Number(row['Số lượng người thân đi cùng'] || row['Số lượng người thân'] || 0),
              familyNames: String(row['Tên / Ghi chú người thân'] || row['Ghi chú người thân / Khác'] || ''),
              note: String(row['Ghi chú'] || ''),
              updatedAt: new Date().toLocaleString('vi-VN'),
            };
          });

          setGuests(parsedGuests);
          setSelectedId(parsedGuests[0].id);
          setShowImportModal(false);
          alert(`Đã nhập thành công ${parsedGuests.length} khách mời từ file Excel!`);
        } else {
          alert('File Excel không có dữ liệu.');
        }
      } catch (err) {
        alert('Lỗi đọc file Excel.');
      }
    };
    reader.readAsBinaryString(file);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      {/* Light Clean Header (White & Light Blue) */}
      <header className="bg-white border-b border-blue-100 shadow-sm px-4 py-4 sticky top-0 z-50">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white font-bold shadow-md shadow-blue-500/20">
              <Anchor className="w-6 h-6" />
            </div>
            <div>
              <div className="text-[10px] font-bold text-blue-600 uppercase tracking-widest">
                LỮ ĐOÀN 162 - VÙNG 4 HẢI QUÂN
              </div>
              <h1 className="text-lg md:text-xl font-extrabold text-slate-900">
                XÁC NHẬN THAM GIA LỄ ĐÓN NHẬN ANH HÙNG LLVTND
              </h1>
            </div>
          </div>

          {/* Action buttons & Google Sheets sync (Removed '& đồng bộ' wording) */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setActiveTab(activeTab === 'lookup' ? 'table' : 'lookup')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'table'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
              }`}
            >
              {activeTab === 'lookup' ? '📊 Xem Bảng Tổng Hợp' : '🔍 Tra Cứu Cá Nhân'}
            </button>

            <button
              onClick={() => createOrSyncGoogleSheet(guests)}
              disabled={isSyncing}
              className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow transition-all disabled:opacity-50"
            >
              {isSyncing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ExternalLink className="w-4 h-4" />}
              <span>{spreadsheetId ? 'Google Sheets' : 'Tạo Google Sheet'}</span>
            </button>

            <button
              onClick={() => setShowImportModal(true)}
              className="flex items-center gap-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 px-3.5 py-2 rounded-xl text-xs font-bold transition-all"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Nhập / Xuất Excel</span>
            </button>
          </div>
        </div>
      </header>

      {/* Sheet Link Notification if Connected */}
      {sheetUrl && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs text-emerald-800 text-center flex items-center justify-center gap-2">
          <span>Đã kết nối Google Sheets!</span>
          <a href={sheetUrl} target="_blank" rel="noreferrer" className="font-bold underline text-emerald-900 hover:text-emerald-700">
            Mở Sheet trên Drive ↗
          </a>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-6 space-y-6">
        
        {activeTab === 'lookup' ? (
          <div className="space-y-6">
            {/* Search Bar with Autocomplete Dropdown */}
            <div className="relative" ref={searchRef}>
              <div className="bg-white border-2 border-blue-200 rounded-2xl p-2.5 shadow-md flex items-center gap-3">
                <Search className="w-5 h-5 text-blue-500 ml-3" />
                <input
                  type="text"
                  placeholder="Gõ tên khách mời, chức vụ hoặc đơn vị để xác nhận..."
                  value={searchQuery}
                  onFocus={() => setIsDropdownOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setIsDropdownOpen(true);
                  }}
                  className="w-full bg-transparent text-slate-900 placeholder-slate-400 text-sm md:text-base focus:outline-none py-1.5"
                />
              </div>

              {/* Autocomplete Dropdown List */}
              {isDropdownOpen && (
                <div className="absolute left-0 right-0 mt-2 bg-white border-2 border-blue-200 rounded-2xl shadow-xl max-h-80 overflow-y-auto z-50 divide-y divide-slate-100">
                  {filteredGuests.length > 0 ? (
                    filteredGuests.map(g => (
                      <div
                        key={g.id}
                        onClick={() => handleSelectGuest(g.id)}
                        className={`p-3.5 cursor-pointer transition-colors flex items-center justify-between hover:bg-blue-50 ${
                          g.id === selectedId ? 'bg-blue-100/70 font-bold text-blue-900' : 'text-slate-800'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-extrabold text-slate-900">{g.name}</div>
                          <div className="text-xs text-blue-600">{g.title} — <span className="text-slate-500">{g.unit}</span></div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold uppercase ${
                            g.rsvp === 'yes' ? 'bg-emerald-100 text-emerald-800' : g.rsvp === 'no' ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {g.rsvp === 'yes' ? 'Tham gia' : g.rsvp === 'no' ? 'Không tham gia' : 'Chưa xác nhận'}
                          </span>
                          {g.id === selectedId && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="p-4 text-center text-xs text-slate-500">
                      Không tìm thấy khách mời phù hợp.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Selected Guest RSVP Card */}
            {currentGuest && (
              <div className="bg-white border-2 border-blue-200 rounded-3xl p-6 md:p-8 shadow-xl relative overflow-hidden space-y-6">
                <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-blue-400 via-indigo-500 to-blue-600"></div>

                {/* Guest Info */}
                <div className="text-center space-y-1.5 border-b border-slate-100 pb-6">
                  <span className="inline-block bg-blue-50 text-blue-700 text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider border border-blue-200">
                    Thư Mời Khách Mời
                  </span>
                  <h2 className="text-2xl md:text-3xl font-black text-slate-900">{currentGuest.name}</h2>
                  <p className="text-base font-bold text-blue-600">{currentGuest.title}</p>
                  <p className="text-xs text-slate-600">{currentGuest.unit}</p>
                </div>

                {/* RSVP Section (Xác nhận tham gia & Người thân) */}
                <div className="bg-blue-50/50 border border-blue-200 rounded-2xl p-5 md:p-6 shadow-inner space-y-5">
                  <div className="flex items-center gap-2 text-blue-900 text-xs font-bold uppercase tracking-wider">
                    <UserCheck className="w-5 h-5 text-blue-600" /> Xác Nhận Tham Gia Lễ Đón Nhận
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() => setRsvpStatus('yes')}
                      className={`flex items-center justify-center gap-2.5 p-4 rounded-2xl border-2 font-bold text-sm transition-all ${
                        rsvpStatus === 'yes'
                          ? 'bg-emerald-500 border-emerald-600 text-white shadow-md shadow-emerald-500/20'
                          : 'bg-white border-blue-200 text-slate-700 hover:bg-blue-50'
                      }`}
                    >
                      <span className={`w-5 h-5 rounded-full border flex items-center justify-center ${rsvpStatus === 'yes' ? 'bg-white text-emerald-600 border-white' : 'border-slate-300'}`}>
                        {rsvpStatus === 'yes' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                      <span>Có tham gia</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRsvpStatus('no')}
                      className={`flex items-center justify-center gap-2.5 p-4 rounded-2xl border-2 font-bold text-sm transition-all ${
                        rsvpStatus === 'no'
                          ? 'bg-red-500 border-red-600 text-white shadow-md shadow-red-500/20'
                          : 'bg-white border-blue-200 text-slate-700 hover:bg-blue-50'
                      }`}
                    >
                      <span className={`w-5 h-5 rounded-full border flex items-center justify-center ${rsvpStatus === 'no' ? 'bg-white text-red-600 border-white' : 'border-slate-300'}`}>
                        {rsvpStatus === 'no' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                      <span>Không tham gia</span>
                    </button>
                  </div>

                  {/* If YES: Family members & Notes */}
                  {rsvpStatus === 'yes' && (
                    <div className="bg-white p-4 rounded-2xl border border-blue-200 space-y-3 animate-fadeIn shadow-sm">
                      <div className="flex items-center gap-2 text-xs font-bold text-blue-900">
                        <Users className="w-4 h-4 text-blue-600" /> Thông tin người thân đi cùng & ghi chú
                      </div>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">Số lượng người thân</label>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            value={familyCount}
                            onChange={(e) => setFamilyCount(parseInt(e.target.value) || 0)}
                            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] text-slate-500 mb-1">Tên / Ghi chú người thân đi cùng</label>
                          <input
                            type="text"
                            placeholder="VD: Phu nhân Nguyễn Thị B"
                            value={familyNames}
                            onChange={(e) => setFamilyNames(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* General Note */}
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Ghi chú thêm (nếu có)</label>
                    <input
                      type="text"
                      placeholder="VD: Đến muộn 15 phút do công tác..."
                      value={guestNote}
                      onChange={(e) => setGuestNote(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <button
                    onClick={handleSaveRsvp}
                    className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-lg shadow-blue-500/20 transition-transform active:scale-95 flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>Xác Nhận</span>
                  </button>
                </div>

                {/* QR Code Section */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="text-center sm:text-left space-y-1">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5 justify-center sm:justify-start">
                      <QrCode className="w-4 h-4 text-blue-600" /> Mã QR Thiệp Mời Cá Nhân
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Quét mã để mở trực tiếp trang xác nhận tham gia trên điện thoại.
                    </p>
                  </div>
                  <div className="bg-white p-2 rounded-xl shadow border border-slate-200">
                    <QRCodeSVG
                      value={`${window.location.origin}/?guest=${currentGuest.id}`}
                      size={75}
                      level="M"
                      includeMargin={false}
                    />
                  </div>
                </div>

              </div>
            )}
          </div>
        ) : (
          /* Table Summary View for Printing with individual columns for guest counts & relatives in Sheet */
          <div className="bg-white border border-blue-100 rounded-3xl p-6 shadow-sm space-y-6">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">Danh Sách Tổng Hợp Xác Nhận Tham Gia</h3>
                <p className="text-xs text-slate-500">Thông tin khách mời, số lượng và tên người thân được chia tách thành các cột chuẩn trong Sheet.</p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-bold shadow"
                >
                  <Printer className="w-4 h-4" />
                  <span>In Danh Sách</span>
                </button>
                <button
                  onClick={handleExportExcel}
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-xl text-xs font-bold shadow"
                >
                  <Download className="w-4 h-4" />
                  <span>Tải Excel</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-blue-50/70 border-b border-blue-100 text-blue-900 text-xs uppercase tracking-wider">
                    <th className="py-3 px-3 font-bold">STT</th>
                    <th className="py-3 px-4 font-bold">Họ và Tên</th>
                    <th className="py-3 px-4 font-bold">Chức Vụ & Đơn Vị</th>
                    <th className="py-3 px-3 font-bold text-center">Xác Nhận</th>
                    <th className="py-3 px-3 font-bold text-center">SL Người Thân</th>
                    <th className="py-3 px-4 font-bold">Tên / Ghi Chú Người Thân</th>
                    <th className="py-3 px-4 font-bold">Ghi Chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {guests.map((g, idx) => (
                    <tr key={g.id} className="hover:bg-blue-50/30">
                      <td className="py-3 px-3 font-mono font-bold text-slate-500">{idx + 1}</td>
                      <td className="py-3 px-4 font-extrabold text-slate-900">{g.name}</td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-blue-600">{g.title}</div>
                        <div className="text-slate-500">{g.unit}</div>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className={`inline-block px-2.5 py-1 rounded-full font-bold uppercase text-[10px] ${
                          g.rsvp === 'yes' ? 'bg-emerald-100 text-emerald-800' : g.rsvp === 'no' ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {g.rsvp === 'yes' ? 'Có' : g.rsvp === 'no' ? 'Không' : 'Chưa'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center font-bold text-blue-700">
                        {g.rsvp === 'yes' ? (g.familyCount || 0) : '-'}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{g.familyNames || '-'}</td>
                      <td className="py-3 px-4 text-slate-600">{g.note || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </main>

      {/* Import / Export Excel Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white border border-blue-200 rounded-3xl max-w-xl w-full p-6 md:p-8 shadow-2xl text-slate-800 space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black flex items-center gap-2 text-blue-900">
                <FileSpreadsheet className="w-5 h-5 text-blue-600" />
                Quản Lý Danh Sách & File Excel
              </h3>
              <button
                onClick={() => setShowImportModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            {/* Step 1: Download Template */}
            <div className="bg-blue-50/50 p-4 rounded-2xl border border-blue-100 space-y-3">
              <span className="text-xs font-bold text-blue-900 uppercase tracking-wider block">
                1. Tải file mẫu Excel danh sách khách mời
              </span>
              <button
                onClick={handleDownloadTemplate}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white font-bold px-4 py-2.5 rounded-xl text-xs shadow"
              >
                <Download className="w-4 h-4" />
                <span>Tải File Mẫu Excel (.xlsx)</span>
              </button>
            </div>

            {/* Step 2: Upload Excel File */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                2. Tải lên file Excel danh sách khách mời
              </span>
              <label className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-3 rounded-xl text-xs shadow cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Chọn File Excel Từ Máy Tính</span>
                <input
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="bg-white border-t border-blue-100 py-4 text-center text-xs text-slate-500">
        Lữ đoàn 162 - Vùng 4 Hải quân © 2026 • Hệ thống Xác nhận Tham gia & Google Sheets
      </footer>
    </div>
  );
}
