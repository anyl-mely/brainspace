# M2-A v4.4 — Hồ sơ người dùng, tải avatar và Storage Service

Phạm vi #14 gồm bổ sung endpoint avatar, tham chiếu avatar do server quản lý, giao diện Hồ sơ & Bảo mật ưu tiên tiếng Việt và đồng bộ Account Menu. Điều hướng v4.3.1, session/OTP/RBAC, triển khai đổi mật khẩu, Prisma schema và migrations được giữ nguyên ở mốc này.

## Chính sách lưu trữ

- [Backend manifest](../../../backend/package.json) đã merge pin phiên bản `sharp`. [Bộ chuẩn hóa ảnh](../../../backend/src/modules/account/avatar-image.ts) kiểm tra và mã hóa lại bytes trước khi [avatar service](../../../backend/src/modules/account/avatar.service.ts) cập nhật tham chiếu của user.
- `ObjectStorage` cung cấp `put` với key bất biến, `read` với giới hạn bytes và `remove` có tính idempotent. Service của tính năng quyết định phân quyền. `LocalObjectStorage` mặc định ghi dưới `backend/uploads/objects` trong development khi chạy từ backend. Root `.gitignore` hiện bỏ qua `uploads/`. Express không mount thư mục tĩnh cho ảnh. Nếu cấu hình `STORAGE_LOCAL_ROOT`, dùng thư mục tuyệt đối, riêng tư, đáng tin cậy và nằm ngoài đường dẫn public serving. Test dùng thư mục tạm cô lập. Production yêu cầu cấu hình storage root rõ ràng để khởi động account router. Storage private bền vững, backup, monitoring và đối soát object mồ côi là điều kiện phát hành ở M5. Tránh đĩa local tạm thời trong production, chia sẻ adapter với bên ghi filesystem không đáng tin hoặc lưu file thật vào Git.
- Đầu vào JPEG, PNG, WebP tối đa 2 MiB và 12 triệu pixel đã giải mã. MIME và chữ ký file phải khớp định dạng do decoder nhận dạng. Từ chối đầu vào lỗi, định dạng không hỗ trợ (gồm SVG/GIF), ảnh quá kích thước và ảnh nhiều trang/động do decoder phát hiện. Mã hóa lại thành một WebP vuông 384x384 tối đa 256 KiB và bỏ EXIF/GPS/tên file gốc. Luồng không nhận URL tùy ý hoặc gửi request lấy ảnh ngoài. Rate limit theo process và tối đa hai tác vụ xử lý ảnh đồng thời. Rà lại quota, bộ nhớ, giải nén, cập nhật native dependency và rate limit trước khi phát hành công khai.
- Dùng lại `users.avatar_url` / `avatarUrl` (nullable). Giá trị mới do server quản lý là tham chiếu tương đối `/api/v1/users/me/avatar/<uuid>`. Version ngẫu nhiên và object key theo mẫu `avatars/<verified-user-id>/<version>.webp`. GET yêu cầu bearer token của người gọi và version avatar hiện tại của chính tài khoản đó. API trả JSON chứa Base64 WebP có giới hạn và no-store để dùng với JSON Fetch client đã xác thực. UI không cache bền vững hoặc tải ảnh bên thứ ba. URL tuyệt đối cũ được giữ đến khi người dùng thay hoặc xóa và UI mới không fetch chúng. Mốc này không cần data migration.
- PATCH `/users/me` chỉ nhận displayName, bio và preferences. `avatarUrl` chỉ đọc với client và dùng endpoint riêng để tải lên hoặc xóa. PATCH chung từ chối tham chiếu avatar tùy ý, kể cả null. Dữ liệu hồ sơ, preferences, email, role và phiên hiện có được giữ nguyên khi thay đổi hợp đồng ghi này.
- Object mới được ghi trước transaction DB. Transaction xác minh lại phiên, so sánh tham chiếu cũ theo optimistic concurrency, chỉ cập nhật trường avatar và trả user DTO. Object cũ được dọn sau commit. Nếu transaction chắc chắn bị từ chối, dọn object mới. Nếu lỗi DB khiến kết quả commit chưa rõ, giữ object để đối soát và tránh xóa nhầm object đang dùng. Lỗi cleanup chỉ ghi cảnh báo, không ghi path, credentials hay bytes ảnh. Đối soát, retention và distributed storage được theo dõi ở M5. Mốc này chưa bảo đảm distributed transaction giữa filesystem và DB hoặc khóa liên instance.

