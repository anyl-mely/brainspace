# BrainSpace — Hướng dẫn triển khai

**Phiên bản:** 0.2 | **Trạng thái:** M1 Foundation đang triển khai | **Mục tiêu:** 1.0

Frontend Foundation đã có mã nguồn, package scripts,
routing, layout, API client, route guard skeleton
và automated tests.

Xem [Frontend README](frontend/README.md) để biết cách
cài đặt, chạy và kiểm thử.

Backend, Database, Authentication thực tế và các module
nghiệp vụ vẫn đang được triển khai theo kế hoạch.

## 1. Kiến trúc và quyết định công nghệ

```mermaid
flowchart TD
    U[Browser: Student / Instructor / Admin] --> FE[React + TypeScript + Vite]
    FE -->|HTTPS REST JSON| BE[Express modular monolith]
    BE --> DB[(PostgreSQL + pgvector)]
    BE --> ST[Private object storage]
    BE --> AI[LLM and embedding provider]
```

| Thành phần | Lựa chọn nền tảng đề xuất | Lý do |
|---|---|---|
| Frontend | React, TypeScript, Vite, React Router, Tailwind CSS | Component, SPA, responsive |
| Data/forms | TanStack Query, React Hook Form, Zod | Server state, validation |
| Backend | Node LTS, Express, TypeScript, Prisma | REST, phân module, migrations |
| Auth | JWT access token ngắn hạn + server-side session/refresh token | Logout/revocation có hiệu lực |
| Database | PostgreSQL, pgvector | Quan hệ nghiệp vụ + vector retrieval |
| AI | Một provider hỗ trợ LLM và embedding; adapter chung | Kiểm soát chi phí và đổi provider |
| Storage | S3-compatible hoặc Supabase private bucket | File bền vững sau deploy |
| Testing | Vitest, Supertest, manual E2E (Playwright nếu đủ thời gian) | Test logic, API, UI |
| Deployment | Vercel frontend, Render backend, Supabase hoặc dịch vụ tương đương | Public demo, ít hạ tầng |

Chốt Node/package manager/version ở Sprint 0; commit lockfiles, khai báo engines và version runtime. Chọn provider sau khi thử nghiệm hạn mức, giá, quyền xử lý dữ liệu, embedding dimension và hỗ trợ pgvector. Không chọn microservices, Kubernetes, Redis hay graph DB nếu chưa cần. Kiểm tra tài liệu chính thức theo phiên bản thực tế, đặc biệt cách Prisma kết nối và sử dụng vector SQL.

## 2. Foundation – triển khai theo thứ tự

1. Chọn và thực hiện các Issue M1 đã có trong
   [Project Roadmap](docs/project-management/PROJECT_ROADMAP.md),
   tạo branch từ main, thống nhất API contract và ERD;
   kiểm tra Git identity và quyền của cả hai collaborator.
   Tuân thủ dependencies, Acceptance Criteria và Definition of Done
   của từng Issue.

2. Chuẩn hóa môi trường phát triển:
   - Git và Visual Studio Code.
   - Node.js 24.23.0 LTS.
   - npm 11.21.3.
   - Khuyến nghị sử dụng fnm để quản lý phiên bản Node.js.
   - Phiên bản Node.js được khai báo trong `.node-version`
     tại thư mục gốc repository.
   - Khai báo `engines` và `packageManager` trong `package.json`.
   - Sử dụng `npm ci` và commit package-lock.json để tái tạo
     dependency tree nhất quán giữa các môi trường.
   - Kiểm tra môi trường bằng `git --version`,
     `node --version` và `npm --version`.

   Bộ phiên bản Node.js/npm trên đã được kiểm chứng với Frontend
   và được đề xuất sử dụng chung cho Backend và CI/CD.
   Khả năng tương thích với Prisma và các dependencies Backend
   cần được xác minh khi triển khai Issue tương ứng.

