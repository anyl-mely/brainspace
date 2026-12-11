# Audit tài liệu BrainSpace

Repository `E:\mock-project-ojt\brainspace` được xác minh sạch trên `main` tại `1cd243d` trước khi tạo `docs/project-knowledge-reconciliation`. Merge commit có parent M1 `84203db` và implementation M2 `6811e8d`. GitHub ghi một review APPROVED cho PR #52. Run #3 của PR và run #4 sau merge thành công ở frontend, backend và rag-spike, kể cả bước backend DB cô lập. [PR #52](https://github.com/anyl-mely/brainspace/pull/52) · [Run #3](https://github.com/anyl-mely/brainspace/actions/runs/48507644918) · [Run #4](https://github.com/anyl-mely/brainspace/actions/runs/48507956739).

## Tình trạng tài liệu và nội dung đối chiếu

| Vấn đề | Kết luận và tác động | Source evidence |
|---|---|---|
| Thiết kế REST và implementation cùng xuất hiện trong một danh mục | API hiện hành có 3 Foundation, 20 Account và 31 Course operations. API Library/Notes/Tutor/Path/Quiz/Analytics thuộc thiết kế. Avatar upload dùng bytes trực tiếp | [Express app](../../backend/src/app.ts), [Account router](../../backend/src/modules/account/account.routes.ts), [Course router](../../backend/src/modules/course/course.routes.ts), [API client](../../frontend/src/lib/api/api-client.ts) |
| SMTP, OTP và case legacy viết chưa nhất quán | Xác nhận SMTP/Nodemailer, OTP 6 số hết hạn 5 phút, 5 lần sai, cooldown 60 giây, 5 issuance/giờ/email/purpose và grant một lần 10 phút. Registration ghi challenge riêng và hoàn tất mới tạo/khôi phục STUDENT đã xác thực | [Mailer](../../backend/src/modules/account/account-mail.ts), [OTP](../../backend/src/modules/account/otp.ts), [registration](../../backend/src/modules/account/registration.service.ts), [OTP tests](../../backend/tests/otp.test.ts) |
| M2 Courses cũ mô tả cấm xóa curriculum khi có enrollment và cho mọi archive đã ghi danh đọc | Xóa Chapter/Lesson ở DRAFT dựa vào progress và attachmentKey. Archive từ PENDING chặn learner dù còn enrollment. Restore của Instructor cần provenance hợp lệ. Approve/reject stale trả 409 trước khi ghi event | [Course policy](../../backend/src/modules/course/course.service.ts), [content service](../../backend/src/modules/course/course-content.service.ts), [DB assertions](../../backend/tests/course.integration.test.ts) |
| Snapshot tên actor và số liệu dashboard dễ hiểu nhầm | Course audit lưu title của khóa và role của actor ở thời điểm ghi. Tên actor được tra khi đọc. Dashboard nhận course status totals từ một groupBy độc lập với account/AI totals | [Course audit/analytics](../../backend/src/modules/course/course-content.service.ts), [Admin Dashboard](../../frontend/src/features/account/AdminPages.tsx) |
| Route, schema, CI và nghiệm thu được dùng như dấu hiệu module hoàn thành | Module Status ghi 8 learner placeholders, các model nền và RAG spike. Local acceptance và manual smoke vẫn cần ghi nhận ngoài kết quả job/step của CI | [Routes](../../frontend/src/app/router/app-routes.tsx), [schema](../../backend/prisma/schema.prisma), [spike](../../spikes/rag-provider), [workflow](../../.github/workflows/ci.yml) |

## Tài liệu cập nhật

