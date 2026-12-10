# Đặc tả REST API — BrainSpace 1.0

Đường dẫn cơ sở: `/api/v1`; dữ liệu trao đổi dùng JSON, ngoại trừ tải lên bằng multipart. Tài liệu này mô tả hợp đồng thiết kế API; chưa phải API đang chạy hoặc file OpenAPI. Cần xác nhận schema của request/response trước khi triển khai, sau đó mô tả hành vi thực tế bằng Swagger/OpenAPI.

## 1. Quy ước chung

Request cần xác thực sử dụng `Authorization: Bearer <access-token>`; làm mới phiên qua HttpOnly cookie, kết hợp kiểm tra CSRF/Origin khi phù hợp. Endpoint công khai được ghi rõ trong bảng. Mỗi tài nguyên phải được giới hạn theo người sở hữu đã xác thực, quyền của giảng viên hoặc quyền ghi danh tương ứng; phạm vi Admin chỉ phục vụ chức năng quản trị. Trả 404 khi người gọi không có quyền nhìn thấy tài nguyên riêng tư, 403 khi vai trò không được phép, 401 khi chưa xác thực hoặc phiên đã hết hạn/bị thu hồi. Dùng 201 khi tạo tài nguyên, 202 khi tiếp nhận xử lý bất đồng bộ, 200 khi đọc/cập nhật, 204 khi xóa và không trả body, 400 khi đầu vào không hợp lệ, 409 khi xung đột, 429 khi vượt giới hạn tần suất/quota, 502/503/504 khi provider/dịch vụ gặp lỗi và 500 khi có lỗi ngoài dự kiến. Không trả stack trace. Phản hồi 204 không có body.

