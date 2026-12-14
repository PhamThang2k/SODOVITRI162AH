/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Anchor, Search, QrCode, Check, UserCheck, Users } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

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
    rsvp: 'pending',
    familyCount: 0,
    familyNames: '',
    note: '',
  },
  {
    id: '2',
    name: 'Đô đốc Trần Đăng Minh',
    title: 'Tư lệnh Quân chủng Hải quân',
    unit: 'Bộ Tư lệnh Quân chủng',
    rsvp: 'pending',
    familyCount: 0,
    familyNames: '',
    note: '',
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
    rsvp: 'pending',
    familyCount: 0,
    familyNames: '',
    note: '',
  },
  {
    id: '5',
    name: 'Thượng tá Lê Bá Hải',
    title: 'Chính ủy Lữ đoàn 162',
    unit: 'Lữ đoàn 162, Vùng 4',
    rsvp: 'pending',
    familyCount: 0,
    familyNames: '',
    note: '',
  },
];

export default function App() {
  const [guests, setGuests] = useState<Guest[]>(() => {
    const saved = localStorage.getItem('brigade162_guests_v10');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { return DEFAULT_GUESTS; }
    }
    return DEFAULT_GUESTS;
  });

  const [selectedId, setSelectedId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    const guestParam = params.get('guest') || params.get('delegate');
    return guestParam || '';
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Google Sheets integration state in background
  const [spreadsheetId] = useState<string>(() => localStorage.getItem('brigade162_sheet_id') || '');

  // RSVP Form local state for selected guest
  const currentGuest = guests.find(g => g.id === selectedId);
  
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
    localStorage.setItem('brigade162_guests_v10', JSON.stringify(guests));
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

  // Google Sheets sync in background
  const getOAuthToken = async (): Promise<string | null> => {
    try {
      return (window as any).__google_oauth_token || localStorage.getItem('google_oauth_token');
    } catch (e) {
      return null;
    }
  };

  const createOrSyncGoogleSheet = async (dataToSync: Guest[]) => {
    try {
      const token = await getOAuthToken();
      if (!token || !spreadsheetId) return;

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

      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A1:I${rows.length}?valueInputOption=USER_ENTERED`, {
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
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleSaveRsvp = async () => {
    if (!currentGuest) return;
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
      await createOrSyncGoogleSheet(updated);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col font-sans relative overflow-x-hidden">
      
      {/* Background with Bronze Drum (Trống đồng) motif image */}
      <div 
        className="absolute inset-0 z-0 opacity-25 pointer-events-none bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: `url('/public/assets/aistudio/image_5759ce4b.png')` }}
      ></div>

      {/* Clean Header: Logo and Subtitle */}
      <header className="bg-white/95 backdrop-blur border-b border-blue-200 shadow-sm px-4 py-3 sticky top-0 z-50">
        <div className="max-w-4xl mx-auto flex items-center gap-3">
          <div className="w-10 h-10 md:w-11 md:h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center text-white font-bold shadow-md shadow-blue-500/20 shrink-0">
            <Anchor className="w-5 h-5 md:w-6 md:h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-xs md:text-sm font-extrabold text-slate-900 truncate">
              Lữ đoàn 162 Hải quân
            </h1>
            <p className="text-[11px] md:text-xs font-black text-red-600 tracking-tight mt-0.5 leading-snug">
              XÁC NHẬN THAM GIA LỄ ĐÓN NHẬN DANH HIỆU AHLLVT NHÂN DÂN CỦA LỮ ĐOÀN 162
            </p>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 md:py-8 space-y-6 relative z-10">
        
        {/* Step 1: Thư mời thủ trưởng & Gõ để chọn tên từ danh sách */}
        <div className="bg-white/95 backdrop-blur border-2 border-blue-300 rounded-3xl p-5 md:p-8 shadow-2xl relative overflow-hidden space-y-6">
          <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-blue-500 via-indigo-600 to-blue-700"></div>

          <div className="text-center space-y-2">
            <span className="inline-block bg-blue-100 text-blue-900 text-xs font-black px-4 py-1.5 rounded-full uppercase tracking-wider border border-blue-300 shadow-sm">
              THƯ MỜI THỦ TRƯỞNG & ĐẠI BIỂU
            </span>
            <p className="text-xs text-slate-600 font-medium">
              Vui lòng gõ tên hoặc chức vụ vào ô bên dưới để chọn tên của bạn từ danh sách:
            </p>
          </div>

          {/* Search Bar with Autocomplete Dropdown */}
          <div className="relative" ref={searchRef}>
            <div className="bg-slate-50 border-2 border-blue-400 rounded-2xl p-3 shadow-inner flex items-center gap-3">
              <Search className="w-5 h-5 text-blue-600 ml-2 shrink-0" />
              <input
                type="text"
                placeholder="Gõ tên khách mời, chức vụ hoặc đơn vị để chọn..."
                value={searchQuery}
                onFocus={() => setIsDropdownOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIsDropdownOpen(true);
                }}
                className="w-full bg-transparent text-slate-900 placeholder-slate-400 text-sm md:text-base focus:outline-none font-medium"
              />
            </div>

            {/* Autocomplete Dropdown List */}
            {isDropdownOpen && (
              <div className="absolute left-0 right-0 mt-2 bg-white border-2 border-blue-300 rounded-2xl shadow-2xl max-h-72 overflow-y-auto z-50 divide-y divide-slate-100">
                {filteredGuests.length > 0 ? (
                  filteredGuests.map(g => (
                    <div
                      key={g.id}
                      onClick={() => handleSelectGuest(g.id)}
                      className={`p-4 cursor-pointer transition-colors flex items-center justify-between hover:bg-blue-50 ${
                        g.id === selectedId ? 'bg-blue-100/80 font-bold text-blue-950' : 'text-slate-800'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-extrabold text-slate-900">{g.name}</div>
                        <div className="text-xs text-blue-700 font-semibold">{g.title} — <span className="text-slate-500">{g.unit}</span></div>
                      </div>
                      <Check className={`w-4 h-4 text-blue-600 ${g.id === selectedId ? 'opacity-100' : 'opacity-0'}`} />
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

          {/* Step 2: Sau khi chọn xong hiển thị Tên, Cấp bậc, Chức vụ */}
          {currentGuest ? (
            <div className="bg-gradient-to-br from-blue-50 via-indigo-50/70 to-blue-50 border-2 border-blue-300 rounded-2xl p-6 text-center space-y-2 animate-fadeIn shadow-inner">
              <span className="text-[11px] font-extrabold text-blue-800 uppercase tracking-widest block">Đại biểu đã chọn</span>
              <h2 className="text-2xl md:text-3xl font-black text-slate-900">{currentGuest.name}</h2>
              <p className="text-base font-extrabold text-blue-700">{currentGuest.title}</p>
              <p className="text-xs font-semibold text-slate-600">{currentGuest.unit}</p>
            </div>
          ) : (
            <div className="bg-slate-50 border border-dashed border-slate-300 rounded-2xl p-6 text-center text-xs text-slate-500 font-medium">
              Chưa chọn tên khách mời. Vui lòng gõ tìm kiếm và chọn tên của bạn ở ô phía trên.
            </div>
          )}

          {/* Step 3: Hiện xuống bên dưới Xác nhận tham gia */}
          {currentGuest && (
            <div className="bg-blue-50/80 border-2 border-blue-200 rounded-2xl p-5 md:p-6 shadow-inner space-y-5 animate-fadeIn">
              <div className="flex items-center gap-2 text-blue-950 text-xs font-bold uppercase tracking-wider">
                <UserCheck className="w-5 h-5 text-blue-600" /> Xác Nhận Tham Gia Lễ Đón Nhận
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setRsvpStatus('yes')}
                  className={`flex items-center justify-center gap-2.5 p-4 rounded-2xl border-2 font-bold text-sm transition-all ${
                    rsvpStatus === 'yes'
                      ? 'bg-emerald-600 border-emerald-700 text-white shadow-lg shadow-emerald-500/30 scale-[1.02]'
                      : 'bg-white border-blue-300 text-slate-700 hover:bg-blue-50'
                  }`}
                >
                  <span className={`w-5 h-5 rounded-full border flex items-center justify-center ${rsvpStatus === 'yes' ? 'bg-white text-emerald-700 border-white' : 'border-slate-300'}`}>
                    {rsvpStatus === 'yes' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </span>
                  <span>Có tham gia</span>
                </button>

                <button
                  type="button"
                  onClick={() => setRsvpStatus('no')}
                  className={`flex items-center justify-center gap-2.5 p-4 rounded-2xl border-2 font-bold text-sm transition-all ${
                    rsvpStatus === 'no'
                      ? 'bg-red-600 border-red-700 text-white shadow-lg shadow-red-500/30 scale-[1.02]'
                      : 'bg-white border-blue-300 text-slate-700 hover:bg-blue-50'
                  }`}
                >
                  <span className={`w-5 h-5 rounded-full border flex items-center justify-center ${rsvpStatus === 'no' ? 'bg-white text-red-700 border-white' : 'border-slate-300'}`}>
                    {rsvpStatus === 'no' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </span>
                  <span>Không tham gia</span>
                </button>
              </div>

              {/* If YES: Family members & Notes */}
              {rsvpStatus === 'yes' && (
                <div className="bg-white p-4 rounded-2xl border border-blue-300 space-y-3 animate-fadeIn shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-bold text-blue-950">
                    <Users className="w-4 h-4 text-blue-600" /> Thông tin người thân đi cùng & ghi chú
                  </div>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Số lượng người thân</label>
                      <input
                        type="number"
                        min={0}
                        max={5}
                        value={familyCount}
                        onChange={(e) => setFamilyCount(parseInt(e.target.value) || 0)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-bold focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Tên / Ghi chú người thân đi cùng</label>
                      <input
                        type="text"
                        placeholder="VD: Phu nhân Nguyễn Thị B"
                        value={familyNames}
                        onChange={(e) => setFamilyNames(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* General Note */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Ghi chú thêm (nếu có)</label>
                <input
                  type="text"
                  placeholder="VD: Đến muộn 15 phút do công tác..."
                  value={guestNote}
                  onChange={(e) => setGuestNote(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-blue-500"
                />
              </div>

              <button
                onClick={handleSaveRsvp}
                className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs shadow-lg shadow-blue-500/25 transition-transform active:scale-95 flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                <span>Xác Nhận Tham Gia</span>
              </button>
            </div>
          )}

        </div>

      </main>

      {/* Footer */}
      <footer className="bg-white/90 backdrop-blur border-t border-blue-100 py-4 text-center text-xs text-slate-500 relative z-10">
        Lữ đoàn 162 Hải quân © 2026
      </footer>
    </div>
  );
}