## Avatar API (base `/api/v1`)

| Phương thức | Đường dẫn | Đầu vào | Kết quả |
|---|---|---|---|
| POST | `/users/me/avatar` | Bearer + Origin được phép, request body chứa raw JPEG/PNG/WebP | 200 user DTO |
| GET | `/users/me/avatar/:version` | Bearer, chỉ version hiện tại của mình | 200 `{ contentType: "image/webp", base64 }`, success envelope |
| DELETE | `/users/me/avatar` | Bearer + Origin được phép | 200 user DTO, avatarUrl null |

Lỗi dự kiến gồm 400 INVALID_AVATAR, 401 UNAUTHENTICATED, 403 FORBIDDEN, 404 NOT_FOUND, 409 CONFLICT, 413 PAYLOAD_TOO_LARGE, 415 UNSUPPORTED_MEDIA_TYPE, 429 RATE_LIMITED và 503 STORAGE_UNAVAILABLE. UI hiển thị lỗi API theo ngôn ngữ giao diện. Giới hạn JSON chung của app giữ nguyên. POST dùng raw parser có giới hạn riêng sau khi kiểm origin, auth và rate limit.

## Frontend

- `/profile` và workspace query hint giữ nguyên. Thông tin cá nhân và Bảo mật có nút chọn mục hỗ trợ trợ năng. Draft được giữ khi chuyển mục trong trang. Đổi route hoặc tải lại không bảo đảm giữ draft. Email chỉ đọc. Role và trạng thái xác thực chỉ hiển thị. PATCH chỉ gửi tên và bio, giữ preferences. Dùng lại PasswordForm. Preview là object URL tạm, được thu hồi khi thay ảnh hoặc unmount. Chỉ tải lên sau khi bấm lưu và cần xác nhận trước khi xóa.
- Profile và account header dùng chung TanStack Query keys theo owner. Tên và avatar được fetch lại sau mutation. Token/grant không được đưa vào URL hoặc storage. AuthProvider tiếp tục dọn cache như trước. Header đọc avatar private theo version qua account request và không render avatarUrl tùy ý. Nếu thiếu ảnh hoặc ảnh lỗi, dùng chữ cái đầu. Bảng Admin vẫn dùng chữ cái đầu, chưa có truy xuất avatar của tài khoản khác.

## Kiểm tra

Bằng chứng trong mã gồm [avatar-storage unit tests](../../../backend/tests/avatar-storage.test.ts), [Account DB integration](../../../backend/tests/account.integration.test.ts) và [ProfileExperience component tests](../../../frontend/src/features/account/ProfileExperience.test.tsx). Tương tác native của trình duyệt và storage production cần bằng chứng runtime riêng.

Chạy format và check cho Backend, sau đó chạy Account integration trên DB cô lập (BRAINSPACE_RUN_DB_TESTS=1, `.env.test-db` của backend, loopback 5434 / brainspace_test). Test tạo user/storage ngẫu nhiên tạm thời rồi dọn sau khi chạy. Lệnh Account integration hiện có trong CI bao gồm các assertion mới. Chạy format/check cho Frontend. Phần bổ sung này không yêu cầu reset, migrate hoặc seed DB development. Kiểm thủ công việc tải ảnh hợp lệ, hủy preview, từ chối SVG/file giả/quá cỡ, thay/xóa ảnh, tải lại, header theo role, phương án dự phòng cho URL cũ, hồ sơ và đổi mật khẩu, hồi quy session/OTP, responsive và bàn phím. Ghi kết quả thực tế PASS/FAIL/NOT RUN.