```json
{
  "success": true,
  "data": { "id": "example-id", "title": "Learn ReactJS" }
}
```

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid input",
    "details": [{ "field": "title", "message": "Title is required" }],
    "requestId": "example-request-id"
  }
}
```

Danh sách sử dụng `?page=1&limit=20&search=react&sort=createdAt:desc` cùng các bộ lọc riêng của từng tài nguyên. Giới hạn tối đa là 100. Trả `data.items` và `data.pagination` gồm page, limit, total. Chỉ cho phép các khóa sắp xếp đã định nghĩa; không đưa trực tiếp chuỗi query thô vào SQL. Ngày giờ theo ISO 8601 UTC. ID là chuỗi mà client không cần diễn giải cấu trúc bên trong. Ký hiệu `GET/PATCH/DELETE .../:id` trong bảng là cách viết gọn của ba endpoint riêng; tạo mới bằng POST vào collection. PATCH chỉ nhận các trường trong danh sách cho phép.

## 2. Danh mục endpoint

| Phương thức | Đường dẫn (tính từ đường dẫn cơ sở) | Phạm vi quyền / chức năng |
|---|---|---|
| GET | /health | Công khai, chỉ cung cấp trạng thái dịch vụ |
| POST | /auth/register, /auth/resend-verification | Công khai, yêu cầu OTP email; phản hồi chung 202 |
| POST | /auth/verify-email, /auth/complete-registration | Xác thực OTP và hoàn tất đăng ký bằng grant một lần |
| POST | /auth/forgot-password, /auth/verify-reset-code, /auth/reset-password | Khôi phục mật khẩu bằng OTP và grant riêng |
| POST | /auth/login | Công khai, trả access token và refresh cookie |
| POST | /auth/refresh | Yêu cầu phiên refresh hợp lệ |
| POST | /auth/logout | Thu hồi phiên, xóa cookie |
| GET/PATCH | /users/me | Đã xác thực, hồ sơ của chính người dùng |
| POST/DELETE | /users/me/avatar | Đã xác thực, quản lý ảnh đại diện của chính mình |
| GET | /users/me/avatar/:version | Đã xác thực, ảnh hiện tại của chính mình |
| POST | /users/me/change-password | Đã xác thực, thu hồi các phiên |
| GET | /admin/users | Admin, tìm kiếm/lọc người dùng |
| PATCH | /admin/users/:id | Admin, chỉ cập nhật role/status trong danh sách cho phép |
| GET | /admin/audit-logs | Admin, lọc và phân trang lịch sử thay đổi tài khoản |
| GET | /admin/analytics | Admin, chỉ xem số lượng và mức sử dụng tổng hợp |
| GET/POST | /learning-paths | Người học, xem danh sách/tạo mới |
| GET/PATCH/DELETE | /learning-paths/:id | Người sở hữu |
| POST | /learning-paths/generate | Người học, trả bản nháp và chưa lưu dữ liệu |
| POST | /learning-paths/:id/items | Người sở hữu, tạo mục theo topic |
| PATCH/DELETE | /learning-path-items/:id | Người sở hữu, sửa/cập nhật trạng thái/xóa |
| GET | /courses | Công khai, danh sách khóa học đã xuất bản |
| GET | /courses/:id | Metadata đã xuất bản được công khai; metadata bản nháp dành cho người sở hữu/Admin |
| POST | /courses | Giảng viên, tạo bản nháp |
| PATCH/DELETE | /courses/:id | Giảng viên sở hữu khóa học, chỉ thao tác ở trạng thái được phép |
| GET | /instructor/courses | Giảng viên, danh sách khóa học do mình sở hữu |
| POST | /courses/:id/chapters | Giảng viên sở hữu khóa học |
| PATCH/DELETE | /chapters/:id | Giảng viên sở hữu khóa học |
| POST | /chapters/:id/lessons | Giảng viên sở hữu khóa học |
| PATCH/DELETE | /lessons/:id | Giảng viên sở hữu khóa học |
| POST | /courses/:id/submit | Giảng viên sở hữu khóa học, chuyển sang PENDING |
| POST | /courses/:id/reopen-draft | Giảng viên sở hữu khóa học, chuyển trạng thái theo quy tắc cho phép |
| POST | /courses/:id/archive | Giảng viên sở hữu khóa học, ngừng nhận ghi danh mới |
| GET | /admin/courses | Admin, hàng đợi kiểm duyệt |
| PATCH | /admin/courses/:id/status | Admin, duyệt/từ chối kèm lý do và `expectedUpdatedAt`; phiên bản cũ trả 409 |
| POST | /courses/:id/enroll | Người học, khóa học đã xuất bản, bảo đảm ghi danh duy nhất |
| GET | /enrollments/me | Người học, các khóa học mình đã ghi danh |
| GET | /lessons/:id | Người học đã ghi danh / giảng viên sở hữu khóa học / Admin trong phạm vi kiểm duyệt |
| PATCH | /lessons/:id/progress | Người học đã ghi danh, cập nhật cờ hoàn thành |
| GET | /courses/:id/students/progress | Giảng viên sở hữu khóa học |
| GET/POST | /documents | Người học, xem danh sách / tải lên bằng multipart |
| GET/PATCH/DELETE | /documents/:id | Người sở hữu, xem metadata/sửa/xóa |
| GET | /documents/:id/download | Người sở hữu, nhận URL có thời hạn ngắn sau khi kiểm tra quyền |
| POST | /documents/:id/retry | Người sở hữu, chỉ áp dụng khi xử lý thất bại |
| GET/POST | /tags | Người học, tag của chính mình |
| PATCH/DELETE | /tags/:id | Người sở hữu |
| GET/POST | /notes | Người học, ghi chú của chính mình |
| GET/PATCH/DELETE | /notes/:id | Người sở hữu |
| GET/POST | /conversations | Người học, hội thoại của chính mình; tạo mới yêu cầu tài liệu READY |
| GET/PATCH/DELETE | /conversations/:id | Người sở hữu |
| GET/POST | /conversations/:id/messages | Người sở hữu, xem lịch sử / hỏi gia sư AI |
| GET/POST | /quizzes | Người học, xem danh sách/tạo mới, bao gồm bản nháp đã xác nhận |
| POST | /quizzes/generate | Người học, tạo bản nháp bằng AI |
| GET/PATCH/DELETE | /quizzes/:id | Người sở hữu, xem/sửa nội dung chi tiết dành cho trình biên tập, không phải dữ liệu của màn hình làm bài |
| POST | /quizzes/:id/attempts | Người sở hữu, tạo snapshot bất biến |
| GET | /quiz-attempts/:id | Người sở hữu, DTO làm bài/kết quả tùy theo trạng thái |
| POST | /quiz-attempts/:id/submit | Người sở hữu, chấm điểm đúng một lần |
| GET | /quiz-attempts | Người sở hữu, xem lịch sử làm bài |
| GET/POST | /flashcard-decks | Người học, xem danh sách/tạo mới từ bản nháp đã xác nhận |
| POST | /flashcard-decks/generate | Người học, tạo bản nháp bằng AI |
| GET/PATCH/DELETE | /flashcard-decks/:id | Người sở hữu |
| POST | /flashcard-decks/:id/cards | Người sở hữu |
| PATCH/DELETE | /flashcards/:id | Người sở hữu |
| GET | /flashcards/due | Người học, thẻ đến hạn ôn tập |
| POST | /flashcards/:id/reviews | Người sở hữu, gửi khóa định danh lượt ôn tập và mức đánh giá |
| GET | /analytics/overview | Người học, dữ liệu của chính mình |
| GET | /analytics/topics | Người học, số mẫu và độ chính xác theo topic của chính mình |
| GET | /analytics/recommendations | Người học, hành động tiếp theo được đề xuất cho chính mình |

Người học (Learner) gồm Student hoặc Instructor. Route guard ở Frontend không thay thế việc kiểm tra quyền tại API. Admin chỉ sử dụng metadata/nội dung khóa học trong phạm vi kiểm duyệt, không có quyền truy cập thư viện cá nhân từ quyền kiểm duyệt này.

## 3. Ví dụ dữ liệu gửi và nhận

`POST /learning-paths/generate`:

```json
{"goal":"Learn ReactJS","level":"BEGINNER","targetDays":30,"minutesPerDay":120}
```

Trả tiêu đề bản nháp và danh sách mục theo thứ tự, gồm nhãn topic, tiêu đề, mô tả và số phút ước tính. Khi xác nhận, gửi các trường/mục đã được kiểm tra hợp lệ tới `POST /learning-paths`; server xác định topic ID chuẩn thuộc người sở hữu và lưu trong transaction. Không chấp nhận topic ID tùy ý thuộc người khác.

`POST /documents`: multipart gồm `file`, `title`
và `tagIds` tùy chọn (chuỗi JSON chứa mảng UUID).
Trả HTTP 201 sau khi lưu private object và metadata UPLOADED.
Quy trình xử lý tiếp theo chuyển PROCESSING rồi READY hoặc FAILED.
READY chỉ có sau khi lưu embeddings thành công.
M2 triển khai upload và quản lý metadata; AI processing ở M3.

`POST /documents/:id/retry`: HTTP 202 khi chấp nhận xử lý lại
document FAILED. Không tạo processing job trùng.

`POST /conversations/:id/messages`: `{ "question": "What is useEffect?" }` → văn bản trả lời và mảng citations chứa `chunkId`, `documentId` hợp lệ, page (có thể null) và đoạn trích ngắn. Backend đối chiếu citation ID với các chunk đã truy xuất và được phép sử dụng. Nếu thiếu nguồn, thông báo rõ chưa đủ ngữ cảnh. Khi gặp lỗi quota, không tạo câu trả lời giả.

`POST /quizzes/generate`: `{ "documentId": "doc-id", "count": 5, "difficulty": "BEGINNER" }` → câu hỏi dạng bản nháp với các lựa chọn, chỉ số đáp án đúng, lời giải và topic; người dùng có thể xem bản nháp của mình trong trình biên tập. Endpoint dành cho lượt làm bài **không** gửi chỉ số đáp án đúng hoặc lời giải trước khi nộp bài; tách DTO cho trình biên tập và màn hình làm bài.

`POST /quiz-attempts/:id/submit`:

```json
{"answers":[{"questionKey":"q1","selectedIndex":1},{"questionKey":"q2","selectedIndex":0}]}
```

Server kiểm tra khóa câu hỏi theo snapshot, tính câu bỏ trống là sai và chấm điểm nguyên tử đúng một lần; gửi lại request sẽ trả kết quả đã lưu mà không thay đổi điểm. Phản hồi sau khi nộp gồm đáp án đúng, lời giải và phần tổng hợp. Không nhận điểm do client gửi lên.

`POST /flashcards/:id/reviews`: `{ "rating":"GOOD", "requestKey":"unique-client-generated-id" }` → review ID và nextDueAt. Từ chối mức đánh giá không hợp lệ; cùng một khóa sẽ trả kết quả trước đó; timestamp do server xác định.

`GET /analytics/topics?days=7`: mỗi mục gồm topicId, label, correctCount, answeredCount, accuracy (có thể null), classification; dưới 5 câu trả lời được coi là chưa đủ dữ liệu. `GET /analytics/recommendations` trả các hành động ôn thẻ đến hạn và củng cố topic yếu, liên kết tới tài nguyên hiện có; không tạo ID không tồn tại.

## 4. Điều kiện chốt hợp đồng API

Trước khi viết code, thống nhất chính xác các trường DTO, enum, phương án auth/cookie, phân trang và lỗi, giới hạn upload, phiên bản schema, idempotency và trường hợp cho phép null. Mỗi PR thay đổi API phải cập nhật tài liệu này hoặc OpenAPI được sinh ra, đồng thời cập nhật type của Frontend và kiểm thử. Trước khi merge, kiểm thử trường hợp chưa có quyền, sai người sở hữu, payload không hợp lệ và luồng thành công.

## 5. Hợp đồng triển khai M1 — Issue #4

### Quy ước HTTP

- API version: /api/v1.
- Content-Type: application/json, ngoại trừ multipart upload.
- Success: { success: true, data: ... }.
- Error: { success: false, error: { code, message, details?, requestId } }.
- X-Request-Id do server sinh, trả trong response header.
- HTTP 204 không có response body.
- Validation sử dụng Zod tại server.
- PATCH chỉ nhận allowlist fields, từ chối trường ngoài contract.
- ID: UUID; timestamp: ISO 8601 UTC.
- Pagination mặc định page=1, limit=20, tối đa 100.
- List data: { items, pagination: { page, limit, total } }.
- Sort dùng allowlist; mặc định createdAt:desc, tie-break id.
- Không trả stack trace, password hash, session hash,
  storage secret hoặc API key.

### Foundation health contract

GET /api/v1/health — public, HTTP 200:

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "service": "brainspace-api"
  }
}
```

