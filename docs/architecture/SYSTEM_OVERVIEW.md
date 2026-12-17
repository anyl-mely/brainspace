# Kiến trúc hệ thống BrainSpace

Baseline kiểm chứng là `1cd243d`, merge M2 qua PR #52 với implementation `6811e8d`. Merge M1 là `84203db`. Tài liệu dùng mã nguồn và cấu hình được commit để xác định hành vi, schema và migration để xác định storage contract, và test assertions để xác định phạm vi test. Kết quả chạy và trạng thái môi trường thuộc bằng chứng riêng. [Audit tài liệu](../quality/DOCUMENTATION_AUDIT.md) ghi các điểm chưa xác minh.

## Cấu trúc repository

| Vị trí | Vai trò |
|---|---|
| [frontend](../../frontend) | React + TypeScript, Vite, Tailwind, React Router, TanStack Query · render giao diện tiếng Việt, gọi REST API |
| [backend](../../backend) | Express + TypeScript, Zod, Prisma · xác thực, policy nghiệp vụ và tích hợp SMTP/storage |
| [backend/prisma](../../backend/prisma) | Schema, lịch sử SQL, seed demo có guard và script khởi tạo role DB |
| [backend/scripts](../../backend/scripts), [scripts](../../scripts) | Kiểm chứng DB/grants, chuẩn bị migration và runner hồi quy M2-A/M2-B |
| [docs](../README.md), [Functional Specification](../../FUNCTIONAL_SPECIFICATION.md) | Đặc tả, thiết kế, bằng chứng/ma trận kiểm thử và knowledge base |
| [CI](../../.github/workflows/ci.yml), [Compose DB](../../backend/compose.yaml), [Compose Mailpit](../../backend/compose.mail.yaml) | GitHub Actions, DB dev/test cục bộ tách riêng và SMTP sandbox |
| [spikes/rag-provider](../../spikes/rag-provider) | Node/TypeScript package độc lập với fixtures, scripts và tests |

```mermaid
flowchart LR
    Web["React SPA"] -->|"REST /api/v1"| Api["Express API"]
    Api --> Auth["Auth / session và RBAC"]
    Api --> Account["Account, Profile và Admin"]
    Api --> Course["Course, Curriculum và Enrollment"]
    Api -->|"GET /api/v1/health"| Liveness["HTTP liveness"]
    Api -->|"GET /api/v1/ready"| Readiness["DB readiness"]
    Auth --> Db[("PostgreSQL / Prisma")]
    Readiness -->|"SELECT 1"| Db
    Account --> Db
    Course --> Db
    Account -->|"Nodemailer"| Smtp["SMTP relay / Mailpit local"]
    Account -->|"Avatar bytes"| Files["Private LocalObjectStorage"]
    Spike["RAG provider spike"] -->|"Thử nghiệm riêng"| Gemini["Gemini"]
```

## Frontend

- [main.tsx](../../frontend/src/main.tsx) khởi tạo React. [App](../../frontend/src/app/App.tsx) ghép providers/router. [AppRouter](../../frontend/src/app/router/AppRouter.tsx) chạy một Data Router. [app-routes](../../frontend/src/app/router/app-routes.tsx) dùng lại trong test với memory router. PublicLayout bao catalog và authentication. WorkspaceLayouts dùng chung shell cho Learner, Instructor, Admin và Profile. GuestOnlyRoute chuyển user đã có phiên. ProtectedRoute dùng role policy và trạng thái kiểm phiên. Profile dùng được cho ba role. Instructor có context learning/teaching qua query hint, không cấp quyền bổ sung.
- `features/auth` giữ AuthProvider/AccountContext, API đăng nhập/refresh/logout và role policy. `features/account` giữ form, Email OTP, Profile và Admin. `features/course` tổ chức catalog/detail, editor, learner pages và review/audit. `components/ui` giữ primitives, menu và dialog. `components/layout` giữ navigation/chrome. [Route map và placeholder](../development/MODULE_STATUS.md) là danh mục màn hình đã đối chiếu.
- [API client](../../frontend/src/lib/api/api-client.ts) dùng Fetch, parse envelope và xác thực DTO bằng schema. AccountContext gắn Bearer. Access token chỉ ở memory. [AuthProvider](../../frontend/src/features/auth/AuthProvider.tsx) refresh một lần tại bootstrap, chia sẻ refresh đang chạy trong một tab và thử lại một lần cho protected request bị 401. Khi session mất, auth state và query cache được dọn ở tầng provider.
- [Query client](../../frontend/src/app/providers/query-client.ts) dùng stale time 30 giây và GC 5 phút. Retry tối đa một lần cho network/5xx, không tự retry mutation. Private query key dùng identity. Course còn phân theo role/path. Form Account/Course giữ state cục bộ và validate bằng policy/Zod trước khi gọi API. [Course draft](../../frontend/src/features/course/course-draft.ts) tách dirty state theo form. [navigation hook](../../frontend/src/features/course/course-navigation.ts) dùng blocker và `beforeunload`. Xem [Hardening v2](../milestones/m2/M2_UNIFIED_TECHNICAL_HARDENING.md) và [Design System](../development/DESIGN_SYSTEM.md).

