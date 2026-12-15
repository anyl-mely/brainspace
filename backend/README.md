# BrainSpace — Backend

Backend ở checkpoint M1–M2 (`1cd243d`) là một modular monolith dùng Express 5, TypeScript và Zod. REST API chạy dưới `/api/v1`. Hợp đồng request/response và mã lỗi nằm trong [API Specification](../docs/design/API_SPECIFICATION.md#hợp-đồng-hiện-hành-m1m2).

## Kiến trúc Backend

[server.ts](src/server.ts) đọc cấu hình, tạo Prisma Client và lắp session verifier, routers và DB probe vào [createApp](src/app.ts). App dùng request ID, CORS, JSON parser, Helmet và error handler chung. Routes nghiệp vụ xác thực và kiểm tra input. Services xử lý quyền trên tài nguyên, trạng thái và giao dịch.

| Phạm vi                                    | Trách nhiệm                                                                                          |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| [Auth](src/modules/auth)                   | Xác thực Bearer, kiểm role, xác minh session và cung cấp `GET /api/v1/auth/session`                  |
| [Account](src/modules/account)             | Đăng ký, OTP, login/refresh/logout, khôi phục hoặc đổi mật khẩu, hồ sơ, avatar và quản trị tài khoản |
| [Course](src/modules/course)               | Catalog, metadata, curriculum, kiểm duyệt, ghi danh, tiến độ và audit vòng đời                       |
| [Learning Path](src/modules/learning-path) | Lộ trình và nhiệm vụ cá nhân, chủ đề theo người sở hữu, thứ tự và tiến độ                            |
| [Library](src/modules/library)             | Tài liệu riêng tư, thẻ, grant tải xuống và phục hồi khi dọn tệp lỗi                                  |
| [Notes](src/modules/notes)                 | CRUD ghi chú Markdown cá nhân và liên kết tùy chọn với tài liệu cùng chủ sở hữu                      |
| [Shared AI Service](src/modules/ai)        | Dịch vụ nội bộ cho generation, structured output, embedding và quota theo phiên đã xác thực          |
| [Health](src/modules/health)               | Lớp vận hành. Health router phục vụ HTTP liveness và Express app cung cấp DB readiness               |

## Shared AI Service

Chỉ khởi tạo [createSharedAiService](src/modules/ai/index.ts) khi có module sử dụng AI. Truyền service qua dependency injection và lấy `AuthIdentity` từ phiên đã xác minh. Backend hiện chưa nối AI vào router. CRUD khởi động độc lập với cấu hình AI.

Quota Policy v1.0 tính 20 lượt generation theo `dispatchedAt` mỗi user mỗi ngày UTC. Reservation giữ một trong hai chỗ đồng thời dùng chung với embedding. [Migration bổ sung](prisma/migrations/20261215_ai_usage_dispatch/migration.sql) giữ NULL cho dữ liệu lịch sử. Chỉ chạy service trên DB đã áp dụng migration này.

Giữ `AI_GEMINI_FREE_TIER_CONFIRMED=0` và để trống `AI_API_KEY` khi chạy local, CI và automated tests. Mock HTTP dùng SDK thật với khóa giả. Xem [contract, giới hạn và quyền riêng tư](../docs/architecture/AI_SERVICE.md), [biến môi trường](.env.example) và [kiểm thử AI-03](../docs/development/TESTING_GUIDE.md#shared-ai-service).

## Auth, Account và email OTP

- Đăng ký và khôi phục mật khẩu dùng OTP email. Backend giữ challenge dưới dạng hash và đổi mã hợp lệ lấy grant dùng một lần. Grant được giới hạn theo mục đích. Chính sách hết hạn, cooldown và giới hạn thử mã nằm trong [M2 Auth](../docs/milestones/m2/M2_AUTH.md).
- Login tạo phiên, trả access JWT ngắn hạn và đặt refresh cookie HttpOnly. Refresh xoay token được lưu dưới dạng hash. Mỗi request Bearer xác minh JWT và kiểm session còn hiệu lực, tài khoản ACTIVE và email đã xác thực trong DB. Logout, thao tác mật khẩu và thay đổi quyền/trạng thái tài khoản có thể thu hồi phiên theo từng chính sách. [Session verifier](src/modules/auth/session-verifier.ts) · [Account service](src/modules/account/account.service.ts)
- Account cung cấp hồ sơ cá nhân và avatar. Admin có danh sách, lọc, đổi role/status và nhật ký thay đổi tài khoản. Các thay đổi quản trị có audit trong cùng transaction. [Account routes](src/modules/account/account.routes.ts) · [M2 Admin](../docs/milestones/m2/M2_ADMIN.md)

## Knowledge Library Core

STUDENT và INSTRUCTOR truy cập tài liệu của mình qua [API Library](../docs/design/API_SPECIFICATION.md#knowledge-library-core). Tải lên PDF tối đa 100 trang hoặc TXT UTF-8, mỗi tệp tối đa 10 MiB. Ghi thành công trả UPLOADED. Không chạy extraction, embedding, retrieval hay gửi tệp cho AI.

[ObjectStorage](src/storage/object-storage.ts) dùng chung cho avatar và tài liệu. Backend sinh khóa bất biến trong namespace `documents/<owner UUID>/<random UUID>`. Adapter local mặc định ghi dưới `backend/uploads/objects` khi chạy từ backend. Không mount static. Chỉ cấp quyền ghi cho dịch vụ. Nếu đặt `STORAGE_LOCAL_ROOT`, dùng đường dẫn tuyệt đối tới thư mục tin cậy ngoài mọi web root. Test luôn dùng thư mục tạm riêng.

[Cleanup](src/modules/library/document-cleanup.ts) dùng DELETING làm hàng đợi lưu trong PostgreSQL. Kiểm tra thống kê bản ghi kẹt, quyền và tình trạng volume khi gặp `document_cleanup_pending`. Sau khi sửa storage, tiến trình tự thử lại. Trước production cần storage bền vững dùng chung, giới hạn RAM/CPU và request tại hạ tầng, backup và diễn tập phục hồi đồng bộ DB với object. Khi gặp `document_reconciliation_pending`, đối chiếu object với metadata và giao dịch đang chạy sau thời gian chờ an toàn. Tránh xóa object khi chưa chắc việc commit. Chưa có tác vụ tự động quét orphan.

## Smart Notes Core

[API Notes](../docs/design/API_SPECIFICATION.md#smart-notes-core) phục vụ STUDENT và INSTRUCTOR. Router kiểm Bearer và byte UTF-8 trước khi giải mã JSON. Service giới hạn truy vấn theo chủ sở hữu, giữ nguyên Markdown tối đa 32 KiB và dùng [lockSource](src/modules/library/library-db.ts) trong transaction khi liên kết. Xóa tài liệu giữ nguyên ghi chú qua FK SET NULL. Xóa ghi chú giữ nguyên tài liệu. Schema hiện hành đủ cho #23. Xem [kiểm thử Notes](../docs/development/TESTING_GUIDE.md#smart-notes-core).

## Course Management

Catalog công khai chỉ liệt kê khóa học PUBLISHED. Instructor quản lý khóa học mình sở hữu, chỉnh sửa curriculum ở DRAFT và gửi kiểm duyệt. Admin duyệt hoặc từ chối với phiên bản đã xem. Archive/restore áp dụng quyền và quy tắc vòng đời riêng. Learner đủ điều kiện có thể ghi danh, học bài và hoàn thành hoặc hoàn tác tiến độ. Backend kiểm role, ownership, trạng thái và enrollment trước khi cho phép truy cập hoặc ghi. [Course routes](src/modules/course/course.routes.ts) · [M2 Courses](../docs/milestones/m2/M2_COURSES.md)

## PostgreSQL và Prisma

Compose local dùng PostgreSQL 17 + pgvector. Development dùng `brainspace_dev` trên cổng loopback 15433 và Test dùng `brainspace_test` trên cổng loopback 5434, với volume riêng. Runtime kết nối bằng app role. Prisma ưu tiên `MIGRATION_DATABASE_URL` khi chạy migration. Dùng quy trình setup và target tương ứng trước khi chạy `db:deploy` hoặc `db:grant-local`. [Compose](compose.yaml) · [Prisma config](prisma.config.ts) · [Schema](prisma/schema.prisma) · [Migrations](prisma/migrations) · [Hướng dẫn PostgreSQL](../IMPLEMENTATION_GUIDE.md#3-postgresql-prisma-và-backend)

## SMTP và Object Storage

- **SMTP:** Nodemailer gửi OTP cho đăng ký và khôi phục mật khẩu. Development có thể dùng Mailpit. Production cần SMTP relay ngoài loopback, sender và xác thực. HTTP 202 xác nhận tiếp nhận yêu cầu. Đối chiếu header `X-Request-Id` với trường `requestId` trong diagnostics để phân biệt bỏ qua, thử gửi, relay chấp nhận và thất bại. [Mailer](src/modules/account/account-mail.ts) · [Mailpit Compose](compose.mail.yaml) · [Kiểm thử và tra cứu log OTP](../docs/development/TESTING_GUIDE.md#kiểm-thử-và-tra-cứu-log-email-otp)
- **Object Storage:** Avatar dùng adapter filesystem private. Development mặc định lưu dưới `uploads/objects` khi chạy từ `backend/`. Test dùng thư mục tạm riêng. Production yêu cầu `STORAGE_LOCAL_ROOT` là đường dẫn tuyệt đối tới storage private lưu trữ bền vững. Avatar được phục vụ qua API yêu cầu Bearer và kiểm chủ sở hữu. [Storage adapter](src/storage/object-storage.ts) · [Profile Storage](../docs/milestones/m2/M2_PROFILE_STORAGE.md)

## Health và Readiness

Hai endpoint thuộc lớp vận hành và không yêu cầu Bearer.

| Endpoint đầy đủ      | Hành vi                                                                                                                                                                                                                     |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health` | HTTP liveness trong Health router. Trả 200 với `data.status: "ok"` và `data.service: "brainspace-api"`. Không truy vấn PostgreSQL                                                                                           |
| `GET /api/v1/ready`  | Endpoint trên Express app gọi DB probe được inject khi khởi động. Probe dùng `SELECT 1` qua Prisma. Trả 200 với `data.status: "ready"` khi thành công hoặc 503 `SERVICE_UNAVAILABLE` nếu probe không khả dụng hoặc thất bại |

[Health router](src/modules/health/health.routes.ts) · [Express app](src/app.ts) · [DB probe](src/server.ts)

## Development và Testing

Dùng Node.js và npm theo [version pin](../.node-version) và [package manifest](package.json). Chuẩn bị PostgreSQL, áp dụng migrations cho đúng DB local và nạp cấu hình Development theo [Implementation Guide](../IMPLEMENTATION_GUIDE.md#3-postgresql-prisma-và-backend). Chạy các lệnh trong `backend/`:

| Lệnh                                | Mục đích                                                      |
| ----------------------------------- | ------------------------------------------------------------- |
| `npm ci`                            | Cài dependencies theo lockfile                                |
| `npm run dev`                       | Khởi động API development. Hook `predev` tạo Prisma Client    |
| `npm run test`                      | Chạy Vitest. Sáu suite DB mặc định bị skip                    |
| `npm run test -- tests/otp.test.ts` | Chạy unit tests của OTP                                       |
| `npm run check`                     | Prisma validate, format check, lint, typecheck, test và build |

API local mặc định dùng `http://localhost:3000/api/v1`. Các suite Account, Course, Learning Path, Library và AI cần `NODE_ENV=test`, `BRAINSPACE_RUN_DB_TESTS=1` và role `brainspace_app` trên `127.0.0.1:5434/brainspace_test`. Dùng hướng dẫn DB test và bằng chứng CI riêng với nghiệm thu trình duyệt hoặc SMTP thật. [Thiết lập DB test](../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) · [Testing Guide](../docs/development/TESTING_GUIDE.md)