3. Frontend Foundation — Issue #6 (S0-05):

   Đã triển khai phần Frontend Foundation độc lập
   trong phạm vi Issue #6, bao gồm:

   - React, TypeScript và Vite.
   - Feature-based Architecture.
   - Tailwind CSS.
   - React Router và nested routes.
   - PublicLayout, LearnerLayout, InstructorLayout,
     AdminLayout và ProfileLayout.
   - TanStack Query và Application Providers.
   - React Hook Form, Zod và Hook Form Resolvers
     đã được cài đặt để sử dụng trong các module nghiệp vụ.
   - API Client sử dụng Fetch API, hỗ trợ JSON, FormData,
     AbortSignal, HTTP error handling và runtime validation.
   - Authentication Context, ProtectedRoute, GuestOnlyRoute
     và Role-based Access Control (RBAC) skeleton.
   - Development Health Check.
   - ESLint, Prettier và Vitest.
   - Package scripts và package-lock.json.
   - Quality Gate thông qua `npm run check`.
   - Bảo toàn `.env.example`, không commit file `.env`.

   Kết quả kiểm thử local đã ghi nhận:
   Prettier, ESLint, TypeScript, 50 automated tests
   và production build đều PASS.

   AuthProvider hiện áp dụng nguyên tắc fail-closed.
   Chưa triển khai session, JWT, refresh token hoặc đăng nhập thật.
   Không sử dụng tài khoản giả để vượt qua Route Guard
   trong mã nguồn ứng dụng.

   Các màn hình hiện tại là Foundation placeholders,
   chưa phải các module nghiệp vụ hoàn chỉnh.

   Xem [Frontend README](frontend/README.md)
   để biết cách cài đặt, chạy và kiểm thử.

   Việc nghiệm thu đầy đủ Issue #6 còn phụ thuộc vào API Contract
   tại Issue #4 và kiểm thử kết nối Backend Health API từ Issue #7.
   Pull Request bàn giao Frontend độc lập có thể được merge
   sau khi kiểm thử và review đạt yêu cầu;
   chưa đóng Issue #6 khi các tiêu chí còn lại chưa hoàn thành.

4. Backend Foundation — Issue #7 (S0-06):

   Trong `backend/` chạy `npm init -y`, cài Express,
   TypeScript, validation, ORM và middleware
   theo phiên bản đã thống nhất.

   Các đầu ra cần triển khai:

   - Kiến trúc Modular Monolith.
   - `src/app.ts`: khởi tạo và export Express Application,
     không trực tiếp gọi listen.
   - `src/server.ts`: khởi động HTTP Server.
   - Environment Variables và startup validation.
   - Router, Controller, Service và Repository.
   - Centralized Error Handling.
   - Request ID và logging.
   - CORS và request body limits.
   - Public Health Check endpoint `/api/v1/health`.
   - Package scripts: dev, build, start, lint,
     typecheck và test.
   - Kiểm thử API bằng Vitest và Supertest.
   - Commit package.json và package-lock.json.

   Giữ nguyên API base path `/api/v1` và thống nhất
   request/response DTO theo API Specification.

   Không trả secret, thông tin xác thực hoặc stack trace
   trong response công khai.

5. Database Foundation — Issue #9 (S0-07):

   Tích hợp PostgreSQL, Prisma ORM và pgvector
   theo phiên bản đã được kiểm chứng.

   Các đầu ra cần triển khai:

   - Database schema theo ERD đã thống nhất tại Issue #3.
   - Migration đầu tiên.
   - Primary Key, Foreign Key, Unique Constraints và Index.
   - pgvector extension và embedding dimension
     phù hợp với provider được xác nhận tại Issue #8.
   - Database role với quyền tối thiểu cần thiết.
   - Database development và testing độc lập.
   - Seed dữ liệu demo không chứa thông tin nhạy cảm.
   - Hướng dẫn migration, seed và kết nối Backend.

   Tạo extension vector thông qua migration đã review;
   nếu cloud provider yêu cầu bật extension trước
   thì ghi rõ trong tài liệu.

   Không sử dụng database production để phát triển
   hoặc kiểm thử.

   Không reset database dùng chung hoặc thực hiện
   destructive migration khi chưa có phương án an toàn.