| File | Nội dung, căn cứ và tác động |
|---|---|
| [README.md](../../README.md) | Cập nhật checkpoint M1–M2, Technology Stack, chức năng đã có, placeholder/roadmap và đường vào Knowledge Base. Đối chiếu với [runtime architecture](../architecture/SYSTEM_OVERVIEW.md) và [Module Status](../development/MODULE_STATUS.md) |
| [IMPLEMENTATION_GUIDE.md](../../IMPLEMENTATION_GUIDE.md) | Thay runbook scaffold bằng setup Development/Test/Production, env placeholders, package commands và PR workflow. Đối chiếu với [Compose](../../backend/compose.yaml), [Backend scripts](../../backend/package.json), [Frontend scripts](../../frontend/package.json) và [CI](../../.github/workflows/ci.yml) |
| [backend/README.md](../../backend/README.md) | Thay mô tả scaffold M1 bằng kiến trúc M1–M2, Auth/Account, OTP/session, Course, Prisma/PostgreSQL, SMTP, avatar storage, liveness/readiness và package commands. Đối chiếu [runtime wiring](../../backend/src/server.ts), [Account routes](../../backend/src/modules/account/account.routes.ts), [Course routes](../../backend/src/modules/course/course.routes.ts) và [Backend scripts](../../backend/package.json) |
| [frontend/README.md](../../frontend/README.md) | Cập nhật kiến trúc SPA, Account/Auth, Course/Admin, routing/RBAC, Fetch/Zod, TanStack Query, UI và các route placeholder. Lệnh setup/test khớp [Frontend scripts](../../frontend/package.json). Hành vi dựa trên [route tree](../../frontend/src/app/router/app-routes.tsx) và [AuthProvider](../../frontend/src/features/auth/AuthProvider.tsx) |
| [FUNCTIONAL_SPECIFICATION.md](../../FUNCTIONAL_SPECIFICATION.md) | Cập nhật trạng thái đã triển khai và rule OTP/archived/curriculum từ [Account](../../backend/src/modules/account/registration.service.ts) và [Course](../../backend/src/modules/course/course-content.service.ts). Giữ mã yêu cầu để trace nghiệm thu |
| [docs/README.md](../README.md) | Thêm mục lục Knowledge Base và ưu tiên đường dẫn API hiện hành. Dùng để tìm implementation status hoặc thiết kế lịch sử |
| [API_SPECIFICATION.md](../design/API_SPECIFICATION.md) | Thêm REST contract có method, quyền, payload/status/DTO, policy/error và links routes, Zod, clients, tests. Ví dụ Library multipart được đánh dấu thiết kế |
| [DATABASE_DESIGN.md](../design/DATABASE_DESIGN.md) | Bổ sung DB delta M2, constraints và semantics lifecycle theo [schema](../../backend/prisma/schema.prisma) và [migrations](../../backend/prisma/migrations). Giữ ERD và ý định M1 |
| [UI_DESIGN.md](../design/UI_DESIGN.md) | Nối sitemap/wireframe với [route tree](../../frontend/src/app/router/app-routes.tsx) và status đã đối chiếu để tránh dùng mockup như route contract |
| [M2_AUTH.md](../milestones/m2/M2_AUTH.md) | Làm rõ SMTP, storage challenge/grant, IP buckets và eligibility. Căn cứ [OTP policy](../../backend/src/modules/account/otp.ts), [routes](../../backend/src/modules/account/account.routes.ts) và mailer |
| [M2_COURSES.md](../milestones/m2/M2_COURSES.md) | Ghi lifecycle/deletion/revision ở phần hiện hành, sửa actor display-name lookup và bổ sung API còn thiếu. Căn cứ [content](../../backend/src/modules/course/course-content.service.ts) và [integration](../../backend/tests/course.integration.test.ts) |
| [M2_ADMIN.md](../milestones/m2/M2_ADMIN.md) | Ghi Account/Course audit tabs, nguồn thống kê và ranh giới Admin theo [AdminPages](../../frontend/src/features/account/AdminPages.tsx) và hai services |
| [M2_A_ACCEPTANCE.md](../milestones/m2/M2_A_ACCEPTANCE.md) | Bổ sung bằng chứng GitHub CI/review, giữ hồ sơ local và AC #13/#14 cần xác nhận |
| [M2_B_ACCEPTANCE.md](../milestones/m2/M2_B_ACCEPTANCE.md) | Bổ sung CI/merge đã xác minh và assertions cho hardening, để lại manual cases cần ghi bằng chứng |
| [M2_LAYOUT.md](../milestones/m2/M2_LAYOUT.md) | Ghi Data Router, mapped layouts, feature pages và avatar cá nhân dựa trên [AppRouter](../../frontend/src/app/router/AppRouter.tsx) và route tree |
| [M2_PROFILE_STORAGE.md](../milestones/m2/M2_PROFILE_STORAGE.md) | Thay chỉ dẫn cài đặt lịch sử bằng dependency đã pin và đường dẫn [normalizer](../../backend/src/modules/account/avatar-image.ts), avatar service, test. Ghi ranh giới runtime evidence |
| [TESTING_GUIDE.md](../development/TESTING_GUIDE.md) | Map test có sẵn, skip mặc định, ba CI jobs và hai run lịch sử. Giữ ma trận phát hành T01–T26 |
| [DESIGN_SYSTEM.md](../development/DESIGN_SYSTEM.md) | Ghi primitives/layout thực thi, ActionMenu/Dialog và ProfileAvatar. Phân biệt coverage jsdom và browser |
| [PRODUCT_QUALITY.md](../development/PRODUCT_QUALITY.md) | Nối quality gates với Module Status, Technical Debt và bằng chứng CI, thay chỉ dẫn workflow M2 ứng viên bằng checkpoint đã merge |
| [M2_UNIFIED_TECHNICAL_HARDENING.md](../milestones/m2/M2_UNIFIED_TECHNICAL_HARDENING.md) | Ghi cache invalidation, snapshot analytics, retry và tests. Căn cứ [Course hooks](../../frontend/src/features/course/course-hooks.ts), [QueryClient](../../frontend/src/app/providers/query-client.ts) và integration/component assertions |

