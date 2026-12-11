# BrainSpace — M2-A v4.3: Bố cục ứng dụng

**Layout hiện hành sau Hardening v2.** Cây route dùng chung chạy qua `createBrowserRouter` và `RouterProvider`. Test router dùng `createMemoryRouter`. Catalog, authoring, enrollment và Admin Course đã dùng page thật. Tổng quan Learner và các route giữ chỗ được liệt kê trong Module Status. AccountMenu đọc hồ sơ/avatar riêng qua AccountContext và dùng initials dự phòng. Các ghi chú v4.3 bên dưới mô tả mốc thiết kế. [Routes](../../../frontend/src/app/router/app-routes.tsx) · [Layout](../../../frontend/src/components/layout/LayoutChrome.tsx) · [AppRouter tests](../../../frontend/src/app/router/AppRouter.test.tsx) · [Module Status](../../development/MODULE_STATUS.md)

## Phạm vi

Kế thừa Design System v4.2 và route/role policy hiện hành. Chỉ thay đổi composition và điều hướng Frontend: public, learner, instructor, admin, profile và màn hình authentication. Không đổi API, authentication handlers, OTP, session, database, dependencies hoặc phân quyền. Không bổ sung chức năng nghiệp vụ giả.

## Thành phần

- `frontend/src/components/layout/LayoutChrome.tsx`: BrandLink, LayoutIcon, SkipLink, ResponsiveNavigation, AccountMenu.
- `frontend/src/components/layout/AuthExperience.tsx`: bố cục authentication theo route, phần giới thiệu và mô tả quy trình (không phải chỉ báo tiến độ live). Form thực tế vẫn thuộc AccountPages/EmailPages.
- `frontend/src/layouts/PublicLayout.tsx`: điều hướng public theo trạng thái phiên; authentication composition; Development Health Check chỉ trong DEV và không hiện ở các route authentication.
- `frontend/src/layouts/WorkspaceLayouts.tsx`: shell dùng chung, điều hướng dựa trên đúng danh sách route đã có; bảo toàn LearnerLayout/InstructorLayout/AdminLayout/ProfileLayout và role policy.
- `frontend/src/components/layout/LayoutChrome.test.tsx`: 7 test mới về composition, route, điều hướng và keyboard.

## Bổ sung v4.3 — Fast Refresh

- `frontend/src/components/layout/layout-policy.ts`: dữ liệu icon, kiểu dữ liệu và các hàm thuần `authExperienceMode`, `groupNavigation`, `navigationIcon`.
- Các module TSX chỉ export component; giữ nguyên quy tắc ESLint `react-refresh/only-export-components`, không dùng ngoại lệ.
- Không đổi route, UI, role, OTP hoặc số lượng test. Kiểm tra lại bằng Quality Gate local.

## Quyết định giao diện

- Indigo/slate, Tailwind và shared UI primitives hiện có; không thêm thư viện icon/font hay gọi dịch vụ bên ngoài.
- Một cây navigation cho desktop/mobile. Mobile dùng disclosure mở trong luồng trang, có aria-expanded/aria-controls, Escape và tự đóng khi chọn link; không phải modal drawer.
- Menu tài khoản dùng disclosure native; tên vai trò từ AuthContext và nhãn tiếng Việt. Giữ LogoutButton hiện tại; không giả lập tên hoặc tải ảnh đại diện. Avatar upload và profile data UI thuộc v4.4.
- Không đổi đường dẫn, hành vi GuestOnlyRoute/ProtectedRoute, returnTo, OTP form hoặc thứ tự đăng ký. Không đánh dấu những module chưa triển khai là khả dụng.
- Logo public về `/`, logo workspace giữ `/courses` theo baseline.
- Chỉ ghi PASS sau khi chạy kiểm thử thật.

## Nghiệm thu local

1. `cd frontend`, `npm run format`, `npm run test -- src/components/layout/LayoutChrome.test.tsx`, `npm run check`.
2. Desktop: guest public/catalog; login, register, forgot-password và OTP; workspace Student, Instructor, Admin và Profile.
3. Viewport 390px, 768px và 1440px: không tràn khung layout; menu mở/đóng; đọc được nội dung; không tạo horizontal scroll toàn trang. Bảng Admin có thể cuộn ngang trong vùng bảng; card list hoàn chỉnh thuộc v4.5.
4. Tab/Enter/Escape: skip link, focus, menu điều hướng và menu tài khoản.
5. Kiểm tra từng role: đúng link, đúng route guard và điều hướng sau đăng nhập; Admin không có menu learner, Student không có menu quản trị. Instructor chuyển workspace hai chiều.
6. Smoke test login/logout, OTP registration/recovery, password visibility, refresh session. Không dùng dữ liệu thật trong ảnh demo/commit.
7. Kiểm tra lỗi đăng xuất và trạng thái form hiện có. Không tự thay đổi UI nghiệp vụ của profile/admin trước v4.4/v4.5.

CI/review/merge M2 được nghiệm thu riêng theo workflow hiện tại.