Health chỉ xác nhận HTTP service hoạt động.
Database readiness được kiểm tra riêng tại deployment smoke.

### Authentication contract

| Endpoint | Request | Success |
|---|---|---|
| POST /auth/register, /auth/resend-verification | email | 202, accepted true (generic) |
| POST /auth/verify-email | email, code (6 chữ số) | 200, grant |
| POST /auth/complete-registration | token (grant), displayName, password | 201, verified STUDENT user |
| POST /auth/forgot-password | email | 202, accepted true (generic) |
| POST /auth/verify-reset-code | email, code (6 chữ số) | 200, reset-only grant |
| POST /auth/reset-password | token (grant), newPassword | 204, revoke sessions |
| POST /auth/login | email, password | 200, user + accessToken, refresh cookie |
| POST /auth/refresh | Refresh cookie | 200, user + accessToken, rotate cookie |
| POST /auth/logout | Phiên hiện tại | 204, revoke session + clear cookie |
| GET /users/me | Bearer token | 200, user |
| PATCH /users/me | displayName, bio, preferences | 200, user |
| POST /users/me/avatar | Bearer, Origin, raw JPEG/PNG/WebP <= 2 MiB | 200, user |
| GET /users/me/avatar/:version | Bearer, own current avatar version | 200, contentType + base64 |
| DELETE /users/me/avatar | Bearer, Origin | 200, user (avatarUrl null) |
| POST /users/me/change-password | currentPassword, newPassword | 204, revoke sessions |

