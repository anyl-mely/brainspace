# BrainSpace — Frontend

Frontend của nền tảng học tập cá nhân có hỗ trợ AI BrainSpace 1.0.

## 1. Trạng thái triển khai

M1 Foundation — Issue #6.

Đã xây dựng nền tảng Frontend, bao gồm:

- Feature-based Architecture.
- Public và Protected Routes.
- Layout theo nhóm người dùng.
- Authentication Context và Role-based Access Control.
- API Client sử dụng Fetch API.
- Runtime Response Validation sử dụng Zod.
- Server State Management sử dụng TanStack Query.
- Development Health Check.
- ESLint, Prettier và Automated Testing.

Các màn hình hiện tại là Foundation placeholders.
Chưa triển khai Authentication thực tế và các module nghiệp vụ.
Kết nối Backend thực tế đang chờ Issue #4 và #7.

## 2. Technology Stack

| Công nghệ       | Phiên bản |
| --------------- | --------- |
| Node.js         | 24.23.0   |
| npm             | 11.21.3   |
| React           | 19.3.1    |
| TypeScript      | 6.0.3     |
| Vite            | 8.4.1     |
| React Router    | 8.5.3     |
| Tailwind CSS    | 4.3.5     |
| TanStack Query  | 5.108.6   |
| React Hook Form | 7.93.0    |
| Zod             | 4.6.7     |
| ESLint          | 10.16.0   |
| Prettier        | 3.10.2    |
| Vitest          | 5.1.2     |

Các phiên bản trên là phiên bản đã cài đặt và kiểm thử
ở Foundation. Sử dụng package-lock.json và npm ci
để tái tạo dependency tree.

## 3. Yêu cầu môi trường

- Git.
- Node.js 24.23.0.
- npm 11.21.3.
- VS Code hoặc IDE tương đương.
- Khuyến nghị sử dụng fnm để quản lý phiên bản Node.js.

Phiên bản Node.js được khai báo tại `.node-version`
ở thư mục gốc repository.

## 4. Hướng dẫn cài đặt

Từ thư mục gốc repository:

```bash
cd frontend
node --version
npm --version
npm ci
cp -n .env.example .env
npm run dev
```

Truy cập http://localhost:5173.

## 5. Environment Variables

| Biến              | Giá trị development          |
| ----------------- | ---------------------------- |
| VITE_API_BASE_URL | http://localhost:3000/api/v1 |

- `.env.example` là file cấu hình mẫu.
- `.env` được Git ignore.
- Các biến VITE_* chỉ chứa cấu hình công khai.
- Không lưu API key, JWT secret hoặc database credentials
  trong Frontend.
- Khi deploy, cấu hình API URL phù hợp trước khi build.

## 6. Project Structure

```text
frontend/
├── public/
├── src/
│   ├── app/
│   │   ├── providers/
│   │   ├── router/
│   │   └── App.tsx
│   ├── components/
│   │   └── common/
│   ├── features/
│   │   └── auth/
│   ├── layouts/
│   ├── lib/
│   │   ├── api/
│   │   └── env.ts
│   ├── index.css
│   └── main.tsx
├── .env.example
├── .prettierignore
├── .prettierrc.json
├── eslint.config.js
├── package.json
├── package-lock.json
├── vite.config.ts
└── README.md
```

Các thư mục nghiệp vụ khác được bổ sung
khi thực hiện Issue tương ứng.

## 7. Routing và Authorization

| Route              | Phạm vi truy cập    |
| ------------------ | ------------------- |
| /courses           | Public              |
| /courses/:courseId | Public              |
| /login             | Guest               |
| /register          | Guest               |
| /app/*             | STUDENT, INSTRUCTOR |
| /instructor/*      | INSTRUCTOR          |
| /admin/*           | ADMIN               |
| /profile           | Authenticated users |
| /forbidden         | Access denied page  |

AuthProvider hiện áp dụng fail-closed.
Protected routes yêu cầu đăng nhập và kiểm tra role.

Không có tài khoản hoặc phiên đăng nhập giả
trong mã nguồn ứng dụng.

Frontend Route Guard không thay thế authentication,
authorization và ownership validation tại Backend.

## 8. API Client

API Client được đặt tại `src/lib/api/`.

Các trách nhiệm chính:

- Đọc và kiểm tra API Base URL.
- Gửi HTTP request bằng Fetch API.
- Hỗ trợ JSON và multipart FormData.
- Xử lý success response, error response và HTTP 204.
- Chuẩn hóa lỗi bằng ApiError.
- Kiểm tra response bằng Zod.
- Hỗ trợ AbortSignal.
- Không tự động retry mutation.
- Chưa triển khai refresh token tự động.

Health Check sử dụng GET /api/v1/health.

Công cụ Backend connection chỉ xuất hiện
trong môi trường development.

## 9. Available Scripts

| Script               | Mục đích                      |
| -------------------- | ----------------------------- |
| npm run dev          | Khởi động development server  |
| npm run build        | Typecheck và production build |
| npm run preview      | Kiểm tra production build     |
| npm run lint         | Kiểm tra ESLint               |
| npm run typecheck    | Kiểm tra TypeScript           |
| npm run test         | Chạy automated tests          |
| npm run test:watch   | Chạy test ở watch mode        |
| npm run format       | Định dạng mã nguồn            |
| npm run format:check | Kiểm tra định dạng            |
| npm run check        | Chạy toàn bộ Quality Gate     |

Trước khi tạo Pull Request:

```bash
npm run format
npm run check
npm audit
```

## 10. Testing

Bộ kiểm thử Foundation:

| Test suite                       | Test cases |
| -------------------------------- | ---------: |
| API Client                       |          6 |
| API Client Contract              |          5 |
| QueryClient                      |          8 |
| Authentication Guard and Routing |         31 |
| Total                            |         50 |

Các test API sử dụng mock Fetch.
Trạng thái authenticated trong routing tests
chỉ được mô phỏng trong môi trường kiểm thử.

Kết quả mock test không thay thế kiểm thử
Frontend - Backend thực tế.

## 11. Production Preview

```bash
npm run build
npm run preview -- --port 4173 --strictPort
```

Truy cập http://localhost:4173.

Production Preview không phải public deployment.

## 12. Tài liệu liên quan

- [Documentation Index](../docs/README.md)
- [Functional Specification](../FUNCTIONAL_SPECIFICATION.md)
- [Implementation Guide](../IMPLEMENTATION_GUIDE.md)
- [UI Design](../docs/design/UI_DESIGN.md)
- [API Specification](../docs/design/API_SPECIFICATION.md)
- [Coding Conventions](../docs/development/CODING_CONVENTIONS.md)
- [Testing Guide](../docs/development/TESTING_GUIDE.md)
- [Git Workflow](../docs/development/GIT_WORKFLOW.md)