6. Authentication Skeleton và Frontend–Backend Integration:

   Đấu nối Frontend với Backend thông qua
   `GET /api/v1/health`, API Base URL và CORS.

   Kiểm chứng:

   - Backend khởi động thành công.
   - Health API trả HTTP 200 và response hợp lệ.
   - Frontend nhận và xử lý response thực tế.
   - API Client kiểm chứng response bằng Zod.
   - CORS chỉ cho phép origin phù hợp.
   - Không tiết lộ secret qua Health API.
   - Xử lý đúng lỗi HTTP và lỗi kết nối.

   Triển khai Authentication Skeleton tại Issue #10:

   - User và Session Contract.
   - Authentication Middleware.
   - Authorization Middleware.
   - Role-based Access Control.
   - Tích hợp với Authentication Context
     và Route Guard Skeleton của Frontend.
   - Kiểm thử các trường hợp HTTP 401 và HTTP 403.
   - Không lấy identity hoặc role đáng tin cậy
     từ dữ liệu do client tự gửi.

   Authentication Skeleton không được xem là
   hệ thống Authentication hoàn chỉnh.

   Kiểm tra khả năng cài đặt từ lockfile, chạy ứng dụng
   trên bản clone sạch và ghi nhận kết quả thực tế
   trước khi nghiệm thu M1 Foundation.

7. CI Pipeline và Deployment Smoke Test:

   Triển khai GitHub Actions tại Issue #11
   khi Frontend và Backend đã có package scripts ổn định.

   CI cần thực hiện:

   - Cấu hình đúng phiên bản Node.js và npm.
   - Cài dependencies bằng `npm ci`.
   - Formatting check nếu package scripts hỗ trợ.
   - ESLint.
   - TypeScript Typecheck.
   - Automated Testing.
   - Production Build.

   Frontend đã cung cấp `npm run check` để chạy toàn bộ
   Quality Gate, có thể tái sử dụng trong CI.

   Sử dụng database kiểm thử riêng khi cần.
   Không cấp production secrets cho Pull Request
   không đáng tin cậy.

   Chỉ bật required status checks trong Branch Protection
   sau khi workflow chạy thành công trên Pull Request
   và xác định đúng tên check.

   Thực hiện Deployment Smoke Test tại Issue #12:

   - Frontend: Vercel.
   - Backend: Render.
   - Database: Supabase PostgreSQL hoặc dịch vụ tương đương.
   - Kiểm tra public URL và HTTPS.
   - Kiểm tra Health API.
   - Kiểm tra CORS và Environment Variables.
   - Kiểm tra khả năng reload nested routes.
   - Kiểm tra kết nối Database nếu đã tích hợp.
   - Ghi nhận kết quả và giới hạn của môi trường triển khai.

   Các nền tảng deployment trên là lựa chọn dự kiến,
   cần được xác nhận bằng kết quả triển khai thực tế.

   Deployment Smoke Test chỉ nhằm kiểm chứng Foundation,
   không được xem là bản phát hành BrainSpace 1.0.


## 3. Môi trường và cách chạy trên máy cá nhân

### 3.1. Yêu cầu môi trường

| Công cụ | Phiên bản / yêu cầu |
| --- | --- |
| Git | Phiên bản ổn định |
| Node.js | 24.23.0 LTS |
| npm | 11.21.3 |
| Visual Studio Code | Phiên bản ổn định |
| fnm | Khuyến nghị sử dụng |
| PostgreSQL | Chốt tại Database Foundation |
| Prisma ORM | Chốt tại Backend / Database Foundation |
| pgvector | Chốt tại Database Foundation |

Kiểm tra môi trường:

```bash
git --version
node --version
npm --version
code --version
```

Nếu sử dụng fnm, cài đặt và chuyển sang phiên bản Node.js
đã thống nhất:

```bash
fnm install 24.23.0
fnm use 24.23.0
```

Khi đang ở thư mục gốc repository và fnm đã được cấu hình,
có thể sử dụng:

```bash
fnm use
```

fnm sẽ đọc phiên bản Node.js từ file `.node-version`.