User DTO: id, email, displayName, avatarUrl, bio, preferences, role, status, createdAt, updatedAt, emailVerifiedAt (nullable).

- Registration gán STUDENT và ACTIVE ở server.
- Access token JWT hết hạn sau 15 phút.
- Refresh token ngẫu nhiên, lưu hash server-side.
- Session TTL mặc định 7 ngày.
- Protected API kiểm tra JWT, session và user status.
- Refresh cookie HttpOnly; Secure khi production.
- CORS allowlist origin chính xác, không wildcard credentials.
- Login/refresh/logout có kiểm tra Origin phù hợp.
- Kiểm chứng cookie flow trên public deployment;
  ưu tiên same-site hoặc proxy cùng origin nếu cần.
- Không lưu refresh token trong localStorage.

### Core CRUD DTO và ownership

| Resource | Create/update fields chính | Authorization |
|---|---|---|
| Admin user | role, status | ADMIN |
| Learning path | title, goal, level, targetDays, minutesPerDay | Owner learner |
| Path item | title, description, topicId hoặc topicLabel khi tạo, estimatedMinutes, status | Owner learner |
| Course | title, description, level, category | Owner instructor |
| Chapter | title | Owner instructor |
| Lesson | title, markdown, videoUrl, attachmentKey được phép | Owner instructor |
| Course moderation | status, reason, expectedUpdatedAt (ISO UTC timestamp from reviewed Course); stale revision: HTTP 409 | ADMIN |
| Lesson progress | completed: boolean | Enrolled learner |
| Document | title, tagIds; file khi upload | Owner learner |
| Tag | name | Owner learner |
| Note | title, markdown, documentId nullable | Owner learner |

