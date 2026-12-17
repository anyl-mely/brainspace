# BrainSpace — Backend

Backend ở checkpoint M1–M2 (`1cd243d`) là một modular monolith dùng Express 5, TypeScript và Zod. REST API chạy dưới `/api/v1`. Hợp đồng request/response và mã lỗi nằm trong [API Specification](../docs/design/API_SPECIFICATION.md#hợp-đồng-hiện-hành-m1m2).

## Kiến trúc Backend

[server.ts](src/server.ts) đọc cấu hình, tạo Prisma Client và lắp session verifier, routers và DB probe vào [createApp](src/app.ts). App dùng request ID, CORS, JSON parser, Helmet và error handler chung. Routes nghiệp vụ xác thực và kiểm tra input. Services xử lý quyền trên tài nguyên, trạng thái và giao dịch.

| Phạm vi                                    | Trách nhiệm                                                                                                                                           |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Auth](src/modules/auth)                   | Xác thực Bearer, kiểm role, xác minh session và cung cấp `GET /api/v1/auth/session`                                                                   |
| [Account](src/modules/account)             | Đăng ký, OTP, login/refresh/logout, khôi phục hoặc đổi mật khẩu, hồ sơ, avatar và quản trị tài khoản                                                  |
| [Course](src/modules/course)               | Catalog, metadata, curriculum, kiểm duyệt, ghi danh, tiến độ và audit vòng đời                                                                        |
| [Learning Path](src/modules/learning-path) | Lộ trình cá nhân, thứ tự, chủ đề và tiến độ. [PATH-02](../docs/design/API_SPECIFICATION.md#ai-learning-path) sinh nháp, lưu nguyên tử                 |
| [Library](src/modules/library)             | Tài liệu riêng tư, thẻ, grant tải xuống và phục hồi khi dọn tệp lỗi                                                                                   |
| [Notes](src/modules/notes)                 | CRUD ghi chú Markdown cá nhân và liên kết tùy chọn với tài liệu cùng chủ sở hữu                                                                       |
| [Tutor](src/modules/tutor)                 | Hội thoại riêng, hỏi đáp, lịch sử và kiểm lại trích dẫn                                                                                               |
| [Quiz](src/modules/quiz)                   | Soạn 1–20 câu, [nháp AI](../docs/design/API_SPECIFICATION.md#quiz-core) và [chấm điểm](../docs/design/API_SPECIFICATION.md#quiz-attempts)             |
| [Flashcards](src/modules/flashcard)        | Bộ thẻ riêng, chủ đề dùng chung với lộ trình, bản nháp AI và [lịch ôn cố định](../docs/design/API_SPECIFICATION.md#ôn-tập-thẻ-ghi-nhớ) độc lập với AI |
| [Shared AI Service](src/modules/ai)        | Dịch vụ nội bộ cho generation, structured output, embedding và quota theo phiên đã xác thực                                                           |
| [Health](src/modules/health)               | Lớp vận hành. Health router phục vụ HTTP liveness và Express app cung cấp DB readiness                                                                |

[Lịch sử và luyện lại](../docs/design/API_SPECIFICATION.md#quiz-results) dùng cùng module Quiz. GET lịch sử chỉ trả tóm tắt theo chủ lượt. POST luyện lại tạo lượt riêng từ snapshot đã nộp và dùng lại quy trình chấm trên server. [Kiểm thử T17](../docs/development/TESTING_GUIDE.md#quiz-results).

[Learning Analytics](src/modules/analytics) tổng hợp dữ liệu riêng qua [GET /analytics/overview](../docs/design/API_SPECIFICATION.md#learning-analytics) và [GET /analytics/topics](../docs/design/API_SPECIFICATION.md#topic-analytics). Mỗi yêu cầu dùng một transaction đọc nhất quán. Dùng lại hạ tầng PostgreSQL và session hiện có. [Kiểm thử T20](../docs/development/TESTING_GUIDE.md#learning-analytics). [GET /analytics/recommendations](../docs/design/API_SPECIFICATION.md#review-recommendations) tính ưu tiên khi đọc bằng cùng lịch ôn và thống kê chủ đề toàn thời gian. [T21](../docs/development/TESTING_GUIDE.md#review-recommendations) kiểm quyền các liên kết và tính toàn vẹn của lịch sử.

## Shared AI Service

Chỉ khởi tạo [createSharedAiService](src/modules/ai/index.ts) khi có module sử dụng AI. Truyền service qua dependency injection và lấy `AuthIdentity` từ phiên đã xác minh. [Server](src/server.ts) cấp chung một instance theo từng cờ độc lập cho [Quiz](../docs/architecture/AI_SERVICE.md#quiz-core), [Tutor](../docs/architecture/AI_SERVICE.md#gia-sư-ai), [Flashcards](../docs/architecture/AI_SERVICE.md#tạo-thẻ-ghi-nhớ) và [indexer](src/modules/library/document-indexer.ts) nếu cấu hình cho phép. CRUD khởi động độc lập với cấu hình AI.

Quota Policy v1.0 tính 20 lượt generation theo `dispatchedAt` mỗi user mỗi ngày UTC. Reservation giữ một trong hai chỗ đồng thời dùng chung với embedding. [Migration bổ sung](prisma/migrations/20261215_ai_usage_dispatch/migration.sql) giữ NULL cho dữ liệu lịch sử. Chỉ chạy service trên DB đã áp dụng migration này.

Giữ `AI_DOCUMENT_INDEXING_ENABLED=0`, `AI_TUTOR_ENABLED=0`, `AI_FLASHCARD_GENERATION_ENABLED=0`, `AI_QUIZ_GENERATION_ENABLED=0`, `AI_LEARNING_PATH_GENERATION_ENABLED=0`, `AI_GEMINI_FREE_TIER_CONFIRMED=0` và để trống `AI_API_KEY` khi chạy local, CI và automated tests. Mock HTTP dùng SDK thật với khóa giả. Xem [contract, giới hạn và quyền riêng tư](../docs/architecture/AI_SERVICE.md), [biến môi trường](.env.example) và [kiểm thử AI-03](../docs/development/TESTING_GUIDE.md#shared-ai-service).

## Auth, Account và email OTP

- Đăng ký và khôi phục mật khẩu dùng OTP email. Backend giữ challenge dưới dạng hash và đổi mã hợp lệ lấy grant dùng một lần. Grant được giới hạn theo mục đích. Chính sách hết hạn, cooldown và giới hạn thử mã nằm trong [M2 Auth](../docs/milestones/m2/M2_AUTH.md).
- Login tạo phiên, trả access JWT ngắn hạn và đặt refresh cookie HttpOnly. Refresh xoay token được lưu dưới dạng hash. Mỗi request Bearer xác minh JWT và kiểm session còn hiệu lực, tài khoản ACTIVE và email đã xác thực trong DB. Logout, thao tác mật khẩu và thay đổi quyền/trạng thái tài khoản có thể thu hồi phiên theo từng chính sách. [Session verifier](src/modules/auth/session-verifier.ts) · [Account service](src/modules/account/account.service.ts)
- Account cung cấp hồ sơ cá nhân và avatar. Admin có danh sách, lọc, đổi role/status và nhật ký thay đổi tài khoản. Các thay đổi quản trị có audit trong cùng transaction. [Account routes](src/modules/account/account.routes.ts) · [M2 Admin](../docs/milestones/m2/M2_ADMIN.md)

## Knowledge Library Core

STUDENT và INSTRUCTOR truy cập tài liệu của mình qua [API Library](../docs/design/API_SPECIFICATION.md#knowledge-library-core). Tải lên PDF tối đa 100 trang hoặc TXT UTF-8, mỗi tệp tối đa 10 MiB. Ghi thành công trả UPLOADED. [Worker #24](src/modules/library/document-worker.ts) tự trích xuất và lưu tối đa 100.000 đơn vị UTF-16, 100 chunk. Sau khi trích xuất thành công tài liệu giữ PROCESSING, chờ xác nhận [lập chỉ mục AI](../docs/design/API_SPECIFICATION.md#lập-chỉ-mục-ai). Upload và retry không gửi tài liệu cho provider.

- Cần [migration xử lý tài liệu](prisma/migrations/20261215_document_processing/migration.sql) trước khi chạy phiên bản này trên DB đích được phép. Không khởi động server với kho object khác kho đã dùng để upload. Worker mặc định đọc cả hàng đợi UPLOADED có sẵn. Cần môi trường cho phép chạy Node con từ source hoặc dist.
- Khi nghiệm thu trên Development có dữ liệu riêng, có thể đặt `DEV_DOCUMENT_PROCESSING_FROM` trong `.env.local-db` theo giờ UTC ISO 8601 có hậu tố Z. Worker chỉ nhận việc và phục hồi lease cho tài liệu tạo từ mốc đó. Giữ nguyên mốc khi khởi động lại. Tài liệu cũ vẫn hiển thị và tải được, kể cả khi còn UPLOADED. Bỏ mốc sẽ mở lại toàn bộ hàng đợi. Chỉ dùng tùy chọn này với `NODE_ENV=development`.
- Mỗi process trích xuất một tài liệu tại một thời điểm. Lúc khởi động và trước mỗi lượt nhận việc, worker quét lease hết hạn. Khi rảnh hoặc lỗi hàng đợi, chờ 3 giây. Đọc object tối đa 10 giây. [PDF.js](src/modules/library/pdf-check.ts) chạy riêng, old space 128 MiB, semi-space 4 MiB, 8 giây kiểm tra upload và 15 giây trích xuất. Giới hạn heap V8 không giới hạn toàn bộ RAM của tiến trình. Không hỗ trợ OCR.
- Khi có `document_processing_unavailable`, kiểm tra DB, migration và quyền. SIGINT/SIGTERM ngừng nhận việc, chờ lượt hiện tại xong trước khi ngắt DB. Sau gián đoạn, lease trích xuất quá 60 giây chuyển FAILED. Chủ sở hữu có thể [thử lại](../docs/design/API_SPECIFICATION.md#document-processing-core), tối đa 3 lượt tính cả lượt đầu. [Kiểm thử và ranh giới mock](../docs/development/TESTING_GUIDE.md#document-processing-core).

[ObjectStorage](src/storage/object-storage.ts) dùng chung cho avatar và tài liệu. Backend sinh khóa bất biến trong namespace `documents/<owner UUID>/<random UUID>`. Adapter local mặc định ghi dưới `backend/uploads/objects` khi chạy từ backend. Không mount static. Chỉ cấp quyền ghi cho dịch vụ. Nếu đặt `STORAGE_LOCAL_ROOT`, dùng đường dẫn tuyệt đối tới thư mục tin cậy ngoài mọi web root. Test luôn dùng thư mục tạm riêng.

[Embedding và retrieval #25](../docs/architecture/AI_SERVICE.md#embedding-và-retrieval) dùng lại schema hiện hành. Giữ nguyên mốc Development cho cả indexing và recovery. AI tắt hoặc thiếu cấu hình trả 503 cho POST index. POST index yêu cầu xác nhận và `expectedUpdatedAt` của bản đã xem. Nếu #26 hết chỗ trước batch đầu, GET báo `indexingBusy=true`. Giữ lượt và chờ người dùng xác nhận mới. [Kiểm chứng nguồn](src/modules/library/index-source.ts) dùng lại thuật toán #24 trước khi gửi và chốt kết quả. Khi được phép, mỗi process nhận tối đa hai tài liệu, gia hạn lease 180 giây trước mỗi batch. SIGINT/SIGTERM dừng nhận việc, chờ batch đang chạy và bỏ kết quả chưa chốt. Sau sự cố, worker chuyển lease hết hạn sang FAILED. Cần retry và xác nhận mới. Không tự chạy lại từ log usage. [Lệnh kiểm tra và giới hạn nghiệm thu](../docs/development/TESTING_GUIDE.md#embedding-và-retrieval).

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

API local mặc định dùng `http://localhost:3000/api/v1`. Các suite Account, Course, Learning Path, Library, Document Processing, Embedding, Tutor, Flashcards, Quiz, Notes và AI cần `NODE_ENV=test`, `BRAINSPACE_RUN_DB_TESTS=1` và role `brainspace_app` trên `127.0.0.1:5434/brainspace_test`. Dùng hướng dẫn DB test và bằng chứng CI riêng với nghiệm thu trình duyệt hoặc SMTP thật. [Thiết lập DB test](../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) · [Testing Guide](../docs/development/TESTING_GUIDE.md)

## Instructor Application

[Router](src/modules/instructor-application/routes.ts) và [service](src/modules/instructor-application/service.ts) xử lý hồ sơ độc lập với Library. Chỉ cấp quyền qua phê duyệt, dùng chung giao dịch đổi quyền Account. [Migration bổ sung](prisma/migrations/20261217_instructor_applications/migration.sql) tạo hai bảng và ba enum. Trên Test đã có 10 migration, chỉ cấp quyền hai bảng mới bằng `npm run db:grant-local -- --instructor-applications-only` với cấu hình Test đã xác minh. Xem [quy trình Test](../docs/development/TESTING_GUIDE.md#instructor-application).

[Kho minh chứng](src/modules/instructor-application/evidence.ts) dùng ObjectStorage riêng tư của server. [Tác vụ dọn tệp](src/modules/instructor-application/cleanup.ts) chạy khi khởi động rồi sau mỗi lượt 60 giây, tối đa 20 nháp và 20 tệp mỗi lượt. Giám sát cảnh báo `evidence_cleanup_pending` và `evidence_cleanup_unavailable`. Dịch vụ ngủ có thể làm chậm xóa vật lý. Trước triển khai cần volume riêng tư bền vững dùng chung giữa các instance, ngoài web root và quy trình khôi phục, dọn tệp đã kiểm chứng. Chưa có máy quét mã độc.