Kiểm tra lại:

```bash
node --version
npm --version
```

Kết quả mong đợi:

```text
v24.23.0
11.21.3
```

### 3.2. Environment Variables

Repository cung cấp hai file cấu hình mẫu:

- `frontend/.env.example`
- `backend/.env.example`

Copy sang `.env` tại từng thư mục tương ứng khi chuẩn bị
môi trường chạy ứng dụng.

Không đưa file `.env`, credentials, access token,
API key hoặc thông tin nhạy cảm lên Git.

#### Frontend

| Biến | Giá trị development |
| --- | --- |
| VITE_API_BASE_URL | http://localhost:3000/api/v1 |

Các biến có tiền tố `VITE_*` có thể xuất hiện
trong bundle Frontend và được người dùng đọc.

Chỉ lưu cấu hình công khai trong Frontend.

Không lưu:

- JWT Secret.
- Database credentials.
- LLM API Key.
- Storage Secret Key.
- Refresh token hoặc thông tin xác thực riêng tư.

#### Backend

Backend sử dụng `.env.example` để mô tả
các biến môi trường cần thiết.

Các giá trị thực tế phải được thiết lập cục bộ
hoặc trên môi trường deployment tương ứng.

Backend cần kiểm tra các biến bắt buộc khi khởi động.

Không sử dụng production credentials
trong môi trường development hoặc testing.

### 3.3. Khởi chạy Frontend — Đã triển khai

Frontend Foundation đã có mã nguồn,
package scripts và package-lock.json.

Hướng dẫn dưới đây sử dụng Git Bash
và được thực hiện từ thư mục gốc repository.

```bash
cd frontend

node --version
npm --version

npm ci

cp -n .env.example .env

npm run dev
```

Địa chỉ development dự kiến:

```text
http://localhost:5173
```

Xác nhận port thực tế theo log của Vite.

Lệnh `npm ci` sử dụng package-lock.json
để cài đặt dependencies nhất quán.

Không cần chạy lại `npm create vite`
khi clone hoặc tiếp tục phát triển dự án.

Frontend có thể chạy độc lập khi Backend chưa sẵn sàng.

Trong trường hợp đó, công cụ Development Health Check
có thể hiển thị `NETWORK_ERROR`.

Đây là trạng thái lỗi kết nối dự kiến,
không phải kết quả tích hợp Backend thành công.

Xem [Frontend README](frontend/README.md)
để biết chi tiết về kiến trúc, Routing,
API Client và Authentication Guard.

Khả năng cài đặt từ bản clone sạch của thành viên khác
vẫn cần được kiểm chứng khi bàn giao Foundation.

### 3.4. Kiểm tra chất lượng Frontend

Thực hiện tại thư mục `frontend/`.

```bash
npm run format
npm run check
```

Script `npm run check` thực hiện tuần tự:

1. Prettier Format Check.
2. ESLint.
3. TypeScript Typecheck.
4. Vitest Automated Tests.
5. Vite Production Build.

Nếu một bước thất bại, Quality Gate dừng lại.

Có thể chạy riêng từng công cụ:

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test
npm run build
```

Kiểm tra các lỗ hổng dependencies đã biết:

```bash
npm audit
```

Không tự động sử dụng `npm audit fix --force`
khi chưa đánh giá ảnh hưởng đến dependency tree.

Kết quả kiểm thử phải được ghi nhận theo thực tế
tại Issue hoặc Pull Request tương ứng.

### 3.5. Production Preview — Frontend

Để kiểm tra bản build trên máy cá nhân:

```bash
npm run build

npm run preview -- --port 4173 --strictPort
```

Truy cập:

```text
http://localhost:4173
```

Production Preview được sử dụng để kiểm tra:

- Production Build.
- Routing và nested routes.
- Layout và Responsive UI.
- Authentication Guard.
- Các lỗi JavaScript ngoài dự kiến.
- Development Diagnostic không xuất hiện
  trong môi trường production.

Production Preview không thay thế
kiểm thử deployment thực tế trên Vercel.

### 3.6. Khởi chạy Backend — Kế hoạch triển khai

Backend sẽ được triển khai tại Issue #7,
Database Foundation tại Issue #9.

Các lệnh dưới đây mô tả quy trình dự kiến
sau khi package scripts, dependencies,
migration và seed đã được triển khai.

Chưa thực hiện các lệnh Backend chưa tồn tại
trong repository.

```bash
# Terminal 1 (from repository root)

