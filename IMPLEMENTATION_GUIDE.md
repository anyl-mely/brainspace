# BrainSpace — Hướng dẫn triển khai

Hướng dẫn chạy mã công khai từ clone mới. Mục 1–4 dành cho người muốn dùng ứng dụng. Để chạy kiểm thử tự động trên DB riêng, làm mục 1–2 rồi sang [mục 5](#5-testing-và-quality-gates). Xem [kiến trúc](docs/architecture/SYSTEM_OVERVIEW.md) và [trạng thái module](docs/development/MODULE_STATUS.md) để biết giới hạn từng luồng.

## 1. Chuẩn bị môi trường

Dùng Bash hoặc Git Bash, Git, Docker với Compose hỗ trợ `--wait`, Node.js `24.23.0` và npm `11.21.3` theo [version pin](.node-version) và [manifest](backend/package.json). Dùng terminal sạch, không nạp biến DB, email hay AI từ môi trường khác. Đặt hai tùy chọn `-c` sau `clone` để Git lưu cấu hình trong repo mới. Trên Windows, các tệp văn bản dùng `text=auto` như `frontend/tests/learning-path.browser.mjs` sẽ giữ LF cả khi Git tạo lại tệp sau khi chuyển nhánh. Cấu hình Git toàn cục vẫn giữ nguyên.

```bash
git --version
node --version
npm --version
docker compose version
git clone -c core.autocrlf=false -c core.eol=lf https://github.com/anyl-mely/brainspace.git
cd brainspace
(cd backend && npm ci)
(cd frontend && npm ci)
```

Mỗi khối tiếp theo bắt đầu tại gốc repo, trừ khi ghi rõ khác. Dùng lockfile riêng trong từng package. Không có bước `npm install` ở gốc.

## 2. Development, Test và Production

| Môi trường | PostgreSQL | Backend và Frontend |
|---|---|---|
| Development | `brainspace_dev` trên `127.0.0.1:15433` qua service `postgres-dev` | `NODE_ENV=development`. API mặc định ở [localhost:3000](http://localhost:3000/api/v1/health), Vite ở [localhost:5173](http://localhost:5173). Có thể dùng Mailpit cho OTP |
| Test | `brainspace_test` trên `127.0.0.1:5434` qua service `postgres-test`, volume riêng | `NODE_ENV=test` cho live DB suites. Kiểm thử tự động khác dùng fixtures hoặc mocks phù hợp |
| Production | DB riêng, credential runtime và migrator tách biệt | `NODE_ENV=production`. Frontend build với API URL triển khai. Backend cần HTTPS origin được phép, SMTP có xác thực và storage root private bền vững |

### Environment Variables

Đối chiếu [mẫu API](backend/.env.example), [mẫu SPA](frontend/.env.example) và [Compose](backend/compose.yaml). Không chép nguyên mẫu vào runtime. Chỉ dùng tệp do chính bạn tạo, giữ ngoài Git. Trong clone mới, tạo ba tệp local bằng một lần chạy, giữ nguyên cả ba để mật khẩu khớp với volume được khởi tạo. Đoạn sau tạo chuỗi hex ngẫu nhiên trong máy và dừng nếu tệp đã tồn tại.

```bash
(
  set -eu
  umask 077
  cd backend
  node --input-type=module <<'NODE'
import { existsSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
const files = ['.env.db', '.env.local-db', '.env.test-db']
if (files.some(f => existsSync(f))) throw Error('Đã có cấu hình local')
const secret = () => randomBytes(24).toString('hex')
const save = (name, rows) => writeFileSync(name, rows.join('\n') + '\n',
  { flag: 'wx', mode: 0o600 })
const db = []
for (const [key, mode, port, file] of [
  ['DEV', 'development', 15433, files[1]], ['TEST', 'test', 5434, files[2]]
]) {
  const app = secret(), migrator = secret()
  db.push(key + '_APP_PASSWORD=' + app, key + '_MIGRATOR_PASSWORD=' + migrator)
  const url = (role, pwd) => 'postgresql://brainspace_' + role + ':' + pwd +
    '@127.0.0.1:' + port + '/brainspace_' + key.toLowerCase()
  save(file, ['NODE_ENV=' + mode, 'JWT_SECRET=' + secret(),
    'DATABASE_URL=' + url('app', app),
    'MIGRATION_DATABASE_URL=' + url('migrator', migrator)])
}
save(files[0], db)
NODE
)
```

`.env.db` chỉ cấp mật khẩu cho Compose. `.env.local-db` và `.env.test-db` ghép đúng cặp URL cho từng môi trường. Prisma dùng `MIGRATION_DATABASE_URL` khi có. Chỉ để lại quyền `brainspace_app` cho tiến trình API. Nếu tự tạo mật khẩu, percent-encode ký tự đặc biệt trong URL.

| Biến | Cách cấu hình |
|---|---|
| `PORT`, `CLIENT_URL` | API mặc định port 3000. `CLIENT_URL` mặc định là origin Frontend local port 5173 và nhận danh sách origin chính xác ngăn cách bằng dấu phẩy. Origin chỉ gồm scheme, host và port nếu cần. Production yêu cầu khai báo origin HTTPS |
| `JWT_EXPIRES_IN`, `SESSION_TTL_DAYS` | Tùy chọn của phiên. Mặc định lần lượt 15 phút và 7 ngày. Xem giới hạn và định dạng tại [Account API](docs/design/API_SPECIFICATION.md#account-và-auth) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASS` | Local dùng Mailpit qua loopback port 1025 hoặc một SMTP relay đã cấu hình. Production cần relay ngoài loopback, sender và cặp thông tin xác thực. Xem [Mailer](backend/src/modules/account/account-mail.ts) |
| `STORAGE_LOCAL_ROOT` | Thư mục tuyệt đối nếu được cấu hình. Development mặc định lưu dưới `backend/uploads/objects` khi chạy từ `backend/`. Production yêu cầu đường dẫn private đã cấu hình. Xem [Profile Storage](docs/milestones/m2/M2_PROFILE_STORAGE.md) |
| `ALLOW_DEMO_SEED`, `DEMO_PASSWORD` | Chỉ cho seed local đã được phép. Seed yêu cầu `ALLOW_DEMO_SEED=1` và mật khẩu demo dài ít nhất 12 ký tự, tối đa 72 byte UTF-8. Xem [seed guard](backend/prisma/seed.ts) |

Để thử ứng dụng, giữ cả năm cờ AI tắt và không đặt khóa. [Cấu hình AI](backend/README.md#shared-ai-service) chỉ cần khi chủ dữ liệu cho phép. Adapter tệp ở bản này dùng `STORAGE_LOCAL_ROOT`, khai báo biến cloud trong mẫu không tự chuyển adapter.

## 3. PostgreSQL, Prisma và Backend

Chỉ khởi tạo trên máy có cổng dev trống và project Compose mới. Tên project cố định bên dưới tách volume với project mặc định. Nếu `ls` cho thấy container hoặc volume trùng tên, dừng lại và kiểm tra đích. Không dùng công thức này với dữ liệu đang có.

```bash
docker compose ls -a
docker volume ls --filter name=brainspace-local
```

Trong Bash, chạy lần đầu ở gốc. Xác nhận đúng PostgreSQL 17 mới, tên DB, role và không có bảng public trước khi chạy migration. Block giới hạn việc nạp biến trong subshell.

```bash
(
  set -eu
  cd backend
  dc() { docker compose -p brainspace-local --env-file .env.db "$@"; }
  dc up -d --wait --wait-timeout 120 postgres-dev
  dc port postgres-dev 5432 | grep -Fx '127.0.0.1:15433'
  dc exec -T postgres-dev psql -U brainspace_migrator -d brainspace_dev -Atc \
    "SELECT current_database(), current_user, current_setting('server_version_num')::int/10000, count(*) FROM pg_tables WHERE schemaname='public'" | grep -Fx 'brainspace_dev|brainspace_migrator|17|0'
  set -a
  source ./.env.local-db
  set +a
  [[ $NODE_ENV == development && $DATABASE_URL == postgresql://brainspace_app:*@127.0.0.1:15433/brainspace_dev ]]
  [[ $MIGRATION_DATABASE_URL == postgresql://brainspace_migrator:*@127.0.0.1:15433/brainspace_dev ]]
  npm run db:generate
  npm run db:deploy
  npm run db:grant-local
  read -rsp 'Mật khẩu mẫu riêng cho local (12–72 byte ASCII): ' DEMO_PASSWORD
  echo
  ALLOW_DEMO_SEED=1 DEMO_PASSWORD="$DEMO_PASSWORD" npm run db:seed
  npm run db:verify
)
```

[Seed](backend/prisma/seed.ts) tạo ba tài khoản mẫu theo vai trò. Dùng địa chỉ trong seed và mật khẩu vừa nhập, chỉ trên DB local mới. [Verify](backend/scripts/verify-db.ts) kiểm cả tài khoản, quyền app và chiều vector. Nếu bỏ qua dữ liệu mẫu, bỏ cả phần từ `read` đến `db:verify` và đăng ký qua Mailpit.

Khởi động API từ gốc repo. Những lần tiếp theo chỉ cần khởi động lại đúng service DB đã tạo, Mailpit nếu dùng OTP, API và Vite. Không khởi tạo lại volume hay seed.

```bash
(
  set -eu
  cd backend
  docker compose -p brainspace-local --env-file .env.db up -d --wait postgres-dev
  docker compose -p brainspace-mail -f compose.mail.yaml up -d mailpit
  set -a
  source ./.env.local-db
  set +a
  unset MIGRATION_DATABASE_URL
  PORT=3000 CLIENT_URL=http://localhost:5173,http://127.0.0.1:5173 npm run dev
)
```

Mailpit nhận SMTP qua loopback 1025. Xem OTP tại [hộp thư cục bộ](http://127.0.0.1:8025). Từ terminal khác, hai lệnh sau cần trả 200.

```bash
curl -i http://localhost:3000/api/v1/health
curl -i http://localhost:3000/api/v1/ready
```

`/health` kiểm tra liveness của HTTP process. `/ready` kiểm tra kết nối DB và trả 503 nếu DB chưa sẵn sàng. [Server wiring](backend/src/server.ts) · [API contract](docs/design/API_SPECIFICATION.md#foundation)

## 4. Frontend

```bash
(cd frontend && VITE_API_BASE_URL=http://localhost:3000/api/v1 npm run dev -- --port 5173 --strictPort)
```

Mở [ứng dụng](http://localhost:5173), đăng nhập rồi tải lại trang. Giữ cùng hostname trong phiên để kiểm tra refresh cookie. Nếu muốn lưu cấu hình, đặt duy nhất `VITE_API_BASE_URL=http://localhost:3000/api/v1` trong `frontend/.env.local`. Mọi biến `VITE_*` đều có thể xuất hiện trong client. Cần đặt lại URL khi build cho đích khác.

### Nghiệm thu Knowledge Library Core

Dùng tệp TXT hoặc PDF văn bản tự tạo. Kiểm tra upload, thẻ, tìm kiếm, tải xuống và ghi chú theo [Library](backend/README.md#knowledge-library-core). Worker trích xuất chạy trong API. Khi AI tắt, tài liệu có thể ở `PROCESSING` sau trích xuất. Chỉ chuyển `READY` khi lập chỉ mục thành công. Không dùng tài liệu riêng để thử provider.

## 5. Testing và Quality Gates

Chạy từ gốc sau `npm ci`. [Workflow CI](.github/workflows/ci.yml) tách ba job. Spike dùng fixture độc lập.

```bash
(cd frontend && npm run check)
(cd backend && npm run check)
(cd spikes/rag-provider && npm ci && npm run check && npm run extract && npm run chunk)
```

`check` của ứng dụng chạy kiểm định dạng, lint, typecheck, Vitest và build. Backend kiểm thêm Prisma. Mặc định Vitest bỏ qua 13 suite DB. Chỉ chạy block sau trên project Test mới với cổng 5434 trống, sau khi kiểm tra `docker compose ls -a` và `docker volume ls --filter name=brainspace-ci-local` không có dữ liệu cũ. Các suite ghi dữ liệu thử, chạy lần lượt như CI.

```bash
(
  set -eu
  cd backend
  dc() { docker compose -p brainspace-ci-local --env-file .env.db "$@"; }
  dc up -d --wait --wait-timeout 120 postgres-test
  dc port postgres-test 5432 | grep -Fx '127.0.0.1:5434'
  dc exec -T postgres-test psql -U brainspace_migrator -d brainspace_test -Atc \
    "SELECT current_database(), current_user, current_setting('server_version_num')::int/10000, count(*) FROM pg_tables WHERE schemaname='public'" | grep -Fx 'brainspace_test|brainspace_migrator|17|0'
  set -a
  source ./.env.test-db
  set +a
  [[ $NODE_ENV == test && $DATABASE_URL == postgresql://brainspace_app:*@127.0.0.1:5434/brainspace_test ]]
  [[ $MIGRATION_DATABASE_URL == postgresql://brainspace_migrator:*@127.0.0.1:5434/brainspace_test ]]
  npm run db:generate
  npm run db:deploy
  npm run db:grant-local
  ALLOW_DEMO_SEED=1 DEMO_PASSWORD="$(node -p "require('node:crypto').randomBytes(20).toString('hex')")" npm run db:seed
  npm run db:verify
  unset MIGRATION_DATABASE_URL
  for suite in account instructor-application course learning-path library document-processing \
    embedding tutor flashcard quiz analytics ai notes
  do
    BRAINSPACE_RUN_DB_TESTS=1 npm run test -- "tests/$suite.integration.test.ts"
  done
)
```

Xem [Testing Guide](docs/development/TESTING_GUIDE.md) cho các ca bổ sung, E2E và cách phân biệt SKIPPED với PASS.

Hai runner hồi quy M2 có preflight gắn với branch milestone lịch sử `milestone/m2-core-crud`. Trên các branch phát triển khác, dùng package scripts như trên. Ghi kết quả thực tế theo suite và phân biệt skipped, not run và pass. Các luồng browser, SMTP thật và bằng chứng CI được hướng dẫn riêng. [Testing Guide](docs/development/TESTING_GUIDE.md) · [M2-A runner](scripts/m2a_regression.py) · [M2-B runner](scripts/m2b_regression.py)

## 6. Production

Backend có script `npm run build` và `npm start`. Frontend dùng `npm run build` với API URL lúc build. Khi có môi trường triển khai được duyệt, cấu hình HTTPS, exact CORS origins, hosting SPA có fallback cho route con, và xác minh topology phù hợp refresh cookie. Chuẩn bị PostgreSQL hỗ trợ pgvector, role migration riêng, SMTP xác thực và storage root private bền vững. Migration production là bước vận hành riêng sau review và xác minh backup. Demo seed và local grants dành cho local. CI hiện chạy build/test và kiểm tra DB test cô lập. [Backend scripts](backend/package.json) · [System Overview](docs/architecture/SYSTEM_OVERVIEW.md) · [Technical Debt](docs/quality/TECHNICAL_DEBT.md)

## 7. GitHub Flow và Pull Request

1. Kiểm tra branch, HEAD và working tree. Tạo branch task từ `main` theo quy ước nhóm. Đọc yêu cầu, tiêu chí nghiệm thu và [AGENTS.md](AGENTS.md) trước khi thay đổi.
2. Chạy kiểm tra phù hợp với phạm vi. Khi sửa contract, cập nhật source, tests và tài liệu tương ứng. Khi chỉ sửa tài liệu, kiểm liên kết, tham chiếu và `git diff --check`.
3. PR nhắm vào `main`, liên kết Issue và ghi phạm vi, ảnh hưởng đối với API/DB nếu có, lệnh đã chạy và kết quả. Theo dõi CI và lấy ít nhất một approval độc lập theo GitHub Flow của nhóm. Người được giao thực hiện merge theo quy ước nhóm. [Git Workflow](docs/development/GIT_WORKFLOW.md) · [PR template](.github/pull_request_template.md) · [Testing Guide](docs/development/TESTING_GUIDE.md)
