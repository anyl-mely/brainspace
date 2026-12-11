# BrainSpace — Frontend

Frontend ở checkpoint M1–M2 (`1cd243d`) là React SPA dùng TypeScript, Vite, React Router Data Router, TanStack Query, Tailwind CSS và Zod. Ứng dụng đã có các luồng Account, Course và Admin dùng REST API của Backend.

## Kiến trúc Frontend

[AppProviders](src/app/providers/AppProviders.tsx) lắp TanStack Query và AuthProvider. [AppRouter](src/app/router/AppRouter.tsx) tạo browser Data Router từ cây route dùng chung. Public và workspace layouts cung cấp điều hướng theo vai trò.

| Vị trí                                                               | Trách nhiệm                                                              |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [features/auth](src/features/auth)                                   | Trạng thái xác thực, khôi phục phiên, AccountContext và role policy      |
| [features/account](src/features/account)                             | Đăng ký, OTP, đăng nhập, khôi phục mật khẩu, Profile và Admin tài khoản  |
| [features/course](src/features/course)                               | Catalog, soạn khóa học, ghi danh, màn hình học và kiểm duyệt             |
| [layouts](src/layouts) và [components/layout](src/components/layout) | Public layout, learner/instructor/admin workspace, Profile và điều hướng |
| [lib/api](src/lib/api) và [components/ui](src/components/ui)         | Fetch client, parse hợp đồng API và UI primitives dùng chung             |

## Chức năng đã triển khai

- **Account và Authentication:** Đăng ký và khôi phục mật khẩu qua OTP, đăng nhập/đăng xuất, đổi mật khẩu, cập nhật hồ sơ và avatar. AuthProvider giữ access token trong memory và khôi phục phiên qua refresh cookie. AccountContext thêm Bearer vào request cần xác thực. [Account pages](src/features/account/AccountPages.tsx) · [OTP pages](src/features/account/EmailPages.tsx) · [AuthProvider](src/features/auth/AuthProvider.tsx)
- **Course Management:** Xem catalog và chi tiết công khai. Learner ghi danh, học và đánh dấu tiến độ. Instructor tạo và sửa khóa học, sắp xếp chương/bài, gửi duyệt và xem tiến độ học viên. Course editor giữ draft trong memory và cảnh báo khi điều hướng với thay đổi chưa lưu. [Course pages](src/features/course) · [M2 Courses](../docs/milestones/m2/M2_COURSES.md)
- **Admin Experience:** Dashboard có bộ đếm tài khoản, tài nguyên, usage AI đã ghi và trạng thái khóa học. Admin quản lý role/status, xem account audit và course audit, kiểm duyệt và thực hiện lifecycle actions theo quyền. Khi duyệt hoặc từ chối, UI gửi phiên bản khóa học tại thời điểm đã xem. [Admin pages](src/features/account/AdminPages.tsx) · [Course review](src/features/course/CourseAdminPages.tsx) · [M2 Admin](../docs/milestones/m2/M2_ADMIN.md)

## Routing và Authorization

| Route                            | Phạm vi và màn hình                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| `/courses`, `/courses/:courseId` | Catalog và chi tiết công khai. Backend quyết định course nào có thể xem                   |
| `/login`, `/register`            | Guest-only. Các route xác minh OTP, gửi lại mã và đặt lại mật khẩu nằm dưới public layout |
| `/app/*`                         | STUDENT và INSTRUCTOR. `/app/enrollments` và các route khóa học/bài học con đã triển khai |
| `/instructor/*`                  | INSTRUCTOR. Danh sách, tạo, chỉnh sửa khóa học và theo dõi tiến độ học viên               |
| `/admin/*`                       | ADMIN. Dashboard, tài khoản, kiểm duyệt và audit                                          |
| `/profile`                       | User đã xác thực với role STUDENT, INSTRUCTOR hoặc ADMIN                                  |

`GuestOnlyRoute` và `ProtectedRoute` điều phối điều hướng. Backend thực thi role, ownership, enrollment và quyền trên tài nguyên. [Route tree](src/app/router/app-routes.tsx) · [Role policy](src/features/auth/auth-policy.ts)

## API Client và State Management

- **API client:** Fetch dùng `VITE_API_BASE_URL`, kiểm tra success/error envelope và payload bằng Zod, hỗ trợ HTTP 204, AbortSignal và lỗi `ApiError`. Avatar upload gửi image bytes qua API riêng. AuthProvider dùng một refresh request chung trong tab và có thể gửi lại request một lần sau 401 `UNAUTHENTICATED` khi phiên còn phù hợp. [API client](src/lib/api/api-client.ts) · [Account requests](src/features/auth/account.api.ts)
- **State:** TanStack Query quản lý dữ liệu phía server và cache theo query key. Các query private được scope theo tài khoản hoặc role khi cần. Mutation làm mới các query liên quan và mặc định không tự retry. AuthProvider dọn cache khi bỏ phiên. Course editor theo dõi dirty state từng form để giữ nháp trong phiên làm việc. [Query defaults](src/app/providers/query-client.ts) · [Course cache hooks](src/features/course/course-hooks.ts) · [Draft state](src/features/course/course-draft.ts)

## Design System

Dùng Tailwind CSS, UI primitives và layout dùng chung. `ActionMenu` và `ConfirmationDialog` chuẩn hóa điều hướng thao tác và xác nhận. Trạng thái tải, rỗng, lỗi và phản hồi người dùng dùng nhãn tiếng Việt. Kiểm riêng layout responsive và focus của dialog trên trình duyệt. [UI components](src/components/ui) · [Design System](../docs/development/DESIGN_SYSTEM.md)

## Placeholder Modules

`/app` (Tổng quan), `/app/paths`, `/app/library`, `/app/notes`, `/app/tutor`, `/app/quizzes`, `/app/flashcards` và `/app/analytics` hiển thị `PagePlaceholder`. Tiến độ theo khóa học thuộc Course và các bộ đếm Admin thuộc Dashboard quản trị. RAG spike chạy độc lập với frontend sản phẩm. [Module Status](../docs/development/MODULE_STATUS.md)

## Development và Testing

Dùng Node.js và npm theo [version pin](../.node-version) và [package manifest](package.json). Chuẩn bị API local và khai báo `VITE_API_BASE_URL` theo [Implementation Guide](../IMPLEMENTATION_GUIDE.md#4-frontend). Dùng cùng hostname cho Frontend và API trong development để refresh cookie hoạt động theo cấu hình same-site. Chạy các lệnh trong `frontend/`:

| Lệnh                                                | Mục đích                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------- |
| `npm ci`                                            | Cài dependencies theo lockfile                                       |
| `npm run dev`                                       | Khởi động Vite development server. Mặc định dùng localhost cổng 5173 |
| `npm run test`                                      | Chạy automated tests với Vitest                                      |
| `npm run test -- src/app/router/AppRouter.test.tsx` | Chạy test cây route và guards                                        |
| `npm run check`                                     | Format check, lint, typecheck, test và build                         |
| `npm run build` rồi `npm run preview`               | Kiểm tra bản build tại local                                         |

Public layout có công cụ chẩn đoán development gọi liveness của Backend. Test router và component có mocks. Nghiệm thu phiên browser, điều hướng editor và luồng gửi/nhận OTP cần môi trường chạy thực tế. [PublicLayout](src/layouts/PublicLayout.tsx) · [Testing Guide](../docs/development/TESTING_GUIDE.md)