Các DTO response chứa id, trường nghiệp vụ được phép
và timestamps. List/detail bổ sung progress, trạng thái
và tài nguyên con tương ứng. Không trả private object key
ra client; download qua URL ngắn hạn có kiểm tra quyền.

### Bổ sung endpoint

| Method | Endpoint | Scope |
|---|---|---|
| GET | /topics | Topic của learner hiện tại |
| POST | /topics | Tạo hoặc trả topic chuẩn của learner |
| PATCH | /learning-paths/:id/items/reorder | Owner |
| PATCH | /courses/:id/chapters/reorder | Owner instructor |
| PATCH | /chapters/:id/lessons/reorder | Owner instructor |

Reorder request: { orderedIds: [...] }.
Server kiểm tra danh sách đầy đủ, không trùng,
chỉ chứa các bản ghi thuộc parent rồi cập nhật transaction.
Response 200 chứa danh sách đã sắp xếp.

### Validation và business rules

- Email hợp lệ, unique, trim/lowercase.
- Nếu dùng bcrypt: password tối thiểu 8 ký tự,
  tối đa 72 byte UTF-8, không truncate.
- displayName: 1–100 ký tự.
- Path title: 1–150 ký tự.
- targetDays: 1–365; minutesPerDay: 15–480.
- Item status: NOT_STARTED, IN_PROGRESS, COMPLETED.
- Course status theo Functional Specification BR-03/04.
- PENDING không cho sửa.
- Không hard-delete course có enrollment.
- Upload PDF text/TXT UTF-8, tối đa 10 MiB, 100 trang PDF.
- Kiểm tra MIME, signature, encoding và file rỗng.
- Markdown không thực thi HTML tùy ý.
- Quiz: 1–20 câu, 4 đáp án khác nhau, correctIndex 0–3.
- AI flashcard generation: 1–50 thẻ/deck.
- Progress = completed / total * 100; total=0 trả 0.
- Topic accuracy: correct / answered * 100;
  answered=0 trả null.
- Draft AI chỉ lưu sau khi người dùng xác nhận bằng
  endpoint POST collection tương ứng, trong transaction.

### Search và filters

- Admin users: search, role, status.
- Learning paths: search title, level, status.
- Course catalog: search title, category, level;
  public chỉ thấy PUBLISHED.
- Instructor courses: search, status.
- Documents: search title, tagId, type, status.
- Notes: search title, documentId.
- Analytics: days=7 hoặc days=30.

### Error codes

| HTTP | Code |
|---|---|
| 400 | VALIDATION_ERROR |
| 401 | UNAUTHENTICATED / INVALID_CREDENTIALS |
| 403 | FORBIDDEN |
| 404 | NOT_FOUND |
| 409 | CONFLICT / INVALID_STATE |
| 413 | FILE_TOO_LARGE |
| 415 | UNSUPPORTED_MEDIA_TYPE |
| 429 | RATE_LIMITED / AI_QUOTA_EXCEEDED |
| 500 | INTERNAL_ERROR |
| 502 | AI_INVALID_RESPONSE / UPSTREAM_ERROR |
| 503 | SERVICE_UNAVAILABLE |
| 504 | UPSTREAM_TIMEOUT |

Tài nguyên riêng tư không thuộc người gọi trả 404.
Sai role tại endpoint trả 403.
Không tin role hoặc ownerId do client gửi.

### AI contract

- AI calls chỉ ở backend.
- Document phải READY và thuộc người gọi.
- Citation: chunkId, documentId, page nullable, quote.
- Validate citation theo các chunk thực sự retrieved.
- Không đủ bằng chứng: trả answer thông báo thiếu ngữ cảnh,
  citations rỗng.
