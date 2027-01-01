# Lịch công tác tuần

## Triển khai
1. Neon (neon.tech): tạo project, sao chép chuỗi kết nối (Connection string).
2. GitHub: tạo repo, tải lên toàn bộ nội dung thư mục này (giữ nguyên thư mục `api`).
3. Vercel: Add New → Project → Import repo. Framework: Other.
4. Environment Variables:
   - `DATABASE_URL`: chuỗi kết nối Neon
   - `SESSION_SECRET`: chuỗi ngẫu nhiên dài (từ 32 ký tự)
   - `ADMIN_PASSWORD`: mật khẩu quản trị ban đầu
5. Deploy. Mở trang → Đăng nhập: `admin` / mật khẩu ADMIN_PASSWORD.

Bảng dữ liệu tự tạo ở lần chạy đầu.