## Tài liệu tạo mới

| File | Nội dung, căn cứ và tác động |
|---|---|
| [SYSTEM_OVERVIEW.md](../architecture/SYSTEM_OVERVIEW.md) | Bản đồ repository và ranh giới runtime/data. Dựa trên server, route tree, schema, Compose và CI để onboarding M1–M2 |
| [ARCHITECTURE_DECISIONS.md](../architecture/ARCHITECTURE_DECISIONS.md) | Ghi context, decision, rationale có bằng chứng, hệ quả và module. Dựa trên source, tests và baseline, làm chỗ tham chiếu cho review quyết định mới |
| [MODULE_STATUS.md](../development/MODULE_STATUS.md) | Kiểm kê 10 module và routes placeholder thực tế từ route tree, feature code, mount points và schema |
| [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md) | Đề xuất priority từ cấu hình, đường ghi/đọc thực tế và rủi ro vận hành. Tách mục cần đo khỏi lỗi đã xác minh |
| [M3_DISCOVERY.md](../project-management/M3_DISCOVERY.md) | Đánh giá prerequisites/dependencies, thứ tự gợi ý, giả định và câu hỏi review từ source, roadmap và register. Dùng cho quyết định scope M3 |
| [DOCUMENTATION_AUDIT.md](DOCUMENTATION_AUDIT.md) | Lưu sai lệch, source evidence, trạng thái xác minh và lịch sử reconciliation |
| [AGENTS.md](../../AGENTS.md) | Điểm vào onboarding với Business Modules Auth/Account/Course, Operational Layer Health, scripts đã xác minh từ manifests và các ranh giới Git/DB/approval |

## Tài liệu đã kiểm tra và giữ lại

- **Giữ nguyên vì vẫn hữu ích.** [CONTRIBUTING](../../CONTRIBUTING.md), [Git Workflow](../development/GIT_WORKFLOW.md), [Coding Conventions](../development/CODING_CONVENTIONS.md), [RAG Provider Spike](../design/RAG_PROVIDER_SPIKE.md), [wireframes](../design/wireframes/README.md) và hai file chuyển hướng [Database](../DATABASE_DESIGN.md), [Testing](../TESTING_GUIDE.md). Các tài liệu kickoff/roadmap/dependency được giữ làm lịch sử kế hoạch.
- **Setup hiện hành.** Hai README cấp package đã được cập nhật cùng tài liệu root. [Implementation Guide](../../IMPLEMENTATION_GUIDE.md) giữ quy trình chuẩn bị và khởi động theo môi trường. [Backend README](../../backend/README.md) và [Frontend README](../../frontend/README.md) ghi kiến trúc và lệnh của từng package.

## Kết quả kiểm tra tài liệu