cd backend

npm ci

cp -n .env.example .env

# Fill development environment variables first.

# Proposed database scripts:
# npm run db:migrate
# npm run db:seed

npm run dev
```

Địa chỉ Backend dự kiến:

```text
http://localhost:3000
```

Các package scripts và Environment Variables
sẽ được cập nhật theo kết quả triển khai Backend thực tế.

### 3.7. Khởi chạy Frontend và Backend đồng thời

Sau khi Backend Foundation sẵn sàng,
sử dụng hai terminal độc lập.

Terminal 1 — Backend:

```bash
cd backend
npm run dev
```

Terminal 2 — Frontend:

```bash
cd frontend
npm run dev
```

| Thành phần | Địa chỉ dự kiến |
| --- | --- |
| Frontend | http://localhost:5173 |
| Backend | http://localhost:3000 |
| REST API | http://localhost:3000/api/v1 |
| Health API | http://localhost:3000/api/v1/health |

Kiểm tra Backend Health API:

```bash
curl -i http://localhost:3000/api/v1/health
```

Sau đó truy cập Frontend và sử dụng
Development Health Check để kiểm chứng:

- Kết nối HTTP giữa Frontend và Backend.
- HTTP Status Code.
- API Response Envelope.
- Runtime Validation.
- CORS.
- Network Error Handling.

Chỉ ghi nhận Frontend–Backend Integration PASS
sau khi nhận được response hợp lệ
từ Backend thực tế.

### 3.8. Database Migration và Seed

Các package scripts dự kiến:

| Script | Mục đích |
| --- | --- |
| npm run db:migrate | Migration trong development |
| npm run db:deploy | Áp dụng migration đã review khi triển khai |
| npm run db:seed | Khởi tạo dữ liệu demo |

Các script này chưa phải lệnh đã triển khai
tại thời điểm bàn giao Frontend Foundation.

Migration development và production
phải sử dụng quy trình riêng phù hợp.

Không sửa migration đã được áp dụng
trên database dùng chung.

Seed phải có khả năng chạy lại an toàn,
không chứa dữ liệu cá nhân hoặc mật khẩu thật.

Không thực hiện destructive migration
hoặc reset database dùng chung.

Chỉ cập nhật hướng dẫn chạy Backend,
migration và seed thành hướng dẫn chính thức
sau khi các scripts đã được triển khai,
kiểm thử và commit vào repository.
## 4. Cấu trúc mã nguồn dự kiến

```text
frontend/src/
  app/router/  app/providers/
  layouts/  components/ui/  components/common/
  features/auth/  features/learning-path/  features/course/
  features/library/  features/tutor/  features/quiz/
  features/flashcards/  features/analytics/  features/admin/
  lib/  hooks/  types/  main.tsx
backend/src/
  config/  database/  middlewares/  shared/
  modules/auth/  modules/user/  modules/learning-path/
  modules/course/  modules/document/  modules/note/
  modules/ai-tutor/  modules/quiz/  modules/flashcard/
  modules/analytics/  modules/admin/
  integrations/ai/  integrations/storage/
  app.ts  server.ts
