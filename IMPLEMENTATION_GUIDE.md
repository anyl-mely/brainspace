# BrainSpace — Hướng dẫn triển khai

Hướng dẫn vận hành trên máy phát triển và chạy kiểm thử cho baseline M1–M2 tại `1cd243d`. Xem thiết kế hệ thống, hợp đồng API và trạng thái các module tại [Project Knowledge Base](docs/README.md).

## 1. Chuẩn bị môi trường

- Dùng Git, Node.js `24.23.0` và npm `11.21.3` theo [version pin](.node-version), [Backend manifest](backend/package.json) và [Frontend manifest](frontend/package.json).
- Docker với Compose v2 phục vụ PostgreSQL local và Mailpit. Các ví dụ shell dùng Bash hoặc Git Bash. Kiểm tra phiên bản trước khi cài dependencies.
- Chạy `npm ci` trong từng package để dùng lockfile đã commit. Các block bắt đầu bằng `cd backend` hoặc `cd frontend` được chạy từ repository root.

```bash
git --version
node --version
npm --version
docker compose version
```

Nếu chưa có checkout, clone repository rồi vào thư mục dự án.

```bash
git clone https://github.com/anyl-mely/brainspace.git
cd brainspace
```

## 2. Development, Test và Production

| Môi trường | PostgreSQL | Backend và Frontend |
|---|---|---|
| Development | `brainspace_dev` trên `127.0.0.1:15433` qua service `postgres-dev` | `NODE_ENV=development`. API mặc định ở [localhost:3000](http://localhost:3000/api/v1/health), Vite ở [localhost:5173](http://localhost:5173). Có thể dùng Mailpit cho OTP |
| Test | `brainspace_test` trên `127.0.0.1:5434` qua service `postgres-test`, volume riêng | `NODE_ENV=test` cho live DB suites. Kiểm thử tự động khác dùng fixtures hoặc mocks phù hợp |
| Production | DB riêng, credential runtime và migrator tách biệt | `NODE_ENV=production`. Frontend build với API URL triển khai. Backend cần HTTPS origin được phép, SMTP có xác thực và storage root private bền vững |

### Environment Variables

Dùng file local do bạn quản lý. Thay mọi placeholder trước khi chạy lệnh và tránh đưa giá trị bí mật vào Git, log hoặc ảnh chụp. Bash `source` chỉ dùng với file local đáng tin cậy và có cú pháp shell hợp lệ. Mẫu đã track để tra tên biến là [Backend template](backend/.env.example) và [Frontend template](frontend/.env.example). Các biến roadmap trong mẫu Backend không cần cho luồng M1–M2.

**Compose** đọc `backend/.env.db` qua `--env-file`. Dùng mật khẩu riêng cho từng role ở mỗi môi trường.

```dotenv
DEV_MIGRATOR_PASSWORD='<local-dev-migrator-password>'
DEV_APP_PASSWORD='<local-dev-app-password>'
TEST_MIGRATOR_PASSWORD='<local-test-migrator-password>'
TEST_APP_PASSWORD='<local-test-app-password>'
```

Dùng Development (`backend/.env.local-db`) để nghiệm thu thủ công, trải nghiệm sản phẩm và demo. Kiểm thử tự động cần PostgreSQL, kể cả integration và trình duyệt tự động, dùng riêng `backend/.env.test-db` trên DB test cô lập. Nạp cấu hình trong shell hoặc tiến trình riêng cho từng môi trường để tránh dùng lại `DATABASE_URL` đã export. Lệnh Backend `dev` và `start` cũng hỗ trợ `backend/.env` nếu file có mặt.

```dotenv
NODE_ENV='<environment>'
DATABASE_URL='postgresql://brainspace_app:<app-password-url-encoded>@127.0.0.1:<db-port>/<db-name>'
MIGRATION_DATABASE_URL='postgresql://brainspace_migrator:<migrator-password-url-encoded>@127.0.0.1:<db-port>/<db-name>'
JWT_SECRET='<private-random-value-at-least-32-utf8-bytes>'
```

Dùng DB name/port theo bảng môi trường. Mật khẩu phải khớp file Compose của môi trường đó. Percent-encode ký tự đặc biệt trong phần mật khẩu của URL. Kiểm tra role và database trước mọi lệnh migrate hoặc seed.

| Biến | Cách cấu hình |
|---|---|
| `PORT`, `CLIENT_URL` | API mặc định port 3000. `CLIENT_URL` mặc định là origin Frontend local port 5173 và nhận danh sách origin chính xác ngăn cách bằng dấu phẩy. Origin chỉ gồm scheme, host và port nếu cần. Production yêu cầu khai báo origin HTTPS |
| `JWT_EXPIRES_IN`, `SESSION_TTL_DAYS` | Tùy chọn của phiên. Mặc định lần lượt 15 phút và 7 ngày. Xem giới hạn và định dạng tại [Account API](docs/design/API_SPECIFICATION.md#account-và-auth) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASS` | Local dùng Mailpit qua loopback port 1025 hoặc một SMTP relay đã cấu hình. Production cần relay ngoài loopback, sender và cặp thông tin xác thực. Xem [Mailer](backend/src/modules/account/account-mail.ts) |
| `STORAGE_LOCAL_ROOT` | Thư mục tuyệt đối nếu được cấu hình. Development mặc định lưu dưới `backend/uploads/objects` khi chạy từ `backend/`. Production yêu cầu đường dẫn private đã cấu hình. Xem [Profile Storage](docs/milestones/m2/M2_PROFILE_STORAGE.md) |
| `ALLOW_DEMO_SEED`, `DEMO_PASSWORD` | Chỉ cho seed local đã được phép. Seed yêu cầu `ALLOW_DEMO_SEED=1` và mật khẩu demo dài ít nhất 12 ký tự, tối đa 72 byte UTF-8. Xem [seed guard](backend/prisma/seed.ts) |

**Frontend** đọc `frontend/.env` từ Vite. Cấu hình API base bao gồm `/api/v1`. Biến `VITE_*` được đưa vào client nên chỉ chứa cấu hình công khai.

```dotenv
VITE_API_BASE_URL='<public-api-base-url-including-api-v1>'
```

Khi phát triển, dùng `http://localhost:3000/api/v1` và mở frontend bằng `localhost`. Dùng cùng hostname ở browser và API để refresh cookie hoạt động với cấu hình same-site. Nếu đổi port Frontend, cập nhật `CLIENT_URL` tương ứng rồi khởi động lại Backend. [Backend env validation](backend/src/config/env.ts) · [Frontend env validation](frontend/src/lib/env.ts)

## 3. PostgreSQL, Prisma và Backend

Từ repository root, cài dependencies và khởi động DB development. Ở lần setup DB local mới hoặc khi có migration cần áp dụng, nạp cấu hình development rồi áp dụng migrations đã có và cấp quyền cho app role.

```bash
cd backend
npm ci
docker compose --env-file .env.db up -d --wait --wait-timeout 120 postgres-dev
(
  set -e
  set -a
  source ./.env.local-db
  set +a
  npm run db:deploy
  npm run db:grant-local
)
```

Prisma chạy migration với `MIGRATION_DATABASE_URL` khi có. Backend dùng `DATABASE_URL` với role `brainspace_app`. Script `db:grant-local` dùng migrator local để cấp quyền sau migration. Giữ lịch sử migration đã áp dụng. [Prisma config](backend/prisma.config.ts) · [SQL migrations](backend/prisma/migrations) · [Local grants](backend/scripts/grant-local.mjs)

Nếu cần tài khoản demo cho các vai trò, khai báo biến seed trong `.env.local-db`. Trong shell đã nạp cấu hình development như bước migrate, chạy lần lượt `npm run db:generate`, `npm run db:seed` và `npm run db:verify`. Lệnh cuối kiểm quyền DB, pgvector và bản ghi seed. [Seed](backend/prisma/seed.ts) · [DB verification](backend/scripts/verify-db.ts)

Từ terminal development đang ở `backend/`, chạy app. Hook `predev` tự chạy `db:generate`.

```bash
(
  set -e
  set -a
  source ./.env.local-db
  set +a
  npm run dev
)
```

Để dùng OTP local, chạy `docker compose -f compose.mail.yaml up -d mailpit` từ `backend/` và mở [Mailpit inbox](http://127.0.0.1:8025). [Mailpit Compose](backend/compose.mail.yaml)

```bash
curl -i http://localhost:3000/api/v1/health
curl -i http://localhost:3000/api/v1/ready
```

`/health` kiểm tra liveness của HTTP process. `/ready` kiểm tra kết nối DB và trả 503 nếu DB chưa sẵn sàng. [Server wiring](backend/src/server.ts) · [API contract](docs/design/API_SPECIFICATION.md#foundation)

## 4. Frontend

Tạo `frontend/.env` theo cấu hình Development ở trên, rồi mở terminal khác từ repository root.

```bash
cd frontend
npm ci
npm run dev
```

Mở [Frontend local](http://localhost:5173) sau khi API báo ready. Có thể kiểm tra catalog và OTP bằng Mailpit, sau đó đăng nhập và làm mới trang để kiểm tra việc khôi phục phiên. Cấu hình API URL được dùng khi build Frontend. Lệnh `npm run build` rồi `npm run preview` kiểm tra bản build trên máy, còn public deployment cần môi trường riêng. [Frontend manifest](frontend/package.json)

### Nghiệm thu Knowledge Library Core

Trên checkout từ `0a279ed` có thay đổi #21–22, cài lại backend theo lockfile bằng `npm ci` rồi `npm run db:generate`. Không cần migration hay seed. Kiểm tra [private storage](backend/README.md#knowledge-library-core) và khả năng ghi của ứng dụng. Giữ đúng volume Development, tránh đổi root khi còn tệp đã lưu.

Chạy theo [hai terminal Git Bash](frontend/README.md#khởi-động-local-bằng-git-bash) với `backend/.env.local-db`, PostgreSQL Development và tài khoản thường dùng khi nghiệm thu. Mở [Thư viện](http://localhost:5173/app/library), tạo thẻ, tải PDF hoặc TXT, kiểm tra UPLOADED và tải lại đúng tệp. Sửa tiêu đề, gỡ/gán thẻ, kiểm bộ lọc khi quay lại. Xóa thẻ phải giữ tệp. Chỉ xóa tài liệu do chính người nghiệm thu vừa tạo khi muốn thử xóa. Sau khi xóa, mở lại địa chỉ chi tiết phải bị từ chối. Không dùng dữ liệu Development trong script test.

## 5. Testing và Quality Gates

Chạy `npm run check` riêng trong `frontend/` và `backend/`. Cả hai gate kiểm định dạng, lint, typecheck, tests và build. Backend chạy thêm `db:validate`. CI còn có job riêng cho RAG spike. [Frontend scripts](frontend/package.json) · [Backend scripts](backend/package.json) · [CI workflow](.github/workflows/ci.yml)

Bốn suite Account, Course, Learning Path và Library mặc định bỏ qua kiểm thử DB. Để chạy riêng, chuẩn bị `backend/.env.test-db` có `NODE_ENV=test` và đúng URLs của `brainspace_test`. Từ `backend/` đã cài dependencies, dùng PostgreSQL test cô lập. Các lệnh setup DB bên dưới chỉ dùng cho DB test đã xác nhận.

```bash
docker compose --env-file .env.db up -d --wait --wait-timeout 120 postgres-test
(
  set -e
  set -a
  source ./.env.test-db
  set +a
  npm run db:generate
  npm run db:deploy
  npm run db:grant-local
  BRAINSPACE_RUN_DB_TESTS=1 npm run test -- tests/account.integration.test.ts
  BRAINSPACE_RUN_DB_TESTS=1 npm run test -- tests/course.integration.test.ts
  BRAINSPACE_RUN_DB_TESTS=1 npm run test -- tests/learning-path.integration.test.ts
  BRAINSPACE_RUN_DB_TESTS=1 npm run test -- tests/library.integration.test.ts
)
```

Hai runner hồi quy M2 có preflight gắn với branch milestone lịch sử `milestone/m2-core-crud`. Trên các branch phát triển khác, dùng package scripts như trên. Ghi kết quả thực tế theo suite và phân biệt skipped, not run và pass. Các luồng browser, SMTP thật và bằng chứng CI được hướng dẫn riêng. [Testing Guide](docs/development/TESTING_GUIDE.md) · [M2-A runner](scripts/m2a_regression.py) · [M2-B runner](scripts/m2b_regression.py)

## 6. Production

Backend có script `npm run build` và `npm start`. Frontend dùng `npm run build` với API URL lúc build. Khi có môi trường triển khai được duyệt, cấu hình HTTPS, exact CORS origins, hosting SPA có fallback cho route con, và xác minh topology phù hợp refresh cookie. Chuẩn bị PostgreSQL hỗ trợ pgvector, role migration riêng, SMTP xác thực và storage root private bền vững. Migration production là bước vận hành riêng sau review và xác minh backup. Demo seed và local grants dành cho local. CI hiện chạy build/test và kiểm tra DB test cô lập. [Backend scripts](backend/package.json) · [System Overview](docs/architecture/SYSTEM_OVERVIEW.md) · [Technical Debt](docs/quality/TECHNICAL_DEBT.md)

## 7. GitHub Flow và Pull Request

1. Kiểm tra branch, HEAD và working tree. Tạo branch task từ `main` theo quy ước nhóm. Đọc yêu cầu, tiêu chí nghiệm thu và [AGENTS.md](AGENTS.md) trước khi thay đổi.
2. Chạy kiểm tra phù hợp với phạm vi. Khi sửa contract, cập nhật source, tests và tài liệu tương ứng. Khi chỉ sửa tài liệu, kiểm liên kết, tham chiếu và `git diff --check`.
3. PR nhắm vào `main`, liên kết Issue và ghi phạm vi, ảnh hưởng đối với API/DB nếu có, lệnh đã chạy và kết quả. Theo dõi CI và lấy ít nhất một approval độc lập theo GitHub Flow của nhóm. Người được giao thực hiện merge theo quy ước nhóm. [Git Workflow](docs/development/GIT_WORKFLOW.md) · [PR template](.github/pull_request_template.md) · [Testing Guide](docs/development/TESTING_GUIDE.md)