- Đọc lại các tài liệu đã chuẩn hóa và đối chiếu 54 cặp HTTP method/path với router hiện hành. Kiểm 8 learner placeholders theo route tree, 11 model M1–M2 đang được tham chiếu và 7 SQL migrations. Các npm scripts trong AGENTS.md khớp ba package manifests.
- Kiểm tra 40 file Markdown, gồm path/anchor nội bộ và tham chiếu source. `git diff --check` đạt và các file Markdown mới được kiểm tra whitespace riêng. Diff sau bổ sung gồm 20 file cập nhật và 7 file mới, thuộc các tài liệu root, `docs/**/*.md`, `backend/README.md` và `frontend/README.md`.
- Bằng chứng cho application tests là kết quả GitHub CI của checkpoint. Lần đối chiếu này chỉ chạy kiểm tra tĩnh trên tài liệu và source. Database, environment và ứng dụng không có thao tác runtime.

## Final Documentation Review

| Vấn đề | Chỉnh sửa và căn cứ |
|---|---|
| README root và mục lục docs cùng liệt kê tài liệu chi tiết | README root giới thiệu sản phẩm, phạm vi M1–M2 và cách bắt đầu. Mục lục docs dẫn tới hợp đồng hiện hành, thiết kế, quy trình và bằng chứng theo mục đích đọc. [README root](../../README.md) · [Project Knowledge Base](../README.md) |
| Health dễ được hiểu là một module nghiệp vụ hoặc kiểm tất cả tích hợp | AGENTS và sơ đồ kiến trúc ghi Health là lớp vận hành. Router Health phục vụ liveness, còn Express app nhận DB readiness probe khi khởi động. [Health router](../../backend/src/modules/health/health.routes.ts) · [Express app](../../backend/src/app.ts) · [Server](../../backend/src/server.ts) |
| Hướng dẫn lẫn runner lịch sử và luồng phát triển hiện tại | Dùng package scripts và isolated DB setup cho branch hiện tại. Hai runner kiểm tra branch `milestone/m2-core-crud`. Ngưỡng của runner M2-B tại checkpoint là ít nhất 18 assertion PASS cho Course DB. [Implementation Guide](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) · [Runner M2-B](../../scripts/m2b_regression.py) |
| Bằng chứng OTP có thể bị đọc như xác nhận SMTP thật | Module Status và Technical Debt ghi rõ CI dùng mail sender giả lập. M2 Auth nêu migration email verification ban đầu thu hồi phiên đang hoạt động, sau đó migration OTP giữ session rows và vô hiệu hóa link cũ. [Account DB tests](../../backend/tests/account.integration.test.ts) · [Email verification migration](../../backend/prisma/migrations/20261207_m2a_email_verification/migration.sql) · [OTP migration](../../backend/prisma/migrations/20261207_m2a_registration_otp/migration.sql) |
| RAG và Admin metrics dễ được suy diễn thành tính năng học tập đã hoàn thành | RAG có code thử nghiệm và live smoke lịch sử trên fixture. Learner Analytics là placeholder. Tiến độ Course và bộ đếm Admin đã có trong app. Sau Admin course mutation, cache Course Analytics và Course Audit được làm mới theo account. [Module Status](../development/MODULE_STATUS.md) · [M3 Discovery](../project-management/M3_DISCOVERY.md) · [Course hooks](../../frontend/src/features/course/course-hooks.ts) |

## Chưa có bằng chứng và quyết định còn mở

- Final local acceptance/AC delta #13/#14, T07/T08 browser, reload/close prompt/native focus, actual SMTP delivery và test counts từ logs. CI đã xác minh ở mức job/step. Xem [M2-A](../milestones/m2/M2_A_ACCEPTANCE.md), [M2-B](../milestones/m2/M2_B_ACCEPTANCE.md) và [Testing Guide](../development/TESTING_GUIDE.md).
- Production topology/runtime, storage durability/backup, DB role/retention, performance/bundle size, coverage và live Gemini quota chưa được đo hoặc xác minh trong lần đối chiếu. Xem [Technical Debt](TECHNICAL_DEBT.md).
- Scope, owner, thứ tự cuối, thời lượng và AC của M3 cần quản lý dự án phê duyệt. Xem [M3 Discovery](../project-management/M3_DISCOVERY.md).
