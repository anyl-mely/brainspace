# M2-A — Triển khai tài khoản (#13, #14, #15)

Phần triển khai được merge cùng M2 qua PR #52 tại `1cd243d`. Xem HTTP input, DTO và giới hạn ở [hợp đồng API hiện hành](../../design/API_SPECIFICATION.md#account-và-auth). Bằng chứng nghiệm thu local, trình duyệt và CI được theo dõi trong [hồ sơ M2-A](M2_A_ACCEPTANCE.md).

## Hợp đồng API

- POST `/auth/register` chỉ nhận email và trả HTTP 202. Người dùng phải xác minh OTP rồi hoàn tất đăng ký ở bước riêng (xem luồng v3).
- POST `/auth/login` và `/auth/refresh` dưới `/api/v1` trả user và access token HS256 ngắn hạn. Refresh token là giá trị opaque gửi qua cookie HttpOnly. Bản ghi Session lưu SHA-256 hash của refresh token. Refresh thay hash nguyên tử, giữ hạn tuyệt đối ban đầu và từ chối refresh token cũ. Mỗi request được bảo vệ đều đối chiếu access token với phiên DB và tài khoản đang hoạt động.
- POST `/auth/logout` thu hồi phiên đã xác minh hoặc phiên khớp cookie, xóa cookie và trả HTTP 204. Thao tác có tính idempotent.
- GET/PATCH `/users/me` áp dụng cho tài khoản của chính người dùng. PATCH cho phép `displayName`, `bio` và `preferences` (JSON object). Từ v4.4 server quản lý `avatarUrl`. Role, status và password không thuộc hợp đồng PATCH.
- POST `/users/me/change-password` kiểm mật khẩu hiện tại, tạo bcrypt hash mới và thu hồi nguyên tử mọi phiên. Trả HTTP 204.
- GET `/admin/users` hỗ trợ tìm theo tên hoặc email, lọc role/status, phân trang `page`/`limit` và sắp xếp theo allowlist với tiêu chí phụ ổn định. DTO tài khoản giới hạn trường trả về, loại `passwordHash` và `preferences`.
- PATCH `/admin/users/:id` chỉ cho ADMIN, với role STUDENT/INSTRUCTOR và status ACTIVE/LOCKED. Web không cấp role ADMIN. Server từ chối tự hạ quyền hoặc tự khóa và giữ ít nhất một admin đang hoạt động. Đổi role hoặc khóa tài khoản thu hồi phiên.
- GET `/admin/analytics` trả bộ đếm tổng hợp và tổng token/request. Nội dung riêng tư không có trong kết quả.

## Bảo mật và giới hạn

Access token chỉ giữ trong memory của trình duyệt. Mỗi tab chia sẻ một refresh request đang chạy. Lúc khởi động dùng cookie hợp lệ để khôi phục phiên. Request bị từ chối với 401 được thử lại một lần theo luồng refresh. Cookie có host-only, HttpOnly, SameSite=Lax, Secure ở production và path `/api/v1/auth`. Register/login/refresh/logout/change password yêu cầu Origin khớp chính xác. Frontend và API local phải cùng hostname (localhost). Khi triển khai Vercel/Render khác site, cấu hình hiện tại cần proxy same-site đã kiểm thử hoặc chiến lược CSRF cross-site được thiết kế và kiểm thử riêng. Deployment #12 được hoãn.

Rate limit dùng bucket IP trong memory theo process. Login cho phép 12 request/phút, refresh 60 và đổi mật khẩu 10. Các bucket OTP dùng chung được ghi ở phần dưới. Các tab chạy song song có thể tranh chấp khi xoay refresh token. Refresh thất bại giữ cookie hiện tại trên trình duyệt. [Technical Debt](../../quality/TECHNICAL_DEBT.md) ghi các hướng xử lý rate limit sau proxy và nhiều instance.

## Chạy và kiểm tra