## Bổ sung M2-A v4.3.1 — Tinh chỉnh điều hướng và workspace

- `workspace-navigation.ts` là nguồn cấu hình navigation (route, nhãn, icon, nhóm, exact match); `layout-policy.ts` giữ icon và nhận diện luồng Authentication. Không export utility từ module TSX. Không đổi `AppRouter`, `ProtectedRoute`, `GuestOnlyRoute` hay auth-policy.
- Learner: Tổng quan; Học tập (Khám phá khóa học, Khóa học của tôi, Lộ trình); Tri thức & AI; Luyện tập; Phân tích; chuyển workspace nếu Instructor; Cài đặt tài khoản cuối. Instructor và Admin có menu riêng đúng quyền.
- ProfileLayout dùng cùng shell và cùng cấu hình như workspace tương ứng. `/profile` vẫn là URL hiện có, không tạo route mới. Student/Admin luôn dùng đúng workspace theo role. Instructor đang học sử dụng `/profile?workspace=learning`; tải lại giữ ngữ cảnh. `/profile` không có hint mặc định là workspace giảng dạy. Hint không cấp quyền và không lưu vào browser storage.
- Catalog vẫn thuộc PublicLayout. Link từ learner của Instructor là `/courses?workspace=learning`; liên kết Không gian học tập đưa về `/app` nếu hint vẫn có trong URL. Không có yêu cầu duy trì sidebar trên catalog public. Link logo public `/` giữ hành vi cũ, trở về catalog mặc định. Khi M2-B thêm filter/detail, cần bảo toàn hint hợp lệ nếu muốn giữ ngữ cảnh qua các link đó.
- Header chỉ hiển thị thương hiệu, tên workspace và AccountMenu. Bỏ phần BRAINSPACE/tên workspace lặp lại ở sidebar. AccountMenu giữ trên header cho cả public và workspace; dùng role thật, không lấy dữ liệu profile hoặc tạo avatar giả. Disclosure đóng khi chọn liên kết, đổi đường dẫn, click/focus ra ngoài hoặc Escape; Escape trả focus về summary. LogoutButton giữ nguyên.
- Mỗi route chọn tối đa một mục active theo path có ranh giới và độ dài lớn nhất; dashboard exact, route con dùng aria-current=location, trang trực tiếp dùng page. Giữ mobile disclosure của v4.3. Desktop collapse là P2, chưa triển khai; profile và catalog có thể remount shell, không cam kết giữ scroll/form state. Nội dung profile, upload avatar, audit log vẫn thuộc v4.4/v4.5.
- `WorkspaceNavigation.test.tsx`: 17 test mới cho cấu hình, role/context, active state, composition và account disclosure; giữ 7 test LayoutChrome (cập nhật test grouping theo thiết kế mới). Mục tiêu 91 tests/11 files dựa trên 74/10 ở v4.3; chỉ ghi PASS sau khi chạy thật. Các test composition cô lập logout và DEV health request, không thay thế kiểm thử auth thật.

### Nghiệm thu v4.3.1

1. Frontend: `npm run format`, `npm run test -- src/components/layout/WorkspaceNavigation.test.tsx`, `npm run check`.
2. Student/Admin: mở hồ sơ từ sidebar/menu tài khoản, kiểm tra sidebar đúng role, active state, reload và điều hướng trở lại module bất kỳ. Instructor: thử từ cả hai workspace, từ catalog về workspace và mở trực tiếp `/profile` có/không hint.
3. Kiểm tra route con (ví dụ `/instructor/courses/new`), không có hai mục active. Các route chưa triển khai vẫn hiển thị trạng thái hiện có.
4. Desktop/tablet/mobile (1440/768/390 px), zoom, bàn phím, skip link, đóng/mở menu, click ngoài, Escape. Không có cuộn ngang toàn trang.
5. Smoke regression: login/logout, refresh, role guards, OTP và password visibility. Không thay đổi API/schema/database/dependencies. CI/review/merge M2 vẫn là bước riêng.

### UX Writing — Điều hướng công khai (v4.3.1)

- Header công khai dùng **Khám phá khóa học** cho cả Guest và người dùng đã đăng nhập; route catalog và query hint giữ nguyên.
- Link về workspace lấy cả `publicLabel` và `homeTo` từ `getWorkspaceModel`: Student/Instructor đang học → Không gian học tập (`/app`); Instructor mặc định → Không gian giảng dạy (`/instructor/courses`); Admin → Quản trị hệ thống (`/admin`). Guest không thấy link workspace.
- Giữ nguyên tiêu đề workspace/sidebar, AccountMenu, role policy, API và session. Không mở rộng scope sang v4.4.
- Cập nhật một test điều hướng Instructor hiện có, bổ sung 5 case kiểm tra nhãn và đích đến (Student, Instructor mặc định, Instructor learner context, Admin có hint không hợp lệ, Guest). Mục tiêu tổng sau refinement: 96 tests / 11 files nếu baseline v4.3.1 đúng 91/11. Chỉ ghi PASS theo kết quả chạy thực tế.