## Backend và luồng dữ liệu

[Shared AI Service](AI_SERVICE.md) là thư viện nội bộ của Backend. [Factory](../../backend/src/modules/ai/index.ts) ghép Gemini adapter, policy và AiUsageLog. Dịch vụ giữ chỗ đồng thời, kiểm lại phiên và quota dưới khóa theo user ngay trước khi gửi. Generation tính lượt theo `dispatchedAt` UTC. Chỉ trả kết quả đã kiểm tra sau khi ghi SUCCESS. Chưa có consumer hoặc endpoint AI trong [server.ts](../../backend/src/server.ts).

- [server.ts](../../backend/src/server.ts) đọc config, nối Prisma qua adapter PostgreSQL, inject DB probe, session verifier và routers vào [createApp](../../backend/src/app.ts). App đặt request ID, request log (ngoài test), Helmet, CORS, strict JSON parser và error handler. Health router phục vụ HTTP liveness, còn readiness được khai báo trực tiếp ở app và kiểm DB bằng `SELECT 1`. Cả hai phục vụ vận hành. Test có thể inject DB check, session, mail sender và storage. [Health router](../../backend/src/modules/health/health.routes.ts)
- Account routes parse allowlist bằng Zod và gọi [account service](../../backend/src/modules/account/account.service.ts), [registration service](../../backend/src/modules/account/registration.service.ts), [recovery service](../../backend/src/modules/account/email-token.service.ts) hoặc [avatar service](../../backend/src/modules/account/avatar.service.ts). OTP challenge ghi DB trước khi gửi SMTP. Xác minh đổi challenge lấy grant. Completion tạo/kích hoạt user. Login mở Session, trả JWT + cookie. Refresh xoay token. Mỗi request riêng đối chiếu Session và User active/verified rồi kiểm role. Service kiểm lại quyền trong các transaction nhạy cảm.
- Course routes tách [metadata/ownership](../../backend/src/modules/course/course.service.ts), [curriculum/moderation](../../backend/src/modules/course/course-content.service.ts) và [enrollment/progress](../../backend/src/modules/course/course-enrollment.service.ts). Browser gửi DTO → route xác thực/validate → service đối chiếu role, ownership, enrollment và trạng thái → Prisma transaction → HTTP envelope → client validate/invalidate cache. Course writes serialize theo khóa course, retry conflict có giới hạn. Read snapshots đa truy vấn dùng RepeatableRead khi các service áp dụng. Approve/reject đối chiếu revision trước khi ghi trạng thái và audit trong cùng transaction.
- Admin account audit và Course lifecycle audit lưu lịch sử riêng. Account lưu ID/role/status trước và sau khi Admin thực sự đổi dữ liệu. Course lưu trạng thái/reason, actor role và course-title snapshot khi approve/reject/archive/restore. Tên actor được tra lúc đọc. HTTP request logs có request ID, method, status, duration. `AppError` và Zod map lỗi dự kiến, lỗi bất ngờ trả 500 generic. Xem [API](../design/API_SPECIFICATION.md#hợp-đồng-hiện-hành-m1m2), [error handler](../../backend/src/middlewares/error-handler.ts), [request logger](../../backend/src/middlewares/request-logger.ts).

## PostgreSQL, quan hệ và migration

| Phạm vi | Storage đã có | Ràng buộc và chỉ mục tiêu biểu |
|---|---|---|
| Account | User 1–n Session/AccountEmailToken · RegistrationRequest đứng riêng để chặn tạo User trước grant | User email unique và index role/status · refresh hash unique và index userId/expiresAt · token unique userId/purpose và tokenHash · registration PK email, tokenHash unique, index expiresAt |
| Course | User 1–n Course · Course 1–n Chapter & Enrollment · Chapter 1–n Lesson · Enrollment và Lesson nối qua LessonProgress | FK Course/Chapter và Chapter/Lesson cascade · Enrollment giữ course/user qua Restrict, LessonProgress giữ lesson qua Restrict. Unique parent/sortOrder, userId/courseId, enrollmentId/lessonId. Course index instructorId/status/createdAt và status/title · Enrollment index courseId, LessonProgress index lessonId |
| Audit | AdminAuditLog và CourseModerationLog giữ ID lịch sử, không có FK để tránh mất lịch sử qua cascade | Account index theo time, actor, target và action · Course index time và course/time. Ghi log thành công trong transaction nghiệp vụ · API audit chỉ đọc |
| Nền dữ liệu cho roadmap | Topic/Path · Document/Chunk/Note/Tag · Conversation/Message/AiUsageLog · Quiz/Attempt · Flashcard/Review · LearningSession | M1 tạo bảng, FK, unique và CHECK constraints. `vector(768)` có sẵn cho DocumentChunk · main app chưa có product retrieval/API tương ứng |

[Prisma schema](../../backend/prisma/schema.prisma) và [migrations](../../backend/prisma/migrations) ghi chuỗi bảy mốc: initial + pgvector. Email verification. Registration gate. OTP. Admin account audit. Course moderation. Course lifecycle audit. SQL có CHECK constraints bổ sung ngoài Prisma, gồm kiểm tra sort order và chuyển trạng thái audit. Course hardening dùng revision timestamp hiện có. Tiến độ lesson biểu diễn sự hoàn thành bằng một row. Complete/undo là upsert/delete, phần trăm tính từ dữ liệu hiện tại. Xem [database design](../design/DATABASE_DESIGN.md) và [Database client](../../backend/src/database/client.ts).

## Hạ tầng và ranh giới tích hợp

- Local Compose dùng PostgreSQL 17 + pgvector, dev `127.0.0.1:15433 / brainspace_dev`, test `127.0.0.1:5434 / brainspace_test`. Tách volume, app role và migrator. Node/npm được pin trong [Node version](../../.node-version) và package manifests. Cấu hình khởi động hiện hành và biến môi trường được hướng dẫn tại [Implementation Guide](../../IMPLEMENTATION_GUIDE.md).
- SMTP runtime gửi registration/recovery qua [mailer](../../backend/src/modules/account/account-mail.ts). Có Compose Mailpit cho local và yêu cầu authenticated SMTP ở production. Avatar qua [ObjectStorage](../../backend/src/storage/object-storage.ts), adapter filesystem private, mặc định development dưới `uploads/objects` khi chạy trong backend. Test dùng thư mục tạm, production yêu cầu đường dẫn tuyệt đối đã cấu hình. Ưu tiên giữ DB reference và cleanup object theo lifecycle đã mô tả trong [Profile Storage](../milestones/m2/M2_PROFILE_STORAGE.md).
- CI chạy frontend/backend quality gates và tạo PostgreSQL test riêng để migrate, grant, seed, verify và chạy DB tests opt-in, gồm [quota AI](../../backend/tests/ai.integration.test.ts) với provider giả lập. Job spike chạy check, extract và chunk fixture. RAG spike có code thử nghiệm extraction PDF/TXT, chunking, Gemini embeddings, cosine retrieval trên fixture và kiểm nguồn/trích đoạn của citation. Live smoke lịch sử chỉ phản ánh fixture đã thử. Tích hợp runtime sản phẩm, owner filtering và quota thực tế của provider vẫn cần kiểm chứng. [Workflow CI](../../.github/workflows/ci.yml) · [RAG smoke lịch sử](../design/RAG_PROVIDER_SPIKE.md#46-rag-generation-and-citation-validation)

## Instructor Application

[Ứng tuyển](../../frontend/src/features/instructor-application) dùng chung xác thực và hai workspace. [Backend](../../backend/src/modules/instructor-application) giới hạn người đọc theo người nộp hoặc quyền quản trị xét duyệt, chia sẻ giao dịch đổi quyền với Account và chỉ dùng ObjectStorage sau khi kiểm tra quyền. Dữ liệu tách khỏi Library và đường xử lý AI. Xem [quy tắc đồng thời và vòng đời](../design/DATABASE_DESIGN.md#instructor-application).

Triển khai miễn phí cần kiểm tra kho riêng tư còn dữ liệu sau khởi động lại, kiểm soát quyền và dung lượng, giám sát tác vụ dọn, khôi phục và lịch xóa bản sao lưu. Đĩa tạm trên máy chủ có thể mất minh chứng. Chưa phê duyệt lưu dữ liệu thật hoặc di trú ngoài Test. Không cần thay đổi cấu hình AI, dịch vụ ngoài hay billing.
