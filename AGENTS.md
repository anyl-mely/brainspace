# BrainSpace

BrainSpace là ứng dụng học tập với React/TypeScript ở `frontend/`, Express/TypeScript ở `backend/` và PostgreSQL/Prisma ở `backend/prisma/`. Mã công khai có Account, Course, xét hồ sơ giảng viên, lộ trình, thư viện, ghi chú, trợ giảng, Quiz, thẻ và phân tích. AI tắt mặc định. `spikes/rag-provider/` là thử nghiệm độc lập. Tra [mục lục tài liệu](docs/README.md), [kiến trúc](docs/architecture/SYSTEM_OVERVIEW.md), [trạng thái module](docs/development/MODULE_STATUS.md) và [đề xuất M3 ban đầu](docs/project-management/M3_DISCOVERY.md).

## Nguồn sự thật

1. Đối chiếu implementation và runtime wiring, Prisma schema/migrations, routes/Zod/services, tests và CI/config.
2. Dùng [đặc tả chức năng](FUNCTIONAL_SPECIFICATION.md), [REST contract](docs/design/API_SPECIFICATION.md), [kiến trúc](docs/architecture/ARCHITECTURE_DECISIONS.md) và baseline roadmap để hiểu ý định. Quyết định đã được quản lý xác nhận là nguồn cho phạm vi và AC.
3. Ghi sai lệch và source evidence. Phân biệt verified fact, assumption, recommendation và pending decision. Route placeholder, model hoặc spike không đủ bằng chứng cho product feature đã triển khai.

## Backend, API và bảo mật

### Business Modules

- **Auth** xử lý xác thực Bearer, kiểm role và xác minh phiên. **Account** xử lý vòng đời tài khoản gồm OTP, login/refresh/logout, hồ sơ và quản trị tài khoản. **Course** xử lý catalog, curriculum, kiểm duyệt, ghi danh, tiến độ và vòng đời khóa học. [Backend README](backend/README.md#kiến-trúc-backend)

### Operational Layer

- **Health** phục vụ vận hành. `GET /api/v1/health` là HTTP liveness trong Health router, trả 200 và không truy vấn DB. `GET /api/v1/ready` nằm ở Express app và gọi DB probe được inject khi khởi động. Probe dùng `SELECT 1` qua Prisma. Endpoint readiness trả 200 khi probe thành công và 503 khi probe lỗi hoặc không khả dụng. Frontend gọi liveness trong phần chẩn đoán development. [Liveness router](backend/src/modules/health/health.routes.ts) · [Express app](backend/src/app.ts) · [DB probe](backend/src/server.ts) · [PublicLayout](frontend/src/layouts/PublicLayout.tsx)

### API và bảo mật

- Endpoint nghiệp vụ dùng Zod cho input cần kiểm tra và dùng service cho policy, quyền và giao dịch. Dùng explicit Prisma select/DTO, parameterized SQL, `AppError` và HTTP error handler.
- Giữ `/api/v1`, response envelope và 204 rỗng. Đồng bộ docs, Frontend schemas và test khi contract đổi. Phân biệt 401, 403, 404 theo ownership/visibility và 409 theo state/conflict.
- Xác thực Bearer qua DB Session và User ACTIVE đã verify. Role guard Frontend chỉ phục vụ điều hướng. Kiểm role, ownership, enrollment và trạng thái ở Backend. Giữ access token trong memory, rotation/Origin policy của refresh cookie và OTP/grant theo mục đích.
- Bảo vệ password, token, OTP, credential, dữ liệu thật và private files khỏi log/API/Git. Dùng fixtures phù hợp. Dùng storage private và kiểm quyền trước khi đọc, ghi hoặc xóa. Ghi business audit trong cùng transaction với thay đổi yêu cầu audit.

## Frontend

- Giữ `features/auth`, `features/account`, `features/course`, shared layouts và shared primitives. React/TypeScript, Zod, TanStack Query, Data Router và tiếng Việt cho UI. Theo [Coding Conventions](docs/development/CODING_CONVENTIONS.md) và [Design System](docs/development/DESIGN_SYSTEM.md).
- API gọi qua shared client/AccountContext. Scope query key theo identity/role khi cần, invalidate đúng họ cache sau mutation và giữ UI states đang tải/trống/lỗi/thành công. Tôn trọng navigation blocker, draft lifecycle và revision khi sửa Course editor.

## Database và kiểm thử

- Khi được giao đổi schema, giữ Prisma và migration nhất quán, ưu tiên migration bổ sung và bảo toàn dữ liệu đã ghi. Không sửa lịch sử migration đã apply trên DB chung. Review FK/unique/index, quyền DB và invariant transaction. Chỉ retry trường hợp conflict mà helper hiện hành xử lý.
- Xác minh target DB và role trước khi chạy lệnh có side effects. Các suite tích hợp DB, gồm Account và Course, yêu cầu `NODE_ENV=test`, `BRAINSPACE_RUN_DB_TESTS=1` và role `brainspace_app` trên `127.0.0.1:5434/brainspace_test`. Chỉ chạy migrations/seed/reset khi được phép cho môi trường cụ thể. Giữ bí mật của file môi trường trong môi trường tương ứng.
- Dùng [Testing Guide](docs/development/TESTING_GUIDE.md) và [CI workflow](.github/workflows/ci.yml). Ghi lệnh, môi trường, kết quả và phạm vi. SKIPPED, BLOCKED và NOT RUN là trạng thái riêng với PASS.

| Thư mục | Lệnh có trong package scripts |
|---|---|
| [backend](backend/package.json) | `npm run dev`, `npm run check`, `npm run test`, `npm run build`, `npm run db:validate` |
| [frontend](frontend/package.json) | `npm run dev`, `npm run check`, `npm run test`, `npm run build` |
| [spikes/rag-provider](spikes/rag-provider/package.json) | `npm run check`, `npm run test`, `npm run extract`, `npm run chunk` |

Chọn kiểm tra theo phạm vi. Với Markdown, kiểm link/anchor, source references, tracked diff và file mới. Dùng package scripts và hướng dẫn DB test trực tiếp trên branch đang làm việc. Các runner hồi quy M2 yêu cầu branch lịch sử `milestone/m2-core-crud`. [Implementation Guide](IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) · [M2-A runner](scripts/m2a_regression.py) · [M2-B runner](scripts/m2b_regression.py)

## Git, approval và Definition of Done

- Xác minh repo, branch, HEAD và working tree. Làm trên branch task, tuân theo [Git Workflow](docs/development/GIT_WORKFLOW.md) và chỉ dẫn của người dùng. Giữ thay đổi sẵn có. Chỉ commit, push, merge, deploy hoặc thao tác DB theo ủy quyền của task và quyền môi trường. Hỏi quản lý nếu có quyết định sản phẩm, thao tác phá hủy hoặc mở rộng phạm vi.
- Cập nhật tài liệu liên quan khi đổi hành vi. Ghi source evidence, trạng thái thực tế và pending decisions. Giữ tài liệu lịch sử và các links còn dùng.
- Viết tài liệu chủ yếu bằng tiếng Việt. Khi dịch hoặc di chuyển tài liệu, bảo toàn định danh kỹ thuật và bằng chứng nghiệm thu theo [quy ước ngôn ngữ](CONTRIBUTING.md#quy-ước-ngôn-ngữ-tài-liệu).
- Hoàn thành khi thay đổi đúng scope/AC, quyền và integrity đã được kiểm, kiểm thử phù hợp có bằng chứng, docs và diff đã được review, và giới hạn còn mở được báo cáo. Tuân theo review/CI của team khi đưa thay đổi qua PR.