Dùng `.env.local-db` và `.env.test-db` cô lập đã chuẩn bị từ M1. Giữ nguyên dữ liệu DB. Từ thư mục backend, nạp `.env.local-db` để chạy `npm run dev`. Frontend dùng `http://localhost:5173` và VITE_API_BASE_URL hiện có.

Từ backend, chạy `npm run format` rồi `npm run check`. Để chạy Account integration với DB thật, dùng Git Bash:

```bash
(
  set -e
  set -a
  source .env.test-db
  set +a
  BRAINSPACE_RUN_DB_TESTS=1 npm run test -- tests/account.integration.test.ts
)
```

Integration test chỉ nhận `brainspace_test` tại 127.0.0.1:5434 với role `brainspace_app`. Suite tạo user thử nghiệm ngẫu nhiên và chỉ xóa các user đó ở bước teardown. CI chạy suite sau khi DB tạm đã migrate và seed. Khi chạy kiểm tra offline mặc định, suite DB được skip. Kiểm tra kết quả thực tế trước khi đóng issue.

Frontend dùng `npm run format` và `npm run check`. Demo thủ công gồm đăng ký Student mới, refresh trình duyệt, sửa hồ sơ của mình, đổi mật khẩu, đăng nhập lại và đăng xuất. Đăng nhập bằng admin đã seed ở local để cấp Instructor hoặc khóa/mở khóa test user vừa đăng ký. Xác nhận guard và việc thu hồi phiên. Chỉ dùng tài khoản demo đã seed ở local. Giữ kín DEMO_PASSWORD và credentials.

## Đăng ký và khôi phục mật khẩu qua email OTP (v3)

- POST `/auth/register`, `/auth/resend-verification` chỉ nhận email đã chuẩn hóa và trả HTTP 202 chung. User mới chỉ được tạo ở bước hoàn tất. POST `/auth/verify-email` nhận email và code đúng sáu chữ số thập phân, trả `{ grant }` nếu xác minh thành công. POST `/auth/complete-registration` nhận token (grant), displayName và password, tạo STUDENT đã xác thực trong transaction và trả HTTP 201.
- POST `/auth/forgot-password` nhận email và trả HTTP 202 chung. POST `/auth/verify-reset-code` nhận email và code, trả grant riêng để đặt lại mật khẩu. POST `/auth/reset-password` nhận token (grant) và newPassword, trả HTTP 204. Việc tiêu thụ grant và thu hồi mọi phiên nằm trong một transaction. Chỉ tài khoản đang hoạt động và đã xác thực mới đủ điều kiện.
- Mã tạo bằng crypto.randomInt, có hiệu lực 5 phút, tối đa 5 lần thử sai lưu trong DB, cooldown 60 giây, tối đa 5 lượt cấp mỗi giờ theo email/mục đích và dùng chung các IP rate limit theo process. HMAC-SHA256 dùng key theo mục đích dẫn xuất từ JWT_SECRET, với đầu vào gồm mục đích, email đã chuẩn hóa và timestamp cấp mã. OTP thô không xuất hiện trong DB, log hoặc HTTP response. Gửi lại làm mất hiệu lực mã và grant trước. Khi xác minh thành công, mã được tiêu thụ và server cấp grant ngẫu nhiên 32 byte. Grant được hash tách theo mục đích, có hiệu lực 10 phút và chỉ dùng một lần. Bước xác minh không cấp session hay access token.
- Form Frontend ba bước giữ grant trong memory của component. Thời gian trên server quyết định expiry và cooldown. Tải lại trang bắt đầu lại luồng. Migration OTP vô hiệu hóa email link cũ và giữ các bản ghi user/session hiện có. Migration email verification trước đó thu hồi những phiên đang hoạt động lúc chạy. STUDENT legacy ở trạng thái ACTIVE nhưng chưa xác thực có thể lấy lại tài khoản sau khi xác minh email. Tài khoản có đặc quyền chưa xác thực cần admin hỗ trợ khôi phục. [Migration email verification](../../../backend/prisma/migrations/20261207_m2a_email_verification/migration.sql) · [Migration OTP](../../../backend/prisma/migrations/20261207_m2a_registration_otp/migration.sql)
- Gửi mail dùng Nodemailer SMTP. Gmail có thể được cấu hình làm nhà cung cấp SMTP. Ứng dụng không tích hợp Gmail API. Development mặc định dùng SMTP loopback và có hộp thư local từ [Mailpit Compose](../../../backend/compose.mail.yaml). Production yêu cầu SMTP xác thực ngoài loopback và sender đã cấu hình. Transport dùng TLS ngầm khi được cấu hình hoặc khi dùng cổng 465. Các kết nối ngoài loopback còn lại yêu cầu TLS. CI dùng mail sender được inject và DB cô lập. HTTP 202 chung cũng áp dụng khi yêu cầu không đủ điều kiện, đang trong cooldown, vượt quota hoặc gửi mail thất bại.
- Challenge đăng ký lưu trong `RegistrationRequest` theo email chuẩn hóa. User đã xác thực không thể dùng luồng này để thay tài khoản. STUDENT legacy ACTIVE chưa xác thực có thể hoàn tất đăng ký để lấy lại bản ghi cũ. Luồng khôi phục mật khẩu dùng `AccountEmailToken` theo user và mục đích. Hoàn tất đăng ký tạo/kích hoạt STUDENT ACTIVE đã xác thực mà chưa cấp phiên. Login và các route được bảo vệ yêu cầu trạng thái ACTIVE và đã xác thực.
- Các HTTP bucket dùng chung 6 request/phút cho register/resend/forgot, 20 cho các endpoint xác minh và 10 cho hoàn tất/đặt lại mật khẩu. Khi hết lượt OTP, server trả 400 `INVALID_OTP`. [Router](../../../backend/src/modules/account/account.routes.ts) · [Chính sách OTP](../../../backend/src/modules/account/otp.ts) · [Mailer](../../../backend/src/modules/account/account-mail.ts) · [OTP tests](../../../backend/tests/otp.test.ts) · [DB integration tests](../../../backend/tests/account.integration.test.ts) · [Technical Debt](../../quality/TECHNICAL_DEBT.md)

