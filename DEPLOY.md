# Hướng dẫn đưa TrienChanger thành trang web độc lập (HTTPS 24/7)

> **Lưu ý quan trọng trước khi đưa lên mạng:**
> 1. **Bắt buộc phải có HTTPS** khi truy cập từ thiết bị khác (điện thoại, máy tính khác). Trình duyệt chỉ cho phép API `VideoDecoder` (WebCodecs H.264) và Clipboard hoạt động trong Secure Context (`https://...` hoặc `http://localhost`).
> 2. **Không dùng hosting tĩnh** (Vercel, Netlify, GitHub Pages) vì `TrienChanger` dùng backend Node.js giữ cookie upstream, ẩn API key Proxy và chuyển tiếp WebSocket hai chiều liên tục (`/ws/*`, `/rt/*`).
> 3. **Tuyệt đối không commit file `.env`** lên Git công khai (file `.gitignore` và `.dockerignore` đã chặn `.env` sẵn). Hãy dùng **Private repository** nếu đưa lên GitHub.

---

## Cách 1: Deploy lên Render (nhanh nhất, miễn phí / dễ dùng)

1. Push thư mục dự án lên một **GitHub Private Repository** (kiểm tra chắc chắn không có file `.env` trong commit).
2. Đăng nhập [Render](https://render.com) → chọn **New + → Blueprint** (hoặc **Web Service** chọn **Docker**), trỏ vào repo vừa tạo.
3. Render sẽ tự đọc file `render.yaml` (đặt máy chủ ở Singapore, tự sinh `SESSION_SECRET`, cấu hình healthcheck `/api/health`).
4. Trong bảng biến môi trường trên Render Dashboard, điền các giá trị từ file `.env` cục bộ của bạn:
   - `APP_USER`, `APP_PASSWORD`
   - `UPSTREAM_BASE`, `UPSTREAM_USER`, `UPSTREAM_PASS`, `DEFAULT_DEVICE_ID`
   - `UPSTREAM2_BASE`, `UPSTREAM2_USER`, `UPSTREAM2_PASS`, `DEFAULT_DEVICE2_ID`
   - `PANDA_API_BASE`, `PANDA_API_TOKEN`, `PANDA_MERCHANT_ID`
   - `VUBEL_API_BASE`, `VUBEL_API_KEY`
5. Bấm **Apply / Deploy** → Render cấp sẵn link `https://trienchanger-xxx.onrender.com` để đăng nhập trên mọi thiết bị.
   - *Lưu ý:* Gói `free` của Render sẽ tự ngủ nếu 15 phút không có người mở; nếu muốn phản hồi tức thì 24/7, chuyển `plan` lên `starter`.

---

## Cách 2: Deploy lên Railway (ổn định, hỗ trợ WebSocket mượt)

1. Tạo project mới trên [Railway](https://railway.com) → chọn **Deploy from GitHub repo** (hoặc cài CLI rồi chạy `railway init` + `railway up`).
2. Railway sẽ tự đọc `railway.json` và build bằng `Dockerfile`.
3. Vào tab **Variables** → dán toàn bộ biến môi trường từ `.env` (riêng `HOST` đặt `0.0.0.0`, `TRUST_PROXY` đặt `true`, và tạo `SESSION_SECRET` dài 64 ký tự hex).
4. Vào **Settings → Networking → Generate Domain** để lấy link `https://...up.railway.app`.

---

## Cách 3: Deploy lên Fly.io (region Singapore, ping thấp về Việt Nam)

1. Cài Fly CLI (`flyctl`) và đăng nhập (`fly auth login`).
2. Mở file `fly.toml`, sửa `app = "trienchanger-remote"` thành tên app duy nhất của bạn.
3. Chạy lệnh tạo app và nạp biến môi trường bí mật:
   ```bash
   fly launch --no-deploy
   fly secrets set \
     APP_USER="Admin" \
     APP_PASSWORD="your_admin_password" \
     SESSION_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" \
     UPSTREAM_BASE="..." UPSTREAM_USER="..." UPSTREAM_PASS="..." DEFAULT_DEVICE_ID="23" \
     UPSTREAM2_BASE="..." UPSTREAM2_USER="..." UPSTREAM2_PASS="..." DEFAULT_DEVICE2_ID="19" \
     PANDA_API_BASE="https://api.homeproxy.vn" PANDA_API_TOKEN="..." PANDA_MERCHANT_ID="..."
   fly deploy
   ```
4. Truy cập qua link `https://<ten-app>.fly.dev`.

---

## Cách 4: Tự chạy 24/7 trên VPS Ubuntu/Debian (Docker Compose + Caddy HTTPS tự động)

Phù hợp khi bạn có VPS riêng (chỉ tốn tiền VPS, không giới hạn băng thông stream):

1. Trỏ tên miền phụ (ví dụ `remote.tenmiencuaban.com`) về IP của VPS (DNS `A` record).
2. Trên VPS, cài Docker + Docker Compose (`docker.com`), copy toàn bộ code lên VPS (ví dụ `/opt/trienchanger`).
3. Tạo file `.env` từ `.env.example`, điền đầy đủ thông tin tài khoản & đặt:
   ```env
   HOST=0.0.0.0
   TRUST_PROXY=true
   DOMAIN=remote.tenmiencuaban.com
   ```
4. Khởi chạy 24/7 (tự cấp chứng chỉ SSL Let's Encrypt và tự bật lại khi VPS khởi động lại):
   ```bash
   docker compose up -d --build
   ```
5. Mở trình duyệt trên điện thoại hoặc bất kỳ máy nào tại `https://remote.tenmiencuaban.com`.

> Nếu chưa có tên miền và chỉ muốn test qua IP VPS bằng HTTPS tự ký, sửa dòng đầu trong `Caddyfile` thành `:443` kèm dòng `tls internal` bên trong block, rồi chạy lại `docker compose up -d --force-recreate caddy`.
