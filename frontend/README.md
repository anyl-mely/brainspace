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

- [Bài kiểm tra](src/features/quiz) tại `/app/quizzes` cho phép tạo, tìm kiếm, xem, sửa và xóa bài riêng. Khi bật AI, chọn một tài liệu READY và xác nhận trước khi gửi. Kiểm tra từng đoạn nguồn trong bản nháp trước khi lưu. [Kiểm thử #29](../docs/development/TESTING_GUIDE.md#quiz-core)
- [Làm bài](src/features/quiz/Player.tsx) tại `/app/quiz-attempts/:attemptId` dùng snapshot riêng. Lựa chọn ở trong bộ nhớ cho đến khi nộp, điểm lấy từ server. [Kiểm thử T16](../docs/development/TESTING_GUIDE.md#quiz-attempts)
- [Lịch sử và kết quả](src/features/quiz/Results.tsx) tại `/app/quiz-attempts` và `/app/quiz-attempts/:attemptId/result`. Luyện lại câu sai và bỏ trống trong lượt riêng. [Kiểm thử T17](../docs/development/TESTING_GUIDE.md#quiz-results)

- [Thẻ ghi nhớ](src/features/flashcard) tại `/app/flashcards` quản lý bộ thẻ riêng và chủ đề. Có thể soạn thủ công khi AI tắt, hoặc chọn tài liệu READY, xem nguồn, sửa bản nháp rồi lưu. [Kiểm thử #30](../docs/development/TESTING_GUIDE.md#thẻ-ghi-nhớ)
- [Ôn tập](src/features/flashcard/Review.tsx) tại `/app/flashcards/review` mở từ Dashboard và danh sách bộ thẻ. Mỗi phiên tối đa 20 thẻ. Khi mất kết nối, gửi lại cùng đánh giá trong tab hiện tại để nhận biên nhận. [Kiểm thử #33](../docs/development/TESTING_GUIDE.md#ôn-tập-thẻ-ghi-nhớ)

- [Gia sư AI](src/features/tutor) ở `/app/tutor` và `/app/tutor/:conversationId` dùng một tài liệu READY. Người học xác nhận riêng trước khi hỏi, mở nguồn đã kiểm tra và có thể xóa lịch sử độc lập. [Kiểm thử OFF và MOCK](../docs/development/TESTING_GUIDE.md#gia-sư-ai)

- [Thư viện kiến thức](src/features/library) ở `/app/library` có danh sách, tìm và lọc, tải PDF/TXT lên, sửa tiêu đề, gán thẻ, tải xuống riêng tư và xác nhận xóa. Chi tiết theo dõi trích xuất và [lập chỉ mục AI](../docs/design/API_SPECIFICATION.md#lập-chỉ-mục-ai) sau khi xác nhận đúng phiên bản đã xem. Nếu dữ liệu thay đổi, cần mở lại hộp thoại. Khi AI bận trước batch đầu, người dùng giữ lượt và có thể xác nhận lại. AI tắt mặc định, CRUD vẫn hoạt động. Mở từ Sidebar hoặc lối tắt Dashboard. [Màn hình](../docs/design/UI_DESIGN.md#knowledge-library-core) · [API và grant 60 giây](../docs/design/API_SPECIFICATION.md#knowledge-library-core)

- [Lộ trình học tập](src/features/learning-path) tại `/app/paths` cho phép STUDENT và INSTRUCTOR tạo lộ trình thủ công, tìm kiếm, sắp xếp nhiệm vụ theo chủ đề và theo dõi tiến độ. [Tạo bằng AI](../docs/design/UI_DESIGN.md#ai-learning-path) cần đồng ý trước khi gửi và xác nhận trước khi lưu. Chỉ giữ khóa đối soát khi chờ kết quả lưu. [Hợp đồng Learning Path Core](../docs/design/API_SPECIFICATION.md#learning-path-core)

- [Tổng quan học tập](src/features/course/LearnerHome.tsx) tại `/app` hiển thị số liệu của người đang đăng nhập, bài chưa hoàn thành đầu tiên trong khóa được gợi ý, tiến độ và hoạt động ghi danh hoặc hoàn thành bài. [Hợp đồng Dashboard Core](../docs/design/API_SPECIFICATION.md#tổng-quan-học-tập)
- **Account và Authentication:** Đăng ký và khôi phục mật khẩu qua OTP, đăng nhập/đăng xuất, đổi mật khẩu, cập nhật hồ sơ và avatar. AuthProvider giữ access token trong memory và khôi phục phiên qua refresh cookie. AccountContext thêm Bearer vào request cần xác thực. [Account pages](src/features/account/AccountPages.tsx) · [OTP pages](src/features/account/EmailPages.tsx) · [AuthProvider](src/features/auth/AuthProvider.tsx)
- **Course Management:** Xem catalog và chi tiết công khai. Learner ghi danh, học và đánh dấu tiến độ. Instructor tạo và sửa khóa học, sắp xếp chương/bài, gửi duyệt và xem tiến độ học viên. Course editor giữ draft trong memory và cảnh báo khi điều hướng với thay đổi chưa lưu. [Course pages](src/features/course) · [M2 Courses](../docs/milestones/m2/M2_COURSES.md)
- **Admin Experience:** Dashboard có bộ đếm tài khoản, tài nguyên, usage AI đã ghi và trạng thái khóa học. Admin quản lý role/status, xem account audit và course audit, kiểm duyệt và thực hiện lifecycle actions theo quyền. Khi duyệt hoặc từ chối, UI gửi phiên bản khóa học tại thời điểm đã xem. [Admin pages](src/features/account/AdminPages.tsx) · [Course review](src/features/course/CourseAdminPages.tsx) · [M2 Admin](../docs/milestones/m2/M2_ADMIN.md)

## Routing và Authorization

| Route                            | Phạm vi và màn hình                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| `/courses`, `/courses/:courseId` | Catalog và chi tiết công khai. Backend quyết định course nào có thể xem                   |
| `/login`, `/register`            | Guest-only. Các route xác minh OTP, gửi lại mã và đặt lại mật khẩu nằm dưới public layout |
| `/app/*`                         | STUDENT và INSTRUCTOR. Tổng quan, `/app/enrollments`, khóa học và bài học                 |
| `/instructor/*`                  | INSTRUCTOR. Danh sách, tạo, chỉnh sửa khóa học và theo dõi tiến độ học viên               |
| `/admin/*`                       | ADMIN. Dashboard, tài khoản, kiểm duyệt và audit                                          |
| `/profile`                       | User đã xác thực với role STUDENT, INSTRUCTOR hoặc ADMIN                                  |

`GuestOnlyRoute` và `ProtectedRoute` điều phối điều hướng. Backend thực thi role, ownership, enrollment và quyền trên tài nguyên. [Route tree](src/app/router/app-routes.tsx) · [Role policy](src/features/auth/auth-policy.ts)

## API Client và State Management

- **API client:** Fetch dùng `VITE_API_BASE_URL`, kiểm tra success/error envelope và payload bằng Zod, hỗ trợ HTTP 204, AbortSignal và lỗi `ApiError`. Avatar upload gửi image bytes qua API riêng. AuthProvider dùng một refresh request chung trong tab và có thể gửi lại request một lần sau 401 `UNAUTHENTICATED` khi phiên còn phù hợp. [API client](src/lib/api/api-client.ts) · [Account requests](src/features/auth/account.api.ts)
- **State:** TanStack Query quản lý dữ liệu phía server và cache theo query key. Các query private được scope theo tài khoản hoặc role khi cần. Mutation làm mới các query liên quan và mặc định không tự retry. AuthProvider dọn cache khi bỏ phiên. Course editor theo dõi dirty state từng form để giữ nháp trong phiên làm việc. [Query defaults](src/app/providers/query-client.ts) · [Course cache hooks](src/features/course/course-hooks.ts) · [Draft state](src/features/course/course-draft.ts)

## Design System

Dùng Tailwind CSS, UI primitives và layout dùng chung. `ActionMenu` và `ConfirmationDialog` chuẩn hóa điều hướng thao tác và xác nhận. Trạng thái tải, rỗng, lỗi và phản hồi người dùng dùng nhãn tiếng Việt. Kiểm riêng layout responsive và focus của dialog trên trình duyệt. [UI components](src/components/ui) · [Design System](../docs/development/DESIGN_SYSTEM.md)

## Phân tích học tập

[Analytics](src/features/analytics/Analytics.tsx) tại `/app/analytics` cho STUDENT và INSTRUCTOR hiển thị bốn chỉ số, [đề xuất ôn tập](src/features/analytics/RecommendationsPanel.tsx), [kết quả theo chủ đề](src/features/analytics/TopicStatsPanel.tsx) và hoạt động 7/30 ngày. Hai bộ lọc thời gian hoạt động độc lập. [Đề xuất](../docs/design/UI_DESIGN.md#review-recommendations) luôn dựa trên toàn lịch sử và được tải lại khi quay về trang. [Kiểm thử T20](../docs/development/TESTING_GUIDE.md#learning-analytics). Tiến độ theo khóa học thuộc Course và các bộ đếm Admin thuộc Dashboard quản trị. RAG spike chạy độc lập với frontend sản phẩm. [Module Status](../docs/development/MODULE_STATUS.md)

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

### Khởi động local bằng Git Bash

Mở hai terminal tại thư mục gốc repo sau khi đã cấu hình `backend/.env.local-db` bằng role `brainspace_app`. Chạy Backend ở terminal thứ nhất.

```bash
cd backend && PORT=3000 CLIENT_URL=http://localhost:5173,http://127.0.0.1:5173 node --env-file=.env.local-db --watch --import tsx src/server.ts
```

Chạy Frontend ở terminal thứ hai.

```bash
cd frontend && VITE_API_BASE_URL=http://localhost:3000/api/v1 npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Mở [Dashboard qua localhost](http://localhost:5173/app) hoặc [Dashboard qua IPv4](http://127.0.0.1:5173/app). Dùng cùng một địa chỉ trong suốt phiên vì hai hostname có cookie riêng. Vite gọi trực tiếp API. Với hai địa chỉ HTTP local này, [cấu hình Frontend](src/lib/env.ts) chọn hostname API theo trang đang mở khi chạy development. Backend kiểm tra chính xác từng origin trong `CLIENT_URL` cho cả CORS và các thao tác xác thực. Sau khi đăng nhập, tải lại `/app` để kiểm tra khôi phục phiên.

## Instructor Application

[Tính năng hồ sơ](src/features/instructor-application) dùng AccountContext, route tải theo nhu cầu và cache theo ID, role, đường dẫn. Học viên tạo hồ sơ tại `/app/instructor-application`, Giảng viên có quyền đọc lịch sử của mình. Quản trị viên duyệt tại `/admin/instructor-applications`. Sau phê duyệt cần đăng nhập lại để nhận quyền mới. [UX](../docs/design/UI_DESIGN.md#instructor-application) · [Kiểm thử Chrome bằng Test DB và kho tạm](../docs/development/TESTING_GUIDE.md#instructor-application). Không lưu tệp, nhận xét hoặc nội dung đơn trong Web Storage.
