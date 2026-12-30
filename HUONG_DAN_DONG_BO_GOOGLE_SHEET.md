# Hướng dẫn bật đồng bộ RSVP khách mời trực tiếp lên Google Sheets

Tài liệu này hướng dẫn kích hoạt tính năng: **khi bất kỳ khách mời nào truy cập `https://sodovitri162ah.vercel.app/` xác nhận tham gia (không cần đăng nhập Google)**, dữ liệu sẽ **tự động ghi thẳng vào Google Sheets** và **hiển thị trực tiếp trên giao diện Quản trị viên (`?admin=1`)**.

---

## 1. Nguyên nhân trước đây chưa đồng bộ

- Trước đây, ứng dụng chỉ gọi Google Sheets API khi trình duyệt có phiên đăng nhập Google (`token`) của quản trị viên.
- Khách mời mở link thường không đăng nhập Google, nên xác nhận chỉ lưu tạm trên `localStorage` của máy khách và **không gửi về Google Sheets**.

## 2. Cơ chế mới đã được cập nhật

1. **Google Apps Script Web App** (`google-apps-script/Code.gs`) gắn trực tiếp vào Google Sheet của bạn:
   - Đọc toàn bộ bảng tính từ dòng `A1` (không bị lệch số dòng dù dòng 1–2 đang trống).
   - Có khóa chống ghi đè (`LockService`) khi nhiều đại biểu bấm xác nhận cùng lúc.
   - Tự kiểm tra đúng dòng theo **số dòng + tên đại biểu** (kể cả khi Ban tổ chức thêm/xóa dòng trên Sheet).
   - Ghi chuẩn 5 cột: `CÓ THAM GIA`, `KHÔNG THAM GIA`, `ĐẾN MUỘN (PHÚT)`, `Ghi chú`, `Cập nhật lần cuối` (múi giờ Việt Nam `HH:mm:ss dd/MM/yyyy`).
2. **API máy chủ** (`api/rsvp.ts` cho Vercel và `server.ts` cho môi trường dev):
   - Làm cầu nối trung gian giữa web và Apps Script (tránh lỗi CORS và ẩn URL script khỏi trình duyệt khách mời).
   - `GET /api/rsvp` đọc dữ liệu trực tiếp mới nhất từ Sheet (không bị cache CSV).
   - `POST /api/rsvp` ghi xác nhận của khách mời vào Sheet.
3. **Giao diện khách mời** (`src/App.tsx`):
   - Mặc định liên kết sẵn Google Sheet ID: `1u32nVYPtzmFcMxWQKuE3Z7iulqxAJ6LFXZHFMGAGynU`.
   - Khi bấm **Xác Nhận**, nút hiển thị *"Đang đồng bộ..."* và gửi thẳng về `/api/rsvp`.
   - Màn hình cảm ơn hiện rõ trạng thái **"Đã đồng bộ lên Google Sheets"**.
4. **Giao diện Quản trị viên** (`src/components/SheetConfigDrawer.tsx`, mở bằng biểu tượng ổ khóa góc dưới hoặc `?admin=1`):
   - Đăng nhập bằng mật khẩu quản trị **`pct162`** (xác thực phía máy chủ qua `/api/admin/login`, không bắt buộc đăng nhập Google; có thể đổi bằng biến `ADMIN_PASSCODE` trên Vercel).
   - Chia **3 tab rõ ràng**:
     - **Tổng hợp**: thanh tiến độ `%`, 5 ô KPI bấm lọc, bảng tổng hợp theo **Cấp mời** (`Quân chủng`, `Vùng`, `Lữ đoàn`), bảng tổng hợp theo **Khu vực** (`I. KHU VỰC 1` → `V. KHU VỰC 5`), danh sách **Mới xác nhận gần đây**, nút **Xuất Excel (`.xlsx`)** 4 sheet, tự làm mới mỗi **30 giây**.
     - **Danh sách**: tìm kiếm theo tên/chức vụ/khu vực/cấp mời/ghi chú, lọc kết hợp theo trạng thái + Khu vực + Cấp mời.
     - **Cài đặt**: đổi link Sheet, chọn Tab hoặc kết nối Google tùy chọn.

---

## 3. Các bước cài đặt (chỉ mất ~3 phút)

### Bước A — Triển khai Google Apps Script trên Google Sheet

1. Mở Google Sheet:
   https://docs.google.com/spreadsheets/d/1u32nVYPtzmFcMxWQKuE3Z7iulqxAJ6LFXZHFMGAGynU/edit
2. Trên thanh menu chọn **Tiện ích (Extensions)** → **Apps Script**.
3. Trong cửa sổ Apps Script, xóa toàn bộ nội dung mặc định trong `Code.gs`.
4. Mở file `google-apps-script/Code.gs` trong thư mục mã nguồn này, copy toàn bộ và dán vào `Code.gs`.
5. Bấm **Lưu** (`Ctrl + S`).
6. Bấm nút **Triển khai (Deploy)** ở góc trên bên phải → **Tùy chọn triển khai mới (New deployment)**.
7. Ở mục **Chọn loại** (biểu tượng bánh răng), chọn **Ứng dụng web (Web app)**.
8. Cấu hình như sau:
   - **Mô tả**: `RSVP Sync Brigade 162`
   - **Thực thi với tư cách (Execute as)**: **Tôi (Me)**
   - **Ai có quyền truy cập (Who has access)**: **Bất kỳ ai (Anyone)** *(bắt buộc chọn mục này để khách mời gửi được dữ liệu)*
