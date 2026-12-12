# VNTIER

## Chạy thử trên máy
    ADMIN_PASSWORD=matkhaucuaban node server.js
Mở http://localhost:3000

## Đưa lên Render
1. Đẩy cả thư mục này lên GitHub.
2. Render -> New -> Web Service -> chọn repo.
3. Build Command: để trống. Start Command: `node server.js`
4. Environment -> thêm biến `ADMIN_PASSWORD` = mật khẩu admin của bạn.
5. Deploy.

## Lưu ý dữ liệu
Gói miễn phí của Render xóa file khi deploy lại, nên dữ liệu người chơi sẽ về bản mẫu.
Muốn giữ dữ liệu: thêm Persistent Disk (gói trả phí), gắn vào /data và đặt biến `DATA_FILE=/data/data.json`.

## Chỉnh điểm tier
Mở public/app.js, sửa object `PTS` ở đầu file. Màu sắc nằm trong public/style.css.