- Quota baseline: 20 generation/chat requests/user/ngày UTC.
- Quota provider và chính sách production hoàn thiện ở #26.
- Timeout provider: 30 giây theo spike.
- Không trả câu trả lời giả khi provider lỗi.

### Trạng thái

Hợp đồng v1 được dùng làm baseline triển khai M1/M2.
DTO chi tiết bổ sung cho các chức năng M3/M4 tại Issue
tương ứng, không làm thay đổi phạm vi hoặc phá vỡ contract
đã tích hợp nếu chưa có review.

Review của cả nhóm và nghiệm thu chính thức: pending.


### Foundation readiness and session probe (#9/#10)

- GET /ready: public, 200 with data.status=ready when DB responds; 503 otherwise. No secrets.
- GET /auth/session: Bearer access token, 200 with data.id and data.role from active server-side session; 401 when invalid. No token issuance in M1.
- HS256 access JWT: issuer brainspace-api, audience brainspace-web, sub=user UUID, sid=session UUID, exp required. Role is loaded from active user/session, not trusted from claims.

### Cập nhật Profile v4.4

`avatarUrl` do server quản lý; không chấp nhận trường này trong PATCH hồ sơ. Endpoint avatar riêng yêu cầu Bearer token và kiểm tra quyền sở hữu. Chi tiết: [M2_PROFILE_STORAGE.md](../development/M2_PROFILE_STORAGE.md).

### Quản trị tài khoản v4.5

- Admin user DTO thêm `emailVerifiedAt` (nullable). PATCH `/admin/users/:id` nhận `role`/`status` và optional `expectedUpdatedAt` ISO UTC; 409 nếu dữ liệu thay đổi. Không cấp ADMIN qua API, không ghi audit khi no-op hoặc bị từ chối.
- GET `/admin/audit-logs`: ADMIN; filter action, actorId, targetId, from (inclusive), to (exclusive), page, limit. Đọc audit không cấp quyền đọc dữ liệu học tập riêng tư. Chi tiết: [M2_ADMIN.md](../development/M2_ADMIN.md).

### M2-A v4.6 — Đối chiếu hợp đồng hiện hành

Luồng đăng ký/khôi phục dùng OTP 6 chữ số, thời hạn 5 phút, tối đa 5 lần sai, cooldown 60 giây, tối đa 5 lần cấp mã/giờ/email/mục đích. Grant 32 byte, 10 phút, một lần, tách mục đích. Request email trùng đã xác thực vẫn nhận 202 chung; không tạo thêm tài khoản. `avatarUrl` chỉ đọc qua DTO và do server quản lý. PATCH hồ sơ không nhận avatarUrl; dùng endpoint avatar riêng. Xem [M2_AUTH.md](../development/M2_AUTH.md) và [M2_A_ACCEPTANCE.md](../development/M2_A_ACCEPTANCE.md). Hai thay đổi AC #13/#14 cần ghi nhận khi nghiệm thu Issue.

## M2-B v1.0 unified — contract implementation

See [M2-B course API contract](../development/M2_COURSES.md#api-base-apiv1) for exact DTOs, input, lifecycle, scope and pagination. New GET `/courses/:id/content`, GET `/courses/:id/enrollment` and GET `/admin/course-audit-logs`. Video HTTPS is the selected resource alternative; no attachments or arbitrary storage keys accepted. Course moderation audit is distinct from account audit.

### M2-B v1.0.2 — Course lifecycle, analytics and audit

| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| POST | `/courses/:id/restore` | Instructor sở hữu, nếu chính Instructor đã Archive | Khôi phục ARCHIVED về DRAFT |
| POST | `/admin/courses/:id/archive` | Admin | Archive khóa học PENDING/PUBLISHED, bắt buộc reason |
| POST | `/admin/courses/:id/restore` | Admin | Khôi phục ARCHIVED về DRAFT, bắt buộc reason |
| GET | `/admin/course-analytics` | Admin | Tổng số khóa học theo từng trạng thái |
| GET | `/admin/course-audit-logs` | Admin | Nhật ký moderation và archive/restore, có actorRole và actorDisplayName |

Account Audit và Course Lifecycle Audit tiếp tục lưu ở hai bảng riêng, nhưng được trình bày trong cùng trang Nhật ký quản trị bằng hai tab. Archive/Restore là soft state transition; không xóa Enrollment hoặc LessonProgress. Restore không tự xuất bản.