## Hồ sơ và lưu trữ avatar (v4.4)

[M2_PROFILE_STORAGE.md](M2_PROFILE_STORAGE.md) mô tả storage ảnh private và các endpoint avatar riêng. Chính sách OTP, session và phân quyền của mốc này được giữ nguyên.

## Quản trị tài khoản (v4.5)

[M2_ADMIN.md](M2_ADMIN.md) mô tả audit thay đổi tài khoản trong transaction, điều kiện tùy chọn để từ chối ghi cũ, metadata xác thực giới hạn và endpoint audit chỉ đọc. Quy tắc OTP/session tiếp tục áp dụng.

## Nghiệm thu cuối M2-A tại local (v4.6)

Dùng package scripts và DB cô lập theo [Implementation Guide](../../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates). Preflight của runner M2-A lịch sử yêu cầu branch `milestone/m2-core-crud`. OTP v3 và avatar private v4.4 thay thế hợp đồng đăng ký và ghi URL ban đầu. Ghi bằng chứng CI, trình duyệt và SMTP thật vào [hồ sơ nghiệm thu](M2_A_ACCEPTANCE.md).

## v4.6.2 — Tinh chỉnh kiểm tra mật khẩu

Chính sách bcrypt giữ nguyên 8–72 byte UTF-8, không trim/normalize/truncate mật khẩu. Mật khẩu 50 ký tự ASCII vẫn hợp lệ về độ dài. Unicode có thể chiếm nhiều byte. FE dùng password-policy.ts để phân biệt trống, ngắn, dài. Backend vẫn giữ schema và error contract hiện tại. Sai thông tin đăng nhập dùng INVALID_CREDENTIALS chung. Hint tạo mật khẩu mới khuyến nghị từ 15 ký tự, không bắt buộc. Không thay đổi OTP, Session, RBAC hay mật khẩu đã lưu.
