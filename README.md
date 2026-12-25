# Quét tài liệu

Web app chụp giấy tờ, tự tìm mép giấy, cắt, nắn thẳng, làm trắng nền rồi lưu hoặc gửi thành PDF, JPG, PNG. Cài được ra màn hình chính điện thoại và dùng được khi không có mạng.

Mọi xử lý diễn ra trên máy người dùng, ảnh không được gửi lên máy chủ nào.

| Tệp | Vai trò |
|---|---|
| `index.html`, `app.js` | Giao diện, camera, lưu và gửi tệp |
| `core.js` | Xử lý ảnh: tìm mép giấy, nắn phối cảnh, làm trắng nền, nhận chiều chữ, tạo PDF |
| `kho.js` | Kho tài liệu trong máy (IndexedDB), sao lưu và khôi phục bằng tệp .zip |
| `worker.js` | Chạy `core.js` ở luồng riêng để app không bị đứng |
| `sw.js`, `manifest.webmanifest` | Cài app và dùng khi không có mạng |
| `heic-to.js` | Thư viện mở ảnh HEIC, giấy phép LGPL-3.0 (github.com/hoppergee/heic-to) |
| `inter-*.woff2` | Phông chữ Inter, giấy phép SIL OFL 1.1 |

Khi sửa tệp nào, đổi luôn chuỗi `quet-...` ở đầu `sw.js` để điện thoại tải bản mới.