backend/prisma/   # schema, migrations, seed (planned)
```

Backend module gồm routes → controller → service → repository/ORM. Controller parse request/response; service xử lý nghiệp vụ/authorization/transaction; repository data access; schema validate inputs. Không đưa tất cả logic vào routes. FE feature tổ chức page/component/hooks/API client; TanStack Query quản lý cache, invalidate khi mutation thành công. Không hard-code kết quả backend.

## 5. Xác thực, kiểm tra dữ liệu và xử lý lỗi

- bcrypt với cost đo phù hợp môi trường, validate tối đa 72 byte UTF-8. Access JWT ngắn hạn, verify signature/expiry/issuer/audience; lưu session ID, kiểm tra session còn hiệu lực và user active trên request protected. Refresh token opaque random lưu hash trong DB, rotate, revoke khi logout/change password/lock. Không lưu JWT secret/refresh token plaintext trong DB.
- Đề xuất access token giữ trong memory, refresh cookie HttpOnly/Secure production; chọn SameSite, CORS credentials, CSRF/Origin checks theo hosting thực tế. Nếu cross-site cookie không ổn, ưu tiên reverse proxy/same-site deployment. Không dùng wildcard CORS với credentials. Không lưu token trong localStorage nếu có thể tránh.
- Middleware authenticate → authorize role → resource ownership; kiểm tra lại trong service khi mutation; lấy userId từ verified session, không từ input. Không dùng route guard FE thay cho security BE.
- Zod validate body/query/params, whitelist patch fields; DB constraints là tầng cuối. Central error handler trả code/message/details/requestId (xem API spec), không lộ stack/log secrets. Rate limit login/upload/AI, giới hạn request body.

## 6. Thứ tự triển khai các module

| Step | Domain | Output / integration |
|---|---|---|
| A | Auth & platform | Session, roles, admin, guarded layout; mọi module dùng user context |
| B | Path, Course, Library | CRUD/list/detail/search/filter, topic IDs, document metadata; tối thiểu 3 business entities |
| C | File processing + AI | Upload/extract/chunk/embed, retrieval có quyền, tutor và shared AIService |
| D | Quiz/Flashcard | Draft generation, confirm, snapshot scoring, reviews/due date |
| E | Analytics | Aggregate từ DB, topic accuracy, review recommendation |
| F | Integration | Smoke E2E, privacy tests, deployment, docs |

Có thể làm song song B/C với mock contract ở dev/test; trước release tất cả FE nghiệp vụ gọi REST API thật. Course chỉ dùng text/Markdown/video URL, free enrollment, moderation; ưu tiên hoàn thành loop document → AI → quiz → recommendation trước phần trang admin nâng cao.

## 7. Luồng xử lý RAG và hợp đồng tích hợp AI

```mermaid
flowchart LR
    D[PDF/TXT] --> X[Extract text + page metadata]
    X --> C[Chunk with stable IDs]
    C --> E[Embedding provider]
    E --> V[(pgvector)]
    Q[User question] --> QE[Query embedding]
    QE --> R[Retrieve authorized chunks]
    V --> R
    R --> L[LLM + bounded context]
    L --> O[Validate answer citations]