9. Bấm **Triển khai (Deploy)** → **Ủy quyền truy cập (Authorize access)** → chọn tài khoản Google sở hữu Sheet → nếu hiện cảnh báo *"Ứng dụng chưa được xác minh"* thì bấm **Nâng cao (Advanced)** → **Đi tới ... (không an toàn)** → **Cho phép (Allow)**.
10. Copy đường dẫn **URL ứng dụng web (Web app URL)** có dạng:
    `https://script.google.com/macros/s/AKfycb.../exec`

> **Lưu ý về bảo mật tùy chọn:** Nếu muốn tăng bảo mật, bạn có thể điền cùng một chuỗi ký tự ngẫu nhiên vào `OPTIONAL_SHARED_SECRET` trong `Code.gs` và biến `GOOGLE_APPS_SCRIPT_SECRET` trên Vercel (nếu đổi `Code.gs` nhớ **Triển khai → Quản lý triển khai → Sửa → Phiên bản mới → Triển khai**).

---

### Bước B — Đẩy mã nguồn đã cập nhật lên GitHub

Các file mới / đã sửa trong thư mục `d:\UNGDUNG\ANTI2\SODOVITRI162AH` cần đưa lên repo `https://github.com/PhamThang2k/SODOVITRI162AH`:

- **File mới:**
  - `api/rsvp.ts`
  - `google-apps-script/Code.gs`
  - `HUONG_DAN_DONG_BO_GOOGLE_SHEET.md`
- **File đã sửa:**
  - `server.ts`
  - `src/lib/sheetsService.ts`
  - `src/App.tsx`
  - `src/components/SheetConfigDrawer.tsx`
  - `.env.example`

Bạn có thể tải các file này trực tiếp lên giao diện web GitHub (`Add file → Upload files` hoặc dán nội dung từng file) rồi **Commit changes** vào nhánh `main`.

---

### Bước C — Thêm biến môi trường trên Vercel & Redeploy

1. Đăng nhập Vercel → mở project `sodovitri162ah`.
2. Vào **Settings** → **Environment Variables**.
3. Thêm biến sau (chọn áp dụng cho **Production**, **Preview**, **Development**):
   - **Key**: `GOOGLE_APPS_SCRIPT_URL`
   - **Value**: *(dán URL `/exec` copy ở Bước A)*
   - *(Tùy chọn)* **Key**: `GOOGLE_SHEET_ID` | **Value**: `1u32nVYPtzmFcMxWQKuE3Z7iulqxAJ6LFXZHFMGAGynU`
   - *(Tùy chọn)* **Key**: `GOOGLE_APPS_SCRIPT_SECRET` | **Value**: *(chỉ điền nếu có đặt `OPTIONAL_SHARED_SECRET` trong `Code.gs`)*
4. Vào tab **Deployments** → bấm **⋯** ở bản deploy mới nhất → **Redeploy** (Vercel cũng sẽ tự build lại khi bạn push/upload lên GitHub).

---

## 4. Cách kiểm tra sau khi triển khai

1. Mở `https://sodovitri162ah.vercel.app/` bằng **tab ẩn danh** (không đăng nhập Google).
2. Tìm một đại biểu bất kỳ → chọn **Có tham gia** (hoặc **Không tham gia**) → bấm **Xác Nhận**.
3. Kiểm tra màn hình cảm ơn hiện badge xanh **"Đã đồng bộ lên Google Sheets"**.
4. Mở Google Sheet → thấy cột `CÓ THAM GIA` / `KHÔNG THAM GIA`, `ĐẾN MUỘN (PHÚT)`, `Ghi chú`, `Cập nhật lần cuối` đã cập nhật ngay lập tức.
5. Mở `https://sodovitri162ah.vercel.app/?admin=1` → nhập mật khẩu **`pct162`** → bấm **Đăng nhập Quản trị**:
   - Thấy banner xanh **"Đồng bộ tự động đang BẬT"**.
   - Xem ngay tiến độ `%` đã xác nhận, bấm các ô thống kê hoặc tìm tên đại biểu trong **Danh sách xác nhận trên App**.
   - Bấm **Tải lại dữ liệu** để kéo dữ liệu mới nhất từ Google Sheets hoặc **Mở trên Google Sheets** để xem trực tiếp trên bảng tính.

> **Mẹo kiểm tra nhanh API:** Mở `https://sodovitri162ah.vercel.app/api/rsvp?statusOnly=1` trên trình duyệt. Nếu trả về `{"configured":true,"defaultSpreadsheetId":"1u32nVYPtzmFcMxWQKuE3Z7iulqxAJ6LFXZHFMGAGynU"}` là đã kết nối xong biến môi trường!