```

- Upload: validate MIME/signature/size, lưu object với generated key, tạo metadata, processing state. Parse PDF text/TXT, cap page/char/chunk count. Chia chunk thử nghiệm khoảng 500–800 tokens, overlap 80–100; điều chỉnh bằng evaluation. Lưu page/offset khi có, không gán trang giả cho TXT. Không OCR trong MVP.
- Embedding: chọn dimension theo model, lưu model/version; không mix vectors khác model. Thực hiện query tham số hóa và filter `owner_id` + `document_id` + READY trước retrieval; nếu Prisma không hỗ trợ vector trực tiếp dùng reviewed parameterized SQL/migration. Top-k đề xuất 4–6, calibrate relevance bằng bộ test; không xem similarity là độ tin cậy tuyệt đối.
- Processing: một worker/queue đơn giản hoặc synchronous có giới hạn và timeout cho bản đầu; không chạy job fire-and-forget trong process dễ bị restart mà không có retry/recovery. Trạng thái FAILED, retry idempotent, cleanup chunk cũ khi reprocess. Không lưu raw file lên disk tạm lâu dài.
- Answer: context là dữ liệu không tin cậy; tách instruction hệ thống, không thực thi câu lệnh trong tài liệu. Output `answer`, `citations` chứa chunk ID được server kiểm tra thuộc tập retrieval. Nếu không đủ căn cứ thì báo rõ; không chế tạo nguồn. Giới hạn lịch sử chat và context.
- Generation: Path, Quiz, Flashcard gọi chung AIService, yêu cầu structured output, validate schema, topic ID, số phần tử, đáp án/citation; preview trước lưu, transaction khi confirm. Lỗi parse không ghi dữ liệu nửa chừng; retry có giới hạn.
- Quota: ghi usage (user, operation, timestamp, token counts nếu provider trả, status); reserve quota atomically trước request, cap tokens, timeout, retry backoff có giới hạn. Không log prompt/raw personal document mặc định. API key chỉ server. Thông báo cho user dữ liệu được gửi provider; không upload tài liệu nhạy cảm khi chưa có quyền/đồng ý.

## 8. Logic nghiệp vụ theo quy tắc xác định

- Quiz attempt snapshot lưu câu hỏi/options/đáp án server-only; khi submit validate mỗi question thuộc snapshot, chấm trong transaction, khóa/unique idempotency ngăn double submit. Không đưa correct answer vào player response. Kết quả đã nộp bất biến.
- Flashcard review transaction: khóa card, kiểm tra client review key unique, lưu history, cập nhật due_at UTC; Again cuối phiên hoặc 10 phút, Hard 1 ngày, Good 3 ngày, Easy 7 ngày. UI dùng local timezone để hiển thị.
- Analytics query theo owner, khoảng thời gian; accuracy có sample size và null khi không có mẫu; topic liên kết bằng ID. Dashboard recommendation rule-based: ưu tiên due card, topic thấp có >=5 mẫu, tài liệu/quiz cùng topic. AI chỉ diễn giải nếu cần.
- Course moderation và archive theo FSM ở Functional Spec; transaction đảm bảo transition hợp lệ. Enrollment unique. Không hard delete course có người học.

## 9. Kiểm thử và triển khai môi trường

Xem [Testing Guide](docs/development/TESTING_GUIDE.md). Trước khi deploy: build FE/BE, test API auth/owner, kiểm tra migration trên staging, seed demo dữ liệu hợp lệ, giới hạn AI và storage. Cấu hình env riêng trên host, HTTPS, CORS đúng origin, health checks, SPA fallback cho React Router, DB connection pool, backup/restore. Không public bucket. Không cho demo admin quyền quản trị production; dùng tài khoản demo giới hạn hoặc demo role qua môi trường test riêng.

Deployment dự kiến FE Vercel + BE Render + DB/storage cloud; kiểm tra runtime, plan/cold start, storage persistence, database region và quota trước quyết định. Chỉ chạy migration production khi đã review, backup và có kế hoạch rollback. Không chạy seed phá dữ liệu. Sau deploy kiểm tra register/login/logout, library upload, AI tutor, quiz, analytics, mobile, direct route reload. Thêm live URL và hướng dẫn đã kiểm chứng vào README.

## 10. Tài liệu và bàn giao

Mỗi PR sửa nghiệp vụ/API/schema phải cập nhật tài liệu liên quan. [API](docs/design/API_SPECIFICATION.md) và [DB](docs/design/DATABASE_DESIGN.md) là draft contract, chuyển thành OpenAPI/schema/migrations thực khi code. [Roadmap](docs/project-management/PROJECT_ROADMAP.md) quản lý milestone, GitHub Issues là nguồn trạng thái task. Starter kit chưa có workflow CI hoạt động vì chưa có package scripts. Tạo CI sau khi scaffold #6/#7 và các script đã sẵn sàng; hoàn thành ở #11 trong M1. Không phát hành tag v1.0.0 cho tài liệu khởi tạo. Khi hoàn thành, bàn giao README chạy được, spec/guide, schema/ERD, env templates, source/commits, demo public, slide 3–5 trang và mỗi thành viên trình bày phần mình làm.

## Tài liệu tham khảo khi triển khai

- [React](https://react.dev/learn) · [Vite](https://vite.dev/guide/) · [Express](https://expressjs.com/)
- [Prisma](https://www.prisma.io/docs) · [pgvector](https://github.com/pgvector/pgvector)
- [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/) · [GitHub Actions](https://docs.github.com/en/actions)
