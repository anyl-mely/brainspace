# Thiết kế giao diện và điều hướng — BrainSpace 1.0

Sitemap và [wireframe](wireframes/README.md) ghi ý tưởng ở mốc #5. Đối chiếu [cây route](../../frontend/src/app/router/app-routes.tsx) và [trạng thái module](../development/MODULE_STATUS.md#inventory-placeholder-theo-route) để xác định trang đã triển khai. `/app` có Dashboard, `/app/analytics` có phân tích. Học viên [nộp hồ sơ](#instructor-application), Admin xét duyệt, giảng viên có cả không gian học và dạy. [Layout M2](../milestones/m2/M2_LAYOUT.md) ghi thiết kế ban đầu.

**Issue:** [#5 — S0-04](https://github.com/anyl-mely/brainspace/issues/5) · **Milestone:** M1 - Foundation · **Phụ trách:** Dev A (Leader) · **Mã yêu cầu:** `NFR-01` · **Kiểm thử:** `T23`

**Phiên bản thiết kế:** 0.1 — Đề xuất để nhóm review. **Ngày lập:** 28/11/2026. **Baseline:** [`a01942b`](https://github.com/anyl-mely/brainspace/tree/a01942bc76e0b22be17cfbbf92f80cf8a471c874). Đây là tài liệu thiết kế, không phải giao diện đã lập trình, API đang chạy, bản Figma hay kết quả kiểm thử ứng dụng. Các route Frontend (FE), tên màn hình, cách bố trí và dữ liệu mẫu là đề xuất thiết kế; hành vi nghiệp vụ giữ theo đặc tả đã có. API/DTO vẫn phải được xác nhận tại #4. Mã `UI-*` trong tài liệu chỉ là mã truy vết màn hình, khác với mã yêu cầu như `PATH-01`.

## Hành trình Learner hiện hành sau 02A–02E

Bản thiết kế M1 bên dưới giữ các route dự kiến để đối chiếu. [Route tree hiện hành](../../frontend/src/app/router/app-routes.tsx) và các màn hình sau phản ánh implementation trên nền `f7dd021`.

- [Danh mục và chi tiết](../../frontend/src/features/course/CoursePublicPages.tsx) dùng `search`, `category`, `level` và `page` trong URL. Chỉ áp dụng khi gửi biểu mẫu. Xóa lọc hoặc đổi bộ lọc đưa về trang 1 và giữ `workspace=learning` hợp lệ của Instructor. Phân biệt danh mục trống, không khớp, trang hết kết quả và lỗi API.
- [Đích sau đăng nhập](../../frontend/src/features/auth/auth-policy.ts) nằm trong router state, qua cả đăng ký OTP và khôi phục. Chỉ quay về route hợp lệ theo role và UUID. Người học xác nhận ghi danh ở trang chi tiết. Trang điều hướng tại `/app` đã được thay bằng [Dashboard Core](#learner-dashboard-core).
- [Khóa học của tôi](../../frontend/src/features/course/CourseLearningPages.tsx) dùng [trạng thái theo số bài](../../frontend/src/features/course/course-data.ts). Khóa tạm thời không khả dụng và khóa chưa có bài học không có nút vào học. Ba trạng thái còn lại có nút **Bắt đầu học**, **Tiếp tục học**, **Xem lại**. Chưa hoàn thành bài nào vẫn có thể đã xem bài.
- `/app/enrollments/:courseId` mở bài chưa hoàn thành đầu tiên hoặc bài đầu để xem lại bằng cách thay mục lịch sử hiện tại bằng `/app/enrollments/:courseId/lessons/:lessonId`. Khóa trống hiển thị hướng dẫn. URL bài sai có đường quay lại khóa học. Đánh dấu và hoàn tác giữ nguyên bài. Khi hoàn thành cả khóa, người học có thể xem lại, hoàn tác hoặc về danh sách.
- [Danh sách bài](../../frontend/src/features/course/Curriculum.tsx) thu gọn mặc định dưới 1280 CSS px. Màn hình lớn đặt danh sách có vùng cuộn riêng bên cạnh nội dung. Chọn bài chuyển focus đến tiêu đề. Code block có vùng cuộn ngang riêng.
- [Cập nhật tiến độ](../../frontend/src/features/course/learning-progress.ts) khóa gửi trùng, đọc lại dữ liệu khi mất phản hồi và kiểm tra lại quyền khi bị từ chối. Nếu chưa thể xác nhận, người dùng có thể thử đồng bộ lại. Tiến độ không lưu lần truy cập gần nhất hay vị trí video.

### Learner Dashboard Core

[Tổng quan học tập](../../frontend/src/features/course/LearnerHome.tsx) tại `/app` dùng LearnerLayout cho STUDENT và INSTRUCTOR. Lời chào dùng tên từ hồ sơ hiện tại nếu có. Các lối tắt mở lộ trình cá nhân, danh sách ghi danh và danh mục, giữ `workspace=learning` cho Instructor khi xem danh mục. Người chưa ghi danh thấy bốn số 0 và lời mời chọn khóa đầu tiên.

- **Bài học tiếp theo** mở thẳng URL bài còn thiếu theo [quy tắc chọn bài](API_SPECIFICATION.md#tổng-quan-học-tập). Nếu học xong mọi khóa, giao diện cho phép xem lại. Khóa trống hoặc tạm ẩn không có liên kết vào học. Khi quyền thay đổi, trang đích vẫn kiểm tra lại quyền và chương trình hiện hành.
- Thống kê gồm số khóa ghi danh, đang học, đã hoàn thành và số bài hoàn thành. Nếu khóa bị chặn, trang giải thích vì sao số liệu tiến độ tạm loại khóa đó. Phần tóm tắt hiển thị tối đa ba khóa, phân biệt trạng thái bằng chữ và đặt tên thanh tiến độ theo khóa.
- **Hoạt động gần đây** hiển thị tối đa năm lần ghi danh hoặc hoàn thành bài. Chọn 7 hoặc 30 ngày để giới hạn danh sách từ `asOf` lùi đúng số khoảng 24 giờ, gồm cả mốc đầu. Bộ lọc giữ nguyên số liệu toàn kỳ. Ngày giờ theo múi giờ trình duyệt.
- Khi mở lại trang, chờ xác nhận dữ liệu trước khi hiển thị liên kết học. Lỗi hoặc ngoại tuyến có nút thử lại. Trên màn hình hẹp, thống kê chia hai cột, phần tiến độ và hoạt động xếp dọc. Dùng Tab đến liên kết và Enter để mở bài.

### Learning Path Core

STUDENT và INSTRUCTOR mở **Lộ trình học tập** từ sidebar hoặc **Lộ trình của tôi** trên Dashboard. ADMIN không được vào các route này. Các thống kê Dashboard vẫn chỉ dùng dữ liệu Course.

| Màn hình | Hành vi hiện hành |
|---|---|
| [UI-PATH-01](../../frontend/src/features/learning-path/PathList.tsx) · `/app/paths` | Danh sách mới nhất trước, tìm tiêu đề, lọc trạng thái và trình độ. Nút **Áp dụng** đưa về trang đầu. URL giữ `search,status,level,page` khi đi qua chi tiết và biểu mẫu. Phân biệt chưa có lộ trình với không có kết quả lọc. |
| [UI-PATH-02](../../frontend/src/features/learning-path/PathEditor.tsx) · `/app/paths/new` và `/app/paths/:pathId/edit` | Kiểm tiêu đề, mục tiêu, trình độ và giới hạn thời gian. Lưu thành công mở chi tiết. Cảnh báo khi rời trang hoặc tải lại với nội dung chưa lưu. |
| [UI-PATH-04](../../frontend/src/features/learning-path/PathDetail.tsx) · `/app/paths/:pathId` | Hiển thị mục tiêu, lịch học, số nhiệm vụ và phần trăm từ API với cùng thanh tiến độ như Dashboard. Chọn trạng thái trên từng hàng. Dùng Tab rồi Enter hoặc Space ở nút lên hoặc xuống. Trình đọc màn hình nhận vị trí mới. |
| [Biểu mẫu nhiệm vụ](../../frontend/src/features/learning-path/ItemEditor.tsx) | Nhập tiêu đề, mô tả, số phút, trạng thái. Tìm chủ đề cá nhân và chọn gợi ý bằng ID hoặc nhập nhãn để tạo khi lưu. Hủy thay đổi cần xác nhận. |

Danh sách và chi tiết tải lại sau khi ghi. Lỗi đọc có nút **Thử lại**. Lỗi lưu giữ nội dung biểu mẫu khi tài nguyên còn truy cập được. Xóa lộ trình hoặc nhiệm vụ dùng hộp thoại xác nhận, mặc định focus vào **Hủy**. Trên màn hình hẹp, các trường và thao tác xuống dòng. [Hợp đồng API](API_SPECIFICATION.md#learning-path-core) · [T04, T05, T23](../development/TESTING_GUIDE.md#learning-path-core).

### AI Learning Path

- **UI-PATH-02** tại `/app/paths/new` mặc định **Tạo thủ công**. [Tạo bằng AI](../../frontend/src/features/learning-path/AiPathEditor.tsx) kiểm khả năng sử dụng, hiển thị ngân sách theo ngày và phút. Ví dụ ReactJS 30 × 120 cho 3.600 phút (60 giờ). Hộp thoại mỗi lần gửi cho biết mục tiêu, trình độ, thời gian, bên nhận, rủi ro dữ liệu và hạn mức. **Hủy** không gửi. Khi tắt hoặc lỗi có thể quay lại thủ công với thông tin đã nhập.
- **UI-PATH-03** tại cùng URL hiển thị bản chưa lưu. Sửa thông tin lộ trình, [thêm, xóa, sắp xếp bằng bàn phím](../../frontend/src/features/learning-path/DraftTasks.tsx), tra cứu Topic và chỉnh phút. Chặn lưu khi trống, sai dữ liệu hoặc vượt ngân sách. Tạo lại chỉ thay nhiệm vụ khi thành công. Chuyển thủ công khi đã có nhiệm vụ cần xác nhận bỏ nháp. Rời trang có cảnh báo. Xác nhận lưu riêng mở chi tiết với tiến độ ban đầu 0%.
- [Đối soát](../../frontend/src/features/learning-path/use-draft.ts) chỉ lưu UUID của lần lưu trong sessionStorage theo owner, role và thao tác. Khi mất phản hồi, kiểm tra qua GET. Nếu 404, có thể gửi lại cùng khóa khi có nội dung và xác nhận. Không tự gửi. Tải lại mất nội dung, vẫn có thể đối soát. Nếu storage bị chặn, giữ khóa trong bộ nhớ khi còn mở bước AI và cảnh báo người học. Mất quyền thì ẩn nội dung, bỏ kết quả muộn. Xem [LP01–LP06](../development/TESTING_GUIDE.md#ai-learning-path).

## 1. Mục tiêu và phạm vi

Issue #5 xác định cấu trúc thông tin, điều hướng (sitemap), bố cục low-fidelity (wireframe), phân quyền truy cập và trạng thái giao diện trước khi dựng Frontend ở #6. Đầu ra gồm tài liệu này, 13 bảng wireframe SVG (39 cặp màn hình desktop/mobile) và checklist review. Tất cả bảy module P0 đều được bao phủ; không thêm Knowledge Graph, community, leaderboard, notification email/push, marketplace, thanh toán, video streaming, OCR hay app mobile native vào MVP. Catalog công khai nằm trong Course Management, không phải module thứ tám.

| Acceptance Criteria gốc (#5) | Đầu ra thiết kế cần review |
| --- | --- |
| Có sitemap và wireframe cho Student, Instructor, Admin và public catalog. | §2–4, 13 SVG, danh mục màn hình và route. |
| Mỗi luồng chính có list/detail/form/loading/empty/error; desktop/mobile, label và focus keyboard. | §4–6, bảng trạng thái theo luồng, wireframe dùng chung `13-ui-states.svg`, quy tắc accessibility. |
| Cả nhóm review navigation, role guard và luồng demo ReactJS. | §3, §7–9; ghi ý kiến và bằng chứng thật tại Issue/PR. |

## 2. Phân tích người dùng và quyền

Nguồn quyền chính là [Đặc tả chức năng §2](../../FUNCTIONAL_SPECIFICATION.md); UI chỉ thể hiện đúng quyền, không phải lớp bảo mật thay cho Backend (BE). Guest là trạng thái chưa đăng nhập, không phải role lưu trong DB. `LEARNER` trong tài liệu là cách gọi nhóm gồm `STUDENT` và `INSTRUCTOR`, không thêm enum vào hệ thống. `AUTHED` gồm ba role đã đăng nhập; `ALL` là mọi actor. Người mới luôn được server gán `STUDENT`.

| Nghiệp vụ | Guest | STUDENT | INSTRUCTOR | ADMIN |
| --- | --- | --- | --- | --- |
| Xem catalog và metadata khóa PUBLISHED | Có | Có | Có | Có |
| Đăng ký/đăng nhập khi chưa xác thực | Có | — | — | — |
| Hồ sơ cá nhân, đổi mật khẩu, đăng xuất | — | Có | Có | Có |
| Path, Library/Notes, Tutor, Quiz, Flashcards, Analytics | — | Tài nguyên của mình | Tài nguyên của mình | — |
| Ghi danh miễn phí và học bài | — | Khi có quyền | Khi có quyền | — |
| Tạo và quản lý khóa học, xem tiến độ học viên | — | — | Course mình sở hữu | — |
| Kiểm duyệt course, quản lý người dùng/role/status | — | — | — | Có |
| Thống kê AI và hệ thống | — | — | — | Chỉ số tổng hợp; không xem nội dung riêng |

**Quy tắc quan trọng:** Instructor không được xem quiz, hội thoại, tài liệu riêng của học viên. Admin chỉ được truy cập metadata/nội dung khóa học trong phạm vi kiểm duyệt; không được mở workspace học tập cá nhân của user khác. Mọi request phải được BE kiểm tra session, role và ownership/enrollment; không lấy identity từ input do client gửi.

## 3. Sitemap và điều hướng

### 3.1. Sitemap cấp hệ thống

```mermaid
flowchart TD
    ROOT["BrainSpace"] --> PUB["Public /courses"]
    ROOT --> AUTH["Guest: đăng ký / đăng nhập"]
    ROOT --> SESSION{"Phiên hợp lệ và role?"}
    PUB --> CAT["Catalog / Chi tiết course PUBLISHED"]
    AUTH --> SESSION
    SESSION -->|STUDENT| LEARN["Không gian học /app"]
    SESSION -->|INSTRUCTOR| LEARN
    SESSION -->|INSTRUCTOR| INS["Không gian giảng viên /instructor"]
    SESSION -->|ADMIN| ADM["Quản trị /admin"]
    SESSION -->|Chưa xác thực| AUTH
    LEARN --> LP["Lộ trình"]
    LEARN --> C["Khóa học đã ghi danh / bài học"]
    LEARN --> KB["Thư viện / Ghi chú"]
    LEARN --> AI["Gia sư AI"]
    LEARN --> QF["Quiz / Flashcards"]
    LEARN --> AN["Phân tích học tập"]
    INS --> CO["Course của tôi / Editor / Kiểm duyệt"]
    INS --> ST["Tiến độ học viên"]
    INS -->|Chuyển workspace| LEARN
    LEARN -->|Chỉ INSTRUCTOR| INS
    ADM --> U["Quản lý user"]
    ADM --> M["Hàng đợi kiểm duyệt / Chi tiết"]
    ADM --> US["Usage AI tổng hợp"]
    LEARN --> PROFILE["Hồ sơ /profile"]
    INS --> PROFILE
    ADM --> PROFILE
    PROFILE --> LOGOUT["Đăng xuất"]
    LOGOUT --> CAT
```

Mũi tên là điều hướng, không phải API gọi giữa các module. URL gốc `/` đề xuất dẫn đến catalog; `/instructor` chuyển đến `/instructor/courses` cho Instructor; `/app` và `/admin` là home theo role. Không tự chuyển Admin sang learner workspace. `/profile` dùng chung cho các role đã xác thực. Route `/courses/:courseId` là public detail của course PUBLISHED, trong khi editor và moderation có route riêng, không trộn quyền.

### 3.2. Layout dùng chung và navigation theo actor

| Layout | Điều hướng desktop | Mobile | Ghi chú |
| --- | --- | --- | --- |
| PublicLayout | Logo, Catalog, Đăng nhập/Đăng ký (Guest) hoặc tài khoản (đã đăng nhập) | Header và menu thu gọn | Không đòi login để đọc catalog PUBLISHED. |
| LearnerLayout | Sidebar: Dashboard, Lộ trình, Khóa học, Thư viện, Ghi chú, Gia sư AI, Quiz, Flashcards, Phân tích, Hồ sơ | Nút menu mở navigation; nội dung một cột | Instructor có thêm lối chuyển sang workspace giảng viên (mục Giảng viên (*) trong wireframe chỉ xuất hiện với INSTRUCTOR). |
| InstructorLayout | Course của tôi, Tạo course, chuyển workspace học, Hồ sơ | Menu thu gọn; editor xếp theo từng nhóm | Student/Admin không được mở workspace này. |
| AdminLayout | Tổng quan, Người dùng, Kiểm duyệt, Hồ sơ | Menu thu gọn; bảng thành danh sách card | Không có menu Library/Tutor/Quiz của user. |
| ProfileLayout | Hồ sơ và đổi mật khẩu, quay về home đúng role | Form một cột | Logout dùng action của server; sau thành công dọn cache riêng tư. |

### 3.3. Route guard — hợp đồng đề xuất cho #6 và #10

```mermaid
flowchart TD
    A["Người dùng mở route"] --> B{"Route công khai?"}
    B -->|Có| PUB["Render nội dung công khai"]
    B -->|Không| C{"Đã xác định trạng thái phiên?"}
    C -->|Chưa| LO["Loading / kiểm tra phiên; chưa render dữ liệu riêng"]
    C -->|Rồi| D{"Phiên hợp lệ?"}
    LO --> D
    D -->|Không| L["Đăng nhập; lưu return path an toàn"]
    D -->|Có| E{"Role được phép?"}
    E -->|Không| F["403 / về home phù hợp"]
    E -->|Có| G["Gọi API cần quyền"]
    G --> H{"Phản hồi từ BE"}
    H -->|2xx| V["Hiển thị dữ liệu được cấp quyền"]
    H -->|401| L
    H -->|403| F
    H -->|404| NF["Không tìm thấy / không có quyền nhìn thấy"]
    H -->|Lỗi khác| ERR["Thông báo phù hợp / retry có kiểm soát"]
```

- Guest truy cập protected route → `/login`, lưu đường dẫn nội bộ hợp lệ (không nhận URL bên ngoài); sau login kiểm tra lại quyền route, nếu không phù hợp chuyển home theo role. User đã đăng nhập mở `/login` hoặc `/register` → home đúng role.
- FE sử dụng auth trạng thái `checking/authenticated/unauthenticated` (tên đề xuất, không phải enum API). Không hiển thị màn hình protected thoáng qua khi chưa kiểm tra xong. Khi refresh cookie không còn hợp lệ, logout/xóa dữ liệu cache cá nhân và thông báo đăng nhập lại; refresh có giới hạn, tránh vòng lặp. Cách lưu session/refresh/access token triển khai theo [Implementation Guide §5](../../IMPLEMENTATION_GUIDE.md), chốt tại #4/#10.
- 401: chưa xác thực/hết phiên; 403: sai role hoặc hành động bị từ chối; 404: tài nguyên không tồn tại hoặc caller không có quyền nhìn thấy tài nguyên riêng tư. Không tiết lộ rằng dữ liệu của user khác tồn tại. Nút bị ẩn/disabled không thể thay cho BE authorization.
- Khi đổi tài khoản, logout hoặc bị khóa, xóa/invalidate query cache chứa dữ liệu riêng tư; các query key cần gắn phạm vi identity. Link trực tiếp/reload route lồng nhau phải được kiểm tra ở #12 và M5.

## 4. Danh mục màn hình và wireframe

Wireframe **low-fidelity** sử dụng cấu trúc, nhãn, thứ bậc và hành động để thống nhất nghiệp vụ; không chốt bộ màu/typography hoặc component production. Mỗi SVG hiển thị cùng một màn hình ở desktop và mobile. Mở file gốc để zoom; các cặp màn hình không phải ảnh chụp ứng dụng đang chạy. Hành động gom chung trong một khối (ví dụ Xem/Sửa/Xóa) sẽ được tách thành các control thực khi lập trình. Số liệu ReactJS, tên user và nội dung mẫu là giả lập. Các route là đề xuất FE, **không phải** tên endpoint REST; những hành vi API chưa được chốt ghi ở §8. Các form/detail cùng route có thể dùng page con, dialog hoặc chế độ edit sau khi #6 review.

[Danh mục đầy đủ các SVG](wireframes/README.md).

### 01 — Catalog công khai và xác thực

[**Mở wireframe desktop/mobile (SVG)**](wireframes/01-public-auth.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-PUB-01 — Catalog khóa học | `/courses` | Công khai / mọi actor | COURSE-01 | Chỉ hiển thị PUBLISHED; phân trang từ server; empty khi không có kết quả. Guest có thể xem mà không đăng nhập. |
| UI-PUB-02 — Chi tiết khóa học | `/courses/:courseId` | Công khai / mọi actor | COURSE-01/05 | Không đưa nội dung lesson riêng vào metadata công khai; danh sách metadata chương/bài cần #4 xác nhận. Admin không ghi danh; khóa archived không có ghi danh mới. |
| UI-AUTH-01 — Đăng ký | `/register` | Guest | AUTH-01 | Không có chọn role. Label thực, lỗi theo trường; giới hạn mật khẩu theo BR-01. |
| UI-AUTH-02 — Đăng nhập | `/login` | Guest | AUTH-02/06 | Phiên hợp lệ mới chuyển tới home theo role hoặc return path hợp lệ; khi logout xóa cache riêng tư. |

### 02 — Không gian cá nhân và hồ sơ

[**Mở wireframe desktop/mobile (SVG)**](wireframes/02-dashboard-profile.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-HOME-01 — Dashboard học tập | `/app` | STUDENT / INSTRUCTOR | ANA-01/04; FLASH-03 | Các số chỉ là dữ liệu wireframe; Dashboard thật lấy từ API, không giả lập kết quả như dữ liệu thật. |
| UI-USER-01 — Hồ sơ và mật khẩu | `/profile` | STUDENT / INSTRUCTOR / ADMIN | AUTH-03/04 | Không có chỉnh role/status trong form. Đổi mật khẩu thu hồi phiên theo chính sách; hướng dẫn đăng nhập lại. |

### 03 — Lộ trình học tập

[**Mở wireframe desktop/mobile (SVG)**](wireframes/03-learning-path.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-PATH-01 — Danh sách lộ trình | `/app/paths` | STUDENT / INSTRUCTOR | PATH-01/05 | Tất cả tài nguyên theo owner; xác nhận xóa, giữ filter khi quay lại. |
| UI-PATH-02 — Form tạo / sửa lộ trình | `/app/paths/new` · `/app/paths/:pathId/edit` | STUDENT / INSTRUCTOR | PATH-01/02; BR-02 | Không tự lưu khi chọn AI; kiểm tra title, độ dài, giới hạn theo BR-02. |
| UI-PATH-03 — Xem và sửa bản nháp AI | `/app/paths/new (bước preview)` | STUDENT / INSTRUCTOR | PATH-02/03; NFR-05 | Dùng draft local trong form; xác nhận lưu path + items nguyên tử theo [PATH-02](API_SPECIFICATION.md#ai-learning-path), không tự lưu bản nháp. |
| UI-PATH-04 — Chi tiết và tiến độ | `/app/paths/:pathId` | STUDENT / INSTRUCTOR | PATH-03/04; BR-09/10 | Số % do server tính; topic dùng ID thống nhất; reorder/confirm API chờ #4 chốt; không tự tạo endpoint. |

### 04 — Ghi danh và học khóa học

[**Mở wireframe desktop/mobile (SVG)**](wireframes/04-course-learning.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-LEARN-01 — Khóa học đã ghi danh | `/app/enrollments` | STUDENT / INSTRUCTOR | COURSE-05/06 | Khóa đã archive: học viên cũ vẫn đọc nếu có quyền. Không đăng ký trùng. |
| UI-LEARN-02 — Bài học và tiến độ | `/app/courses/:courseId/lessons/:lessonId` | STUDENT / INSTRUCTOR | COURSE-05/06 | Backend kiểm tra enrollment, owner/course và lesson. 403 sai role; 404 tài nguyên không có quyền nhìn thấy. |

### Knowledge Library Core

[Route thực tế](../../frontend/src/app/router/app-routes.tsx) · [UI](../../frontend/src/features/library) · [API](API_SPECIFICATION.md#knowledge-library-core). [LIB-06](API_SPECIFICATION.md#document-processing-core) có trích xuất, retry và [lập chỉ mục theo yêu cầu](API_SPECIFICATION.md#lập-chỉ-mục-ai). Smart Notes có phạm vi riêng ở mục 06.

| Màn hình | Hành vi nghiệm thu #21–22 |
|---|---|
| `/app/library` | STUDENT/INSTRUCTOR mở từ Sidebar hoặc lối tắt Dashboard. Tìm tên và lọc thẻ, loại tệp, trạng thái. Điện thoại thu gọn bộ lọc. URL giữ điều kiện và trang khi đi đến chi tiết rồi quay lại. Thứ tự mới nhất trước. Có trạng thái chờ, trống, lỗi và thử lại. |
| `/app/library/upload` | Chọn một file bằng bàn phím hoặc kéo thả. PDF tối đa 100 trang hoặc TXT UTF-8, tối đa 10 MiB. Sửa tiêu đề và chọn thẻ. Hiện trạng thái chờ thật cùng thông báo lưu cá nhân, chưa gửi đến AI. Lỗi giữ tệp để thử lại. |
| `/app/library/:documentId` | Hiện trạng thái thực, loại, tên, kích thước, thời gian và thẻ. Theo dõi trích xuất, hiển thị văn bản dạng text, báo lỗi và cho thử lại khi còn lượt. Có thể tải bản gốc, sửa metadata, xác nhận xóa. Cảnh báo khi điều hướng có thay đổi chưa lưu. Xóa không làm mất tài nguyên học tập độc lập. |
| `/app/library/tags` | Tạo và đổi tên thẻ. Xác nhận gỡ thẻ khỏi mọi tài liệu trước khi xóa. Giải thích thẻ khác chủ đề học tập. |

Danh sách và chi tiết hiển thị **Đã tải lên**, **Đang trích xuất**, **Đã trích xuất, chờ lập chỉ mục**, **Đang lập chỉ mục AI**, **Đã sẵn sàng** hoặc **Xử lý thất bại**. Ba bước PROCESSING phân biệt bằng `chunkCount` và `indexing`. Chỉ cập nhật định kỳ mỗi 3 giây khi còn mục UPLOADED, đang trích xuất hoặc đang lập chỉ mục trên trang đang xem. Dừng ở lỗi truy vấn, khi sửa metadata, chờ xác nhận, FAILED hoặc READY. Vùng trạng thái chi tiết thông báo thay đổi cho trình đọc màn hình. Văn bản dài có thể cuộn bằng bàn phím.

[Chi tiết tài liệu](../../frontend/src/features/library/DocumentView.tsx) chỉ hiện **Lập chỉ mục AI** khi đang chờ và `indexingAvailable=true`. Nếu AI tắt hoặc tài liệu nằm ngoài mốc Development, giải thích tình trạng và vẫn cho đọc, tải, sửa, xóa. Trước khi gửi, hiển thị số đoạn và mục đích tìm kiếm. Hộp thoại nêu rõ tiêu đề, toàn bộ văn bản trích xuất, Google Gemini, khả năng sử dụng dữ liệu và con người xem xét trên gói miễn phí. Chỉ dùng tài liệu mẫu được phép. Mặc định focus **Hủy**. **Đồng ý gửi** khóa thao tác khi chờ, gửi xác nhận và thời điểm cập nhật đã xem. HTTP 202 chỉ xác nhận nhận việc. UI đọc lại trạng thái từ API, giữ hướng dẫn duy trì phiên và không tự mở Tutor.

Hộp thoại giữ ID và `updatedAt` lúc mở. Nếu GET trả bản khác, đóng hộp thoại và nhắc xem lại. Sau 409, làm mới dữ liệu và chờ thao tác mới. Nhấn đúp chỉ gửi một POST. Tải lại giữa lúc lập chỉ mục tiếp tục đọc GET. Khi `indexingBusy=true`, hiển thị **AI đang bận**, dừng polling và cho chủ sở hữu xác nhận lại mà vẫn giữ lượt. Nếu nguồn sai, giải thích rằng các đoạn trích không khớp văn bản và giữ nút tải bản gốc.

Ở chi tiết FAILED, giải thích cách đổi PDF scan sang bản có chữ, chia tệp quá dài hoặc thử lại khi gặp lỗi tạm thời. Giữ thao tác tải xuống. Chỉ hiện **Thử lại** khi `canRetry=true`, khóa nút trong lúc gửi, không tự gửi lại khi mất mạng. Làm mới cache danh sách và chi tiết theo tài khoản sau yêu cầu. Cho phép xem văn bản đã lưu nếu lỗi ở bước lập chỉ mục. Retry sau lỗi embedding dùng một lượt và đưa tài liệu về chờ xác nhận mới.

[Query và mutation](../../frontend/src/features/library/library-data.ts) dùng khóa theo ID, role và tham số tài nguyên. AuthProvider xóa cache khi mất phiên hoặc đổi tài khoản. [Client](../../frontend/src/lib/api/api-client.ts) gửi FormData hoặc nhận Blob đã kiểm tra. Grant chỉ đi qua body có Bearer, URL blob được thu hồi sau tải. Liên kết ghi chú thực hiện trong trình soạn Markdown.

### 05 — Thư viện kiến thức

[**Mở wireframe desktop/mobile (SVG)**](wireframes/05-knowledge-library.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-LIB-01 — Danh sách tài liệu | `/app/library` | STUDENT / INSTRUCTOR | LIB-02/04 | Chỉ list của owner; trạng thái do server trả; filter rõ khi không có kết quả. |
| UI-LIB-02 — Tải tài liệu lên | `/app/library/upload` | STUDENT / INSTRUCTOR | LIB-01/06; BR-05 | Giới hạn phải được BE kiểm tra. Upload trả 201 UPLOADED, retry hợp lệ trả 202. READY do server xác nhận. |
| UI-LIB-03 — Chi tiết, sửa và xử lý | `/app/library/:documentId` | STUDENT / INSTRUCTOR | LIB-02/03/06 | Xóa chặn retrieval ngay; giữ tài nguyên phát sinh theo BR-06, nguồn mất được đánh dấu; không public URL. |
| UI-LIB-04 — Quản lý tag | `/app/library/tags` | STUDENT / INSTRUCTOR | LIB-04; API tags | Tag cá nhân; hành vi chi tiết khi xóa tag chốt tại #4 và #22 (CORE-10). |

### 06 — Ghi chú cá nhân

[**Mở wireframe desktop/mobile (SVG)**](wireframes/06-notes.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-NOTE-01 — Danh sách ghi chú | `/app/notes` | STUDENT / INSTRUCTOR | LIB-05 | Danh sách riêng theo người dùng, phân trang 20 mục, mới sửa trước. MVP bỏ ô tìm kiếm. |
| UI-NOTE-02 — Chi tiết / biên tập ghi chú | `/app/notes/new` · `/app/notes/:noteId` | STUDENT / INSTRUCTOR | LIB-05, BR-06 | Tài liệu cùng chủ sở hữu, xem trước an toàn và xác nhận trước khi bỏ thay đổi. |

**Smart Notes Core #23** · [UI](../../frontend/src/features/notes) · [API](API_SPECIFICATION.md#smart-notes-core) · [Kiểm thử](../development/TESTING_GUIDE.md#smart-notes-core).

- Sidebar mở **Ghi chú** trong không gian học tập. Danh sách hiển thị tiêu đề, tên tài liệu nếu có, thời gian cập nhật và phân trang. Mở tiêu đề hoặc chọn **Sửa** để đọc và sửa trên cùng màn hình. Có trạng thái tải, trống, lỗi và thử lại.
- Trình soạn có tiêu đề 1–150 ký tự, bộ chọn tài liệu từ `GET /documents` theo trang và vùng Markdown tối đa 32 KiB UTF-8. Hai cột soạn và xem trước xếp dọc trên màn hình hẹp. Có thể ghi chú độc lập khi danh sách tài liệu gặp lỗi.
- [Renderer](../../frontend/src/features/course/CourseMarkdown.tsx) hỗ trợ tiêu đề, chữ đậm, danh sách, mã và liên kết HTTPS qua [safeHttpsUrl](../../frontend/src/features/course/course-data.ts). HTML được hiển thị dưới dạng chữ. Không thực thi script, event handler, URL JavaScript hoặc tải ảnh ngoài.
- Chọn **Không liên kết tài liệu** để gỡ liên kết. Sau khi xóa tài liệu, trường nguồn hiển thị cùng trạng thái này. Schema không phân biệt ghi chú từng mất nguồn với ghi chú chưa từng liên kết. Nếu nguồn mới chọn bị xóa khi đang soạn, giữ bản nháp và hướng dẫn bỏ liên kết khi lưu gặp 404.
- Lưu thành công trở về danh sách. Lỗi ghi giữ nội dung trên trang. Không tự gửi lại mutation. Sau lỗi 401, lần thử lại do người dùng yêu cầu sẽ kiểm tra phiên và danh tính bằng `GET /auth/session` trước khi ghi. Xóa có xác nhận riêng ở danh sách và trình soạn. [Chặn điều hướng](../../frontend/src/features/course/course-navigation.ts) cảnh báo khi còn thay đổi hoặc đang gửi. Cache theo ID và vai trò. Khi đổi tài khoản, trình soạn được khởi tạo lại. Không ghi bản nháp vào lưu trữ trình duyệt.

### 07 — Gia sư AI có trích dẫn

[**Mở wireframe desktop/mobile (SVG)**](wireframes/07-ai-tutor.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-TUTOR-01 — Danh sách và tạo hội thoại | `/app/tutor` | STUDENT / INSTRUCTOR | AI-01/04 | Một hội thoại chọn đúng một tài liệu READY thuộc owner. Không cho chọn tài liệu PROCESSING/FAILED. |
| UI-TUTOR-02 — Hỏi đáp và nguồn | `/app/tutor/:conversationId` | STUDENT / INSTRUCTOR | AI-02/03/04/05; NFR-05 | Không bịa citation; TXT không gán trang giả; xóa tài liệu thì chặn retrieval. Không hiển thị trả lời giả thành công. |

[Danh sách](../../frontend/src/features/tutor/TutorList.tsx) tìm theo tiêu đề, phân trang và xác nhận trước khi xóa. Tạo mới từ bộ chọn tìm kiếm tài liệu READY hoặc từ **Hỏi Gia sư AI** trong Thư viện. Chỉ ghi sau khi người học bấm **Tạo hội thoại**.

[Hội thoại](../../frontend/src/features/tutor/TutorChat.tsx) hiển thị tiêu đề, tài liệu, lịch sử mới nhất và nút tải thêm tin cũ. Gợi ý chỉ soạn nháp. Trước lần gửi đầu, hộp thoại ưu tiên **Hủy**, nêu câu hỏi, phạm vi gửi cho Google Gemini và lưu ý gói miễn phí. Chấp thuận chỉ tồn tại trong bộ nhớ của màn hình, gắn với người dùng, phiên, hội thoại và nguồn. Các lượt sau vẫn có chỉ báo và gửi xác nhận rõ ràng. Lỗi đã xác định giữ nháp để người học chủ động thử lại.

Nếu chưa rõ lượt gửi đã được lưu hay chưa, giao diện khóa gửi và cho **Kiểm tra lại lịch sử** hoặc tải tin cũ. Chỉ tin USER có đúng [biên nhận UUIDv8](API_SPECIFICATION.md#gia-sư-ai) mới xác nhận lượt đang chờ. Đọc lịch sử trống vẫn giữ khóa. Để tạo lượt mới khi chưa tìm thấy biên nhận, người học phải chọn **Bỏ theo dõi lượt này**, xác nhận riêng rồi tự gửi. Lượt cũ vẫn có thể hoàn tất và lượt mới có thể tiêu thêm hạn mức.

[Trạng thái chờ](../../frontend/src/features/tutor/pending-turn.ts) chỉ lưu `requestKey` trong `sessionStorage` của tab theo người dùng và hội thoại. Tải lại trang chỉ đọc lịch sử. Nếu trình duyệt chặn lưu trữ, khóa chỉ tồn tại trong bộ nhớ đến khi tải lại trang. Đăng xuất, đổi tài khoản hoặc xóa hội thoại sẽ dọn khóa tương ứng.

Câu trả lời hiển thị dạng văn bản. Nút mở đoạn gốc gọi [API kiểm quyền](API_SPECIFICATION.md#gia-sư-ai), đánh dấu quote, cho soạn câu hỏi giải thích. Xóa tài liệu tại tab khác thông báo làm mới qua BroadcastChannel, kiểm tra lại khi trở về tab và định kỳ. Mất nguồn ẩn trích dẫn và khóa gửi. Xóa lịch sử riêng trong danh sách.

### 08 — Quiz: tạo, luyện tập và kết quả

#### Quiz Core

Phạm vi #29 gồm [danh sách và chi tiết](../../frontend/src/features/quiz/Quizzes.tsx) cùng [trình soạn](../../frontend/src/features/quiz/Editor.tsx) dưới LearnerLayout cho STUDENT và INSTRUCTOR. Người dùng có thể tìm theo tên, lọc độ khó, phân trang, tạo, sửa và xác nhận xóa. Chi tiết `/app/quizzes/:quizId` mở từng lời giải theo yêu cầu. Không có nút nộp bài, điểm số hay lịch sử trong #29. UI-QUIZ-03/04 bên dưới là kế hoạch #31/#32.

- Tại `/app/quizzes/new`, chế độ thủ công luôn dùng được. [Chế độ AI](../../frontend/src/features/quiz/Generator.tsx) có tìm kiếm tài liệu READY, số câu, độ khó và xác nhận riêng trước khi gửi. Hủy trước xác nhận không tạo request. Xem lại trang PDF hoặc trích đoạn TXT, sửa từng câu và xác nhận lưu. Chọn lại nguồn khi có nháp cần xác nhận bỏ nháp cũ.
- Trình soạn dùng bốn ô A–D, một nhóm radio chưa chọn sẵn khi thêm câu, lời giải và TopicPicker. Đổi chỗ lựa chọn giữ đúng chỉ số. Báo lỗi gần trường và đánh dấu câu cần sửa. Chặn rời trang khi còn thay đổi. Xung đột PATCH yêu cầu người dùng xác nhận trước khi tải bản mới.
- Query theo user và role. Không lưu bản nháp, đoạn gốc hoặc proof trong bộ nhớ bền vững của trình duyệt. Chỉ lưu khóa tạo đang chờ theo người dùng, role và thao tác trong sessionStorage. Nếu storage bị chặn, đối soát chỉ khả dụng trong bộ nhớ của màn hình hiện tại. [Quy tắc đối soát](API_SPECIFICATION.md#quiz-core).

#### Quiz Attempts

[UI-QUIZ-03](../../frontend/src/features/quiz/Player.tsx) dùng LearnerLayout cho STUDENT và INSTRUCTOR. Từ danh sách hoặc trang quản lý, chọn **Bắt đầu làm bài** để tạo một lượt và chuyển đến `/app/quiz-attempts/:attemptId`. Không gửi POST khi chỉ mở trang. Màn hình lấy dữ liệu theo hợp đồng [Quiz Attempts](API_SPECIFICATION.md#quiz-attempts) và không lấy chi tiết của trình soạn.

- Chọn một đáp án A–D bằng chuột hoặc bàn phím, đổi hoặc xóa trước khi nộp. Chọn số câu hoặc nút trước/sau để chuyển câu. Dấu ✓ cho biết đã trả lời. Hộp xác nhận cho biết số câu bỏ trống tính sai. Hủy giữ nguyên lựa chọn.
- Khi mất phản hồi, kiểm tra GET hoặc gửi lại cùng khóa. Trong tab, payload nộp được giữ nguyên đến khi xác nhận. GET IN_PROGRESS chưa loại trừ khả năng yêu cầu trước đang xử lý. Sau reload, người dùng có thể chủ động chọn lại trên cùng lượt nếu vẫn chưa thấy kết quả. Lần ghi thành công đầu tiên có hiệu lực. Không tự nộp.
- [Bộ nhớ phía client](../../frontend/src/features/quiz/attempt-data.ts) tách theo người dùng, role và thao tác. sessionStorage chỉ lưu UUID để khôi phục. Khi bị chặn chỉ còn bộ nhớ của tab hiện tại. Tải lại làm mất lựa chọn chưa gửi. Cảnh báo khi rời trang còn thay đổi.
- Sau nộp chỉ hiện số đúng/tổng, phần trăm tối đa hai chữ số thập phân, số bỏ trống và thời gian theo địa phương. Giữ đường về danh sách kể cả khi nguồn đã xóa. Tổng kết có liên kết đến chi tiết và lịch sử.

#### Quiz Results

[UI-QUIZ-04](../../frontend/src/features/quiz/Results.tsx) dùng LearnerLayout cho STUDENT và INSTRUCTOR. [Hợp đồng kết quả](API_SPECIFICATION.md#quiz-results) và [kiểm thử T17](../development/TESTING_GUIDE.md#quiz-results).

- Từ danh sách hoặc tổng kết, **Lịch sử làm bài** mở `/app/quiz-attempts?page=1`. Mỗi trang tối đa 20 lượt đã nộp, mới nhất trước. Mỗi thẻ có tiêu đề, độ khó, thời gian, tỷ lệ, số câu đúng và **Xem kết quả**. Phân biệt tài khoản chưa nộp, trang vượt phạm vi và lỗi tải. Back/Forward dùng số trang trên URL.
- **Xem chi tiết kết quả** mở `/app/quiz-attempts/:attemptId/result`. Hiển thị điểm server theo vi-VN, tối đa hai chữ số thập phân, thời gian địa phương, đúng/tổng, số chọn sai và bỏ trống riêng. Mỗi câu có nhãn trạng thái, chủ đề, bốn lựa chọn, đáp án đúng, lựa chọn thực tế nếu có và lời giải. Lọc tại chỗ giữ nguyên số thứ tự. Lượt chưa nộp chỉ có đường quay lại làm bài. Khi Quiz mất, hiện nhãn đã xóa và giữ lịch sử, kết quả cùng thao tác luyện lại.
- **Luyện lại X câu chưa đúng** xác nhận tạo lượt riêng gồm cả sai và bỏ trống. Hủy không gửi yêu cầu. Đúng hết thì ẩn thao tác. [Hook mở lượt](../../frontend/src/features/quiz/use-start.ts) khóa thao tác trước khi tính mã, chờ phản hồi và bỏ qua callback khi rời trang. Mất phản hồi thì **Kiểm tra lượt làm bài** hoặc **Gửi lại yêu cầu** dùng cùng mã. Chỉ xóa mã sau khi ID và DTO khớp. Lượt đã nộp mở lại tổng kết.
- [Dữ liệu lượt làm](../../frontend/src/features/quiz/attempt-data.ts) tách truy vấn lịch sử, kết quả và Player theo tài khoản, vai trò, trang hoặc ID. Làm mới sau nộp. Không hiện dữ liệu cũ khi bị từ chối. sessionStorage chỉ chứa UUID lượt nguồn và UUIDv4 yêu cầu theo thao tác. Nếu trình duyệt chặn lưu, bộ nhớ tạm chỉ bảo đảm trong phiên trang hiện tại. Đóng hoặc tải lại trang có thể làm mất mã chưa xác nhận.

[**Mở wireframe desktop/mobile (SVG)**](wireframes/08-quiz.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-QUIZ-01 — Danh sách Quiz | `/app/quizzes` | STUDENT / INSTRUCTOR | QUIZ-01/02/04 | Chỉ Quiz cá nhân; chỉ draft AI đã xác nhận mới xuất hiện ở danh sách. |
| UI-QUIZ-02 — Trình biên tập Quiz | `/app/quizzes/new` · `/app/quizzes/:quizId/edit` | STUDENT / INSTRUCTOR | QUIZ-01/02; BR-07 | AI preview trước lưu; validate schema/topic/nguồn; không lưu dở dang. Editor được xem đáp án, player không. |
| UI-QUIZ-03 — Màn hình làm bài | `/app/quiz-attempts/:attemptId` | STUDENT / INSTRUCTOR | QUIZ-03; BR-07 | Player DTO không có đáp án hay lời giải. Khóa double submit; server chấm và ghi một lần, không nhận điểm client. |
| UI-QUIZ-04 — Kết quả và lịch sử | `/app/quiz-attempts` · `/app/quiz-attempts/:attemptId/result` | STUDENT / INSTRUCTOR | QUIZ-04; ANA-02 | Snapshot và kết quả cũ không đổi khi Quiz gốc sửa/xóa; route kết quả chỉ sau trạng thái đã nộp. |

### 09 — Flashcards và ôn tập cách quãng

**Trạng thái FLASH-01.** [Danh sách và chi tiết](../../frontend/src/features/flashcard/Decks.tsx) và [trang tạo bộ](../../frontend/src/features/flashcard/NewDeck.tsx) chạy cho STUDENT/INSTRUCTOR. Danh sách tìm theo tên và phân trang. Chi tiết phân trang riêng. Sửa hoặc xóa cần quyền trên tài nguyên. Xóa thẻ và bộ đều cần xác nhận trong hộp thoại.

- Tiêu đề bộ đi kèm số thẻ. **Thêm thẻ** là thao tác chính. **Đổi tên** và **Sửa thẻ** dùng nút phụ. Các nút xóa có biểu tượng thùng rác và nền đỏ nhạt. Hàng **Tài liệu nguồn** mở chi tiết tài liệu trong Thư viện. Khi không có nguồn hoặc tài liệu đã bị xóa, hàng này hiện **Không có nguồn liên kết** và không còn liên kết.
- [Mặt thẻ](../../frontend/src/features/flashcard/FlashcardFace.tsx) mặc định hiển thị câu hỏi. Nhấn vào thẻ hoặc **Lật thẻ**, hoặc đưa focus đến thẻ rồi nhấn Enter hay Space để chuyển giữa câu hỏi và đáp án. Mỗi thẻ tự quản lý mặt đang hiện trong bộ nhớ. Khi tải lại, đổi bộ, đổi tài khoản hoặc chuyển trang, các thẻ mới mở ở mặt trước. Lật thẻ không ghi dữ liệu. Khi soạn, sửa hoặc xem trước bản nháp, cả hai trường vẫn hiển thị.

- Tạo thủ công cho phép bộ trống, liên kết tài liệu tùy chọn và thêm thẻ sau. Mỗi thẻ dùng chủ đề có sẵn hoặc nhãn mới theo Learning Path. Chỉ chế độ AI phụ thuộc cờ của server.
- Có thể mở từ tài liệu READY hoặc tìm theo tên trong danh sách nguồn. Chọn 1–50 thẻ, xem phạm vi dữ liệu, số lượt tối đa và xác nhận gửi cho Google Gemini. Hủy trước khi gửi không dùng lượt. Dừng khi đang tạo không hoàn lượt đã gửi. Không tự chạy khi mở trang hoặc tải lại.
- Bản nháp nằm trong bộ nhớ. Chọn số thẻ để xem hai mặt, chủ đề, đoạn gốc và trang PDF nếu có. Có thể chỉnh, thêm hoặc bỏ thẻ trước khi xác nhận lưu. Theo dõi nguồn khi quay lại tab, sau thông báo xóa và định kỳ 15 giây. Ẩn đoạn và khóa lưu khi mất nguồn hoặc phiên bản thay đổi.
- [Lớp dữ liệu](../../frontend/src/features/flashcard/flashcard-data.ts) tách cache theo tài khoản và vai trò. Rời trang khi còn sửa cần xác nhận. Khi tạo bộ hoặc thêm thẻ, `sessionStorage` chỉ giữ `requestKey` theo tài khoản, vai trò và bộ đích nếu có. Nếu trình duyệt chặn lưu trữ, mã chỉ còn trong bộ nhớ đến khi rời trang.
- Khi mất phản hồi, chọn **Kiểm tra kết quả** để đối chiếu ID bằng GET. Nếu chưa thấy bản ghi, lần lưu trước có thể vẫn đang xử lý. Người dùng có thể kiểm tra lại hoặc chủ động gửi lại với cùng khóa. Tải lại trang, GET rỗng, lỗi GET hoặc lỗi của lần gửi sau (kể cả 429) đều giữ khóa đang đối soát. Chỉ kết thúc đối soát khi POST trả về đúng ID hoặc GET tìm thấy ID đó.

**Ôn tập #33.** [Dashboard và danh sách bộ thẻ](../../frontend/src/features/flashcard/DueEntry.tsx) dùng tổng từ server, tách riêng trạng thái đang tải, lỗi có thể thử lại và số 0. Khi không có ghi danh, người học vẫn mở được phiên ôn. Giao diện theo dõi số thẻ khi mở, khi trở lại tab, sau thay đổi và định kỳ 15 giây.

- [Phiên ôn](../../frontend/src/features/flashcard/Review.tsx) lấy tối đa 20 thẻ đầu theo hạn, giữ thứ tự trong bộ nhớ. Mỗi lượt bắt đầu ở câu hỏi. Chỉ sau khi lật mới chọn được Học lại, Khó, Tốt hoặc Dễ. Chỉ chuyển thẻ sau khi xác nhận biên nhận. Học lại xếp thẻ về cuối phiên với biên nhận mới, kể cả phiên chỉ có một thẻ. Ba mức còn lại tăng số thẻ hoàn thành.
- Lịch Học lại dự phòng là 10 phút tính từ lúc đánh giá. Khó, Tốt và Dễ lần lượt là 1, 3 và 7 ngày. Thoát không ghi thêm. Phiên mới và **Ôn tiếp** lấy lại trang đầu từ server để tránh bỏ sót thẻ. Khi thẻ đã thay đổi hoặc không còn khả dụng, tải lại danh sách, không tự tính hoàn thành.
- [Khôi phục](../../frontend/src/features/flashcard/review-data.ts) giữ ID thẻ, phiên bản, rating, khóa và ID lượt AGAIN nếu có trong sessionStorage theo tài khoản và vai trò. Không lưu mặt thẻ. Khi mất phản hồi, kể cả gặp 429 sau đó, người học gửi lại đúng đánh giá để xác nhận. Nếu thẻ có thể đã bị xóa hoặc sửa, chọn **Kiểm tra trạng thái thẻ** theo [hợp đồng](API_SPECIFICATION.md#ôn-tập-thẻ-ghi-nhớ). Khi trình duyệt chặn lưu trữ, chỉ giữ trong bộ nhớ đến lúc tải lại. Đóng tab có thể mất thông tin đối chiếu.

[**Mở wireframe desktop/mobile (SVG)**](wireframes/09-flashcards.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-FLASH-01 — Danh sách bộ thẻ | `/app/flashcards` | STUDENT / INSTRUCTOR | FLASH-01/03 | Due cards từ server theo owner, sắp theo due_at; không tự tính số đến hạn trên FE. |
| UI-FLASH-02 — Chi tiết / biên tập bộ thẻ | `/app/flashcards/new` · `/app/flashcards/:deckId` | STUDENT / INSTRUCTOR | FLASH-01; BR-08/10 | Có thể chỉnh AI draft trước lưu; dùng topic ID owner; xác nhận xóa. |
| UI-FLASH-03 — Phiên ôn thẻ | `/app/flashcards/review` | STUDENT / INSTRUCTOR | FLASH-02/03; BR-08 | Chỉ hiện nút rating sau khi lật; server quyết định due_at. Request key ổn định cho retry, khóa double click. |

### 10 — Phân tích học tập

#### Learning Analytics

[Trang Analytics](../../frontend/src/features/analytics/Analytics.tsx) mở từ menu **Phân tích học tập** tại `/app/analytics` cho STUDENT và INSTRUCTOR. Giữ [Tổng quan học tập](#learner-dashboard-core) tại `/app`. Wireframe và bảng baseline phía dưới mô tả cả phần roadmap. #34 chỉ triển khai ANA-01/04.

- Bốn thẻ hiển thị tiến độ lộ trình và khóa học kèm progress có tên, độ chính xác toàn lịch sử, số thẻ đến hạn. Hiển thị phần trăm theo vi-VN tối đa hai chữ số thập phân. Phân biệt chưa có dữ liệu với 0%, chưa có thẻ với không có thẻ đến hạn. Liên kết đến lộ trình, ghi danh, lịch sử làm bài và ôn tập hoặc danh sách thẻ.
- Thông báo chưa đo thời gian học. Nhóm nút 7 ngày và 30 ngày dùng aria-pressed, điều khiển bằng Tab, Enter và Space. Chỉ danh sách hoạt động thay đổi theo bộ lọc. Hiển thị giờ địa phương, tên hành động và tài nguyên. Liên kết được tạo từ loại sự kiện và UUID trong [DTO](../../frontend/src/features/analytics/analytics-data.ts). Báo khi chỉ hiển thị 20 mục gần nhất.
- URL hỗ trợ tải lại và Back/Forward. Tham số lạ hoặc trùng dùng mặc định 7 ngày ở UI. Khóa truy vấn tách theo tài khoản, role và days. Hủy yêu cầu cũ khi chuyển cửa sổ thời gian. Đọc mới khi vào trang hoặc trở lại cửa sổ. Không hiển thị dữ liệu cũ khi đang xác minh quyền, lỗi hay đổi bộ lọc. Không lưu vào web storage. Thử lại mạng bằng thao tác chủ động, 401 cần xác thực, 403 báo không có quyền.

##### Topic Analytics

[Kết quả theo chủ đề](../../frontend/src/features/analytics/TopicStatsPanel.tsx) nằm sau đề xuất ôn tập, trước hoạt động. [Dữ liệu #35](../../frontend/src/features/analytics/topic-data.ts) đọc từng trang 8 chủ đề. Bộ lọc Toàn bộ / 7 ngày / 30 ngày dùng aria-pressed và state riêng, đổi kỳ về trang đầu. Tải lại trang mặc định Toàn bộ. Lọc hoạt động bằng URL vẫn độc lập. Nếu tổng giảm thì lùi về trang hợp lệ.

Bảng có caption, đầu hàng và đầu cột, chuyển thành các nhóm dọc trên mobile. Hiển thị đúng / đã trả lời, tỷ lệ tối đa hai chữ số thập phân và nhãn văn bản. Nếu làm tròn lên sát ngưỡng, hiển thị < 60% hoặc < 80%. Không có chủ đề khác với chủ đề 0/0. Mẫu 0 hiển thị “Chưa có dữ liệu”, dưới 5 mẫu ghi “Chưa đủ dữ liệu”. Từ 5 mẫu áp dụng Cần củng cố, Luyện thêm, Kết quả tốt theo [BR-09](API_SPECIFICATION.md#topic-analytics).

### Review Recommendations

[Đề xuất ôn tập](../../frontend/src/features/analytics/RecommendationsPanel.tsx) nằm dưới các chỉ số trên `/app/analytics`. Đọc [API riêng](API_SPECIFICATION.md#review-recommendations) theo tài khoản và vai trò. Toàn bộ lịch sử đến mốc server được dùng cho chủ đề, độc lập hai bộ lọc 7/30. Tải lại khi quay lại trang hoặc lấy lại focus. Hủy yêu cầu khi rời trang. Tách tải, lỗi và thử lại khỏi bảng chủ đề và hoạt động.

- Có thẻ đến hạn thì hiện tổng và “Ôn tập ngay” đầu tiên, mở hàng đợi chung #33. Mỗi nhóm chủ đề ghi rõ tỷ lệ, đúng / đã trả lời và nhãn Cần củng cố. Nếu trên 5 nhóm thì hiện cả tổng và giới hạn.
- Liên kết có tên hành động và tiêu đề thật. Mở kết quả để tự xác nhận luyện lại **mọi** câu sai và bỏ trống của lượt #32. Các đích khác mở chi tiết bài, bộ thẻ hoặc tài liệu. Không tự bắt đầu, nộp, đánh giá, tạo chỉ mục hay tải tệp.
- Khi thiếu đích, hiển thị số liệu và giải thích. Khi cả hai tổng bằng 0, hiển thị “Chưa có hoạt động cần ưu tiên ôn tập”. Không suy ra mức thành thạo. Dùng [quy tắc định dạng #35](#topic-analytics), ngắt tiêu đề dài và cho phép đi bằng bàn phím.

Khóa truy vấn chứa ID, vai trò, kỳ, trang và giới hạn. Yêu cầu bị hủy khi rời trang hoặc đổi kỳ. Trạng thái tải, rỗng, lỗi và thử lại tách khỏi overview. Khi overview báo mất quyền, bảng bị ẩn. Không tự retry hoặc lưu kết quả vào Web Storage.

[**Mở wireframe desktop/mobile (SVG)**](wireframes/10-analytics.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-ANA-01 — Phân tích và đề xuất ôn tập | `/app/analytics` | STUDENT / INSTRUCTOR | ANA-01/02/03/04; BR-09 | Dưới 5 câu không gắn nhãn điểm yếu; accuracy null khi 0; >=5 mẫu áp dụng ngưỡng BR-09; không tạo số liệu bằng AI. |

### 11 — Không gian giảng viên

[**Mở wireframe desktop/mobile (SVG)**](wireframes/11-instructor.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-INS-01 — Khóa học của giảng viên | `/instructor/courses` | INSTRUCTOR | COURSE-02/04 | Chỉ owner; PUBLISHED cần reopen draft và xác nhận tạm ẩn; course đã có enrollment không hard-delete. |
| UI-INS-02 — Biên tập khóa học | `/instructor/courses/new` · `/instructor/courses/:courseId/edit` | INSTRUCTOR | COURSE-02/03 | Chỉ edit khi trạng thái cho phép; không thực thi HTML; reorder contract cần #4 thống nhất. |
| UI-INS-03 — Chi tiết và gửi kiểm duyệt | `/instructor/courses/:courseId` | INSTRUCTOR | COURSE-02/04; BR-03/04 | Không tự approve; PENDING khóa sửa; archive chặn ghi danh mới nhưng giữ quyền học viên cũ; server kiểm tra transition. |
| UI-INS-04 — Tiến độ học viên | `/instructor/courses/:courseId/students` | INSTRUCTOR | COURSE-07 | Không công khai email; không có truy cập dữ liệu học tập cá nhân ngoài tiến độ course được phép. |

### 12 — Không gian quản trị

[**Mở wireframe desktop/mobile (SVG)**](wireframes/12-admin.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-ADM-01 — Quản lý người dùng | `/admin/users` | ADMIN | AUTH-05/06; BR-13 | Server whitelist role/status, thu hồi phiên khi khóa; không cho self downgrade/last admin lock; không có mật khẩu/hash. |
| UI-ADM-02 — Hàng đợi kiểm duyệt | `/admin/courses` | ADMIN | COURSE-04 | Chỉ chức năng moderation; không thao tác như học viên hay chỉnh nội dung khóa học thay giảng viên. |
| UI-ADM-03 — Chi tiết kiểm duyệt | `/admin/courses/:courseId` | ADMIN | COURSE-04; BR-03 | Chỉ transition hợp lệ; ghi lý do, không tự động approve. Có quyền xem lesson trong phạm vi kiểm duyệt. |
| UI-ADM-04 — Thống kê quản trị | `/admin` | ADMIN | AUTH-05; quyền Admin §2 | Chỉ số tổng hợp theo API /admin/analytics; dữ liệu mẫu không phải kết quả đo thật. |

### 13 — Trạng thái dùng chung và khả năng truy cập

[**Mở wireframe desktop/mobile (SVG)**](wireframes/13-ui-states.svg).

| Screen ID / Màn hình | Route Frontend đề xuất | Actor | Truy vết yêu cầu | Quy tắc / điều kiện bàn giao |
| --- | --- | --- | --- | --- |
| UI-STATE-01 — Loading và Empty | Áp dụng các list/detail | Công khai / mọi actor | NFR-01/02; T23 | Đây là hai biến thể riêng, không xuất hiện cùng lúc; empty không được giả làm loading/error. |
| UI-STATE-02 — Lỗi form và thử lại | Áp dụng các form/mutation | Công khai / mọi actor | NFR-01/02; T23 | Biến thể error/success riêng; disabled khi đang gửi, báo trạng thái cho screen reader; retry theo tính idempotent. |
| UI-STATE-03 — Phiên và quyền truy cập | Áp dụng các route protected | Công khai / mọi actor | AUTH-06; NFR-03 | Các panel là biến thể độc lập; không render dữ liệu riêng trong khi kiểm tra session; BE mới là nguồn quyền. |

## 5. Trạng thái giao diện theo từng luồng chính

List/detail/form và các trạng thái khác được thiết kế theo cùng pattern trên desktop và mobile. Bảng dưới đây làm rõ biến thể dùng ở từng module (wireframe `13-ui-states.svg` minh họa chung; không cần nhân bản toàn bộ sheet cho mọi tình huống). Từng trường nhập phải có label thật, thông báo lỗi gắn đúng trường và giá trị được giữ khi lỗi có thể phục hồi.

| Luồng / Screen ID | List / Detail / Form | Loading | Empty | Error | Success / tiếp theo |
| --- | --- | --- | --- | --- | --- |
| Public / AUTH (`UI-PUB-*`, `UI-AUTH-*`) | Catalog, course detail, form đăng ký/login | Skeleton catalog/detail; đang gửi form | Không có khóa học / xóa filter | 409 email trùng; 401 sai thông tin; 429; 404 khóa không công khai | Đăng ký thành công → login; login → home hoặc return path hợp lệ |
| Profile (`UI-USER-01`) | Xem hồ sơ / edit / đổi mật khẩu | Chờ dữ liệu; khóa submit lặp | Placeholder avatar, trường tùy chọn trống | Lỗi trường / mật khẩu sai / phiên hết hạn | Toast hoặc status, reload dữ liệu; đổi mật khẩu theo quy tắc phiên |
| Path (`UI-PATH-*`) | List / detail / edit / AI draft / item form | Skeleton, sinh AI draft, lưu item | Tạo path; path chưa có item | 400, 404 owner, 429/timeout/JSON sai; giữ form | Xác nhận draft; hiển thị path và tiến độ từ server |
| Course (`UI-PUB-*`, `UI-LEARN-*`) | Catalog / detail / enroll confirmation / lesson | Tải list, bài, ghi danh / progress pending | Không có course đã ghi danh | 403 sai quyền, 404, conflict enrollment/state | Ghi danh một lần; xem bài, cập nhật/hoàn tác progress |
| Library (`UI-LIB-*`) | List / detail / upload / edit metadata/tag | Upload pending, PROCESSING, tải trích xuất | Upload tài liệu; không khớp filter | File không hợp lệ, PDF scan, FAILED, 404, retry có kiểm soát | Theo dõi UPLOADED/PROCESSING; chỉ READY mới mở Tutor/generate |
| Notes (`UI-NOTE-*`) | List / detail / editor | Tải và lưu Markdown | Tạo ghi chú | Lỗi title/owner/link, network; nội dung chưa lưu | Lưu và hiển thị preview an toàn |
| Tutor (`UI-TUTOR-*`) | List / form hội thoại / chi tiết chat | Đang lấy lịch sử / gửi câu hỏi | Chưa có hội thoại hoặc document READY | Thiếu căn cứ, nguồn mất, quota, provider timeout; không giả success | Hiển thị answer và nguồn được xác thực; giữ câu hỏi để retry nếu hợp lệ |
| Quiz (`UI-QUIZ-*`) | List / editor / attempt / result-history | Sinh draft, khởi tạo attempt, chờ chấm | Chưa có Quiz / chưa làm bài | Draft sai, timeout, 404, nộp lặp, conflict | Lưu draft đã confirm; server trả kết quả sau submit, luyện lại bằng attempt mới |
| Flashcards (`UI-FLASH-*`) | Deck list / editor / review | Tải thẻ/sinh draft/lưu review | Chưa có deck / không có due cards | Lỗi schema, network, owner, rating sai; không nhân đôi review | Lưu deck; lật/rate, hiển thị thẻ tiếp theo hoặc hết thẻ |
| Dashboard / Analytics (`UI-HOME-01`, `UI-ANA-01`) | Tổng hợp / topic detail trong trang / form lọc ngày | Skeleton metrics; thay filter | Chưa có dữ liệu; null accuracy; ít hơn 5 mẫu ghi rõ | Lỗi mạng, request không hợp lệ | Cập nhật metrics server và liên kết đề xuất có thật |
| Instructor (`UI-INS-*`) | Course list / detail / editor / moderation submit / student list | Tải, lưu, submit, đổi trạng thái | Chưa có course hoặc học viên | Không đủ lesson, sai owner, conflict/transition sai | Lưu DRAFT, PENDING khóa sửa, hiển thị trạng thái/lý do từ server |
| Admin (`UI-ADM-*`) | User list/detail edit tại hàng/dialog; moderation list/detail/form; usage tổng hợp | Loading danh sách, quyết định, mutation | Không có kết quả / không có course chờ duyệt | 403, 404, validation, không được khóa admin cuối, conflict state | Refresh danh sách và thông báo quyết định đã lưu |

### 5.1. Nguyên tắc form và lỗi

- Label hiển thị liên tục (không dùng placeholder thay label), trường bắt buộc có chữ hoặc dấu kèm giải thích. Dùng validation FE để hỗ trợ UX; BE vẫn là nơi quyết định dữ liệu hợp lệ. Ánh xạ `error.details[].field` nếu có theo hợp đồng #4; giữ dữ liệu người dùng, trừ trường nhạy cảm cần xóa theo chính sách. Không lộ stack trace, secret hay raw provider error; `requestId` dùng khi hỗ trợ nếu phù hợp.
- Pending: khóa nút submit hoặc action đang gửi, giữ nhãn có thể hiểu được. Loading và empty không thay thế lẫn nhau; khi retry cần kiểm tra mutation idempotency. Quiz submit và Flashcard review dùng cơ chế của server; không tự chấm hoặc ghi hai lần. Mutation thành công invalidate/refetch query liên quan.
- Xóa, archive, reopen draft, khóa user và moderation cần xác nhận, mô tả tác động; cancel giữ dữ liệu. Hành vi khi dữ liệu đã thay đổi xử lý conflict/refresh, không âm thầm overwrite. Form chưa lưu cần cảnh báo trước khi rời trang nếu có nguy cơ mất nội dung.
- Các trạng thái AI/document: UPLOADED, PROCESSING, READY, FAILED theo đặc tả; không giả định upload lập tức READY. Tách nguồn mất, thiếu căn cứ, quota 429 và lỗi provider; dữ liệu gửi provider phải có quyền sử dụng.

## 6. Responsive và khả năng truy cập (NFR-01 / T23)

Các mốc viewport dưới đây là **đề xuất thiết kế** để #6 triển khai và thử lại; không phải breakpoint đã quyết định trong mã nguồn.

| Kích thước kiểm tra đề xuất | Bố cục |
| --- | --- |
| 360–390 px (mobile) | Header/menu thu gọn, một cột; list dạng card, filter xếp gọn, input/action full-width khi phù hợp; chat và form không mất CTA, không cuộn ngang toàn trang. |
| 768 px (tablet) | Menu thu gọn hoặc sidebar tùy không gian, grid linh hoạt; không ẩn thông tin bắt buộc. |
| 1280–1440 px (desktop) | Sidebar + main content; list có thể dùng table; editor/detail chia vùng nội dung; chat có lịch sử và nội dung/nguồn. |

1. Dùng heading có thứ tự, `main`, `nav`, form semantic; `label` liên kết với input, lỗi gắn `aria-describedby`/`aria-invalid` khi thích hợp. Control dùng được bằng bàn phím, không dùng div click-only. Các thao tác icon phải có accessible name; trạng thái không chỉ phân biệt bằng màu.
2. Thứ tự Tab theo DOM/luồng nhìn; focus nhìn thấy rõ, không bị sticky header che. Khi submit có lỗi, focus lỗi đầu tiên hoặc error summary; khi route đổi, chuyển focus hợp lý đến heading. Khi mở dialog/menu, quản lý focus, Escape đóng khi thích hợp và trả focus về trigger. Không giữ keyboard trap ngoài dialog modal.
3. Đề xuất target thao tác mobile khoảng 44 px khi phù hợp; tách các hành động nguy hiểm khỏi nút chính; form hỗ trợ zoom, text wrap, label không bị cắt. Wireframe không phải kích thước CSS cuối cùng, các khối action gom nhiều nút chỉ biểu diễn nhóm hành động.
4. Loading/success/error dùng status hoặc live region phù hợp, không tự chuyển focus mỗi lần polling; quiz radio có group/legend, Flashcard lật bằng nút có nhãn, kết quả đúng/sai có chữ. Cần kiểm tra contrast và focus thực tế khi xây dựng theme/component.
5. Kiểm tra 360/390/768/1280 px, keyboard-only (Tab/Shift+Tab/Enter/Space/Escape), zoom, lỗi form, mạng lỗi, trạng thái rỗng, session hết hạn và truy cập route sai quyền. **T23 ở ứng dụng: NOT RUN** vì #5 chỉ thiết kế; phải thực hiện thật khi UI đã được xây dựng. Không tuyên bố đạt WCAG hoặc test bảo mật chỉ từ hình SVG.

## 7. Luồng demo ReactJS và luồng quản trị

### 7.1. Luồng chính — học, luyện tập và ôn tập

Dữ liệu minh họa: Student demo, mục tiêu ReactJS từ cơ bản, 30 ngày, 120 phút/ngày, PDF/TXT có quyền sử dụng. Không đưa email thật, token hoặc tài liệu học tập riêng vào repository. Các số liệu trong ví dụ chỉ phục vụ review thiết kế, không phải kết quả chạy AI.

```mermaid
flowchart TD
    A["Đăng ký / Đăng nhập"] --> B["Dashboard"]
    B --> C["Nhập mục tiêu ReactJS 30 ngày / 120 phút"]
    C --> D["AI draft / chỉnh sửa / xác nhận"]
    D --> E["Chi tiết lộ trình / tiến độ"]
    E --> F["Upload PDF hoặc TXT hợp lệ"]
    F --> G{"Tài liệu READY?"}
    G -->|Chưa| H["Đợi xử lý hoặc retry nếu FAILED"]
    H --> G
    G -->|Có| I["Tạo hội thoại / hỏi AI / xem nguồn"]
    I --> J["Sinh Quiz draft / sửa / lưu"]
    J --> K["Attempt / nộp / kết quả"]
    K --> L["Analytics: topic, số mẫu và đề xuất"]
    I --> FC["Tạo Flashcards / xác nhận"]
    FC --> L
    L --> M["Ôn thẻ đến hạn hoặc luyện topic"]
    M --> B
```

| Bước | Màn hình | Kiểm chứng mong đợi ở bản chạy được |
| --- | --- | --- |
| 1 | UI-AUTH-01/02 → UI-HOME-01 | Đăng ký role STUDENT, phiên hợp lệ, dashboard không lộ dữ liệu của người khác. |
| 2 | UI-PATH-02/03/04 | Draft chỉnh sửa được; confirm mới lưu; hoàn thành item làm cập nhật progress. |
| 3 | UI-LIB-02/03 | File hợp lệ private, trạng thái đúng; PDF scan báo không hỗ trợ; READY mới được dùng. |
| 4 | UI-TUTOR-01/02 | Chọn đúng một tài liệu, trả lời có nguồn thực; thiếu ngữ cảnh báo rõ. |
| 5 | UI-QUIZ-02/03/04 | Draft validate trước lưu; player không lộ đáp án; server chấm đúng một lần. |
| 6 | UI-ANA-01 | Topic có số mẫu; ít hơn 5 câu chưa đủ dữ liệu. Ví dụ 3/5 = 60% chỉ là minh họa. |
| 7 | UI-FLASH-02/03 → UI-HOME-01 | Tạo deck/card, due cards từ server, rating cập nhật lịch ôn; không lưu trùng. |

Theo BR-09, khi có ít nhất 5 câu đã trả lời trong topic: accuracy dưới 60% → củng cố; từ 60% đến dưới 80% → luyện thêm; từ 80% trở lên → kết quả tốt. Khi chưa có mẫu, accuracy là null; dưới 5 mẫu hiển thị chưa đủ dữ liệu.

Luồng lỗi khi AI không hoạt động: cho tạo Path/Quiz/Flashcards thủ công; không ghi bản nháp AI dở dang, không giả kết quả. Không dùng AI để chấm điểm hay sinh số liệu analytics.

### 7.2. Luồng Instructor / Admin / Student

```mermaid
flowchart LR
    I["Instructor: tạo DRAFT"] --> E["Thêm chapter / lesson"]
    E --> P["Submit: PENDING"]
    P --> M{"Admin kiểm duyệt"}
    M -->|Reject có lý do| R["REJECTED"]
    R --> I
    M -->|Approve| PUB["PUBLISHED / public catalog"]
    PUB --> S["Student / Instructor ghi danh"]
    S --> L["Đọc bài / cập nhật progress"]
    L --> V["Instructor owner xem tiến độ course"]
    PUB --> AR["Archive theo điều kiện"]
    AR --> OLD["Học viên cũ còn quyền; không ghi danh mới"]
```

Kiểm tra trực tiếp route khác role và dữ liệu owner khác; không xem chức năng Admin chỉ bằng việc ẩn menu. Instructor không tự approve course. Khi muốn sửa PUBLISHED phải xác nhận việc chuyển về DRAFT, tạm ẩn và kiểm duyệt lại. Course đã có enrollment không hard-delete. Luồng này là demo phụ, không thay thế luồng học tập AI chính.

## 8. Bàn giao kỹ thuật cho các Issue tiếp theo

| Issue / Owner | Đầu ra cần nhận hoặc phối hợp | Không tự quyết định trong #5 |
| --- | --- | --- |
| [#3 — Dev C](https://github.com/anyl-mely/brainspace/issues/3) | Entity/ownership, Topic ID, course/enrollment, path items, snapshot, due_at | Schema, unique, migration, vector dimension do #3/#8 xác nhận. |
| [#4 — Dev B](https://github.com/anyl-mely/brainspace/issues/4) | API contract và error DTO, pagination, role, nullability, mock payload, state transition | Route FE không tạo endpoint BE mới. Cần xác nhận reorder/confirm path và chapter/lesson, upload status ngay sau request (201/202, UPLOADED/PROCESSING), filter/search được hỗ trợ, tag deletion, payload progress và moderation. |
| [#6 — Dev A](https://github.com/anyl-mely/brainspace/issues/6) | Layout, navigation, route table, common components, mock contract và data client | Dựng React + TS/Vite/Router/Tailwind theo version pin; chưa coi mock là backend thật. |
| [#7 — Dev B](https://github.com/anyl-mely/brainspace/issues/7) | Health/API base và contract lỗi/validation | BE thực thi quyền, không tin role/owner client. |
| [#8 — Dev B](https://github.com/anyl-mely/brainspace/issues/8) | Provider/model, quota và timeout; dữ liệu hợp lệ | Không chốt quota/dimension/provider từ hình UI; hiển thị lỗi dựa trên API thật. |
| [#10 — Dev A](https://github.com/anyl-mely/brainspace/issues/10) | Identity/session/guard FE và BE | Chưa coi auth skeleton là login hoàn chỉnh; #13 làm session thật. |
| [#11](https://github.com/anyl-mely/brainspace/issues/11), [#12](https://github.com/anyl-mely/brainspace/issues/12) | CI checks, kiểm tra route reload/deployment | Bật required checks sau CI chạy thành công; chưa có bằng chứng build hoặc deploy ở #5. |

API tham chiếu theo [API Specification](API_SPECIFICATION.md), base `/api/v1`; các endpoint dưới đây là **contract dự thảo hiện có**, không phải URL FE mới hay API đã chạy. FE adapters/tên DTO cần #4 chốt.

| Màn hình / module | Nhóm endpoint hiện có (rút gọn, bỏ base `/api/v1`) |
| --- | --- |
| Auth / profile | `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/users/me`, `/users/me/change-password` |
| Course public và học | `/courses`, `/courses/:id`, `/courses/:id/enroll`, `/enrollments/me`, `/lessons/:id`, `/lessons/:id/progress` |
| Path | `/learning-paths`, `/learning-paths/:id`, `/learning-paths/generate`, `/learning-paths/:id/items`, `/learning-path-items/:id` |
| Library / Notes | `/documents`, `/documents/:id`, `/documents/:id/download`, `/documents/:id/retry`, `/documents/:id/index`, `/tags`, `/tags/:id`, `/notes`, `/notes/:id` |
| Tutor | `/conversations`, `/conversations/:id`, `/conversations/:id/messages` |
| Quiz | `/quizzes`, `/quizzes/generate`, `/quizzes/:id`, `/quizzes/:id/attempts`, `/quiz-attempts/:id`, `/quiz-attempts/:id/submit`, `/quiz-attempts`, `/quiz-attempts/:id/retry` |
| Flashcards | `/flashcard-decks`, `/flashcard-decks/generate`, `/flashcard-decks/:id`, `/flashcard-decks/:id/cards`, `/flashcards/:id`, `/flashcards/due`, `/flashcards/:id/reviews` |
| Learner analytics | `/analytics/overview`, `/analytics/topics`, `/analytics/recommendations` |
| Instructor | `/instructor/courses`, `/courses`, `/courses/:id`, `/courses/:id/chapters`, `/chapters/:id`, `/chapters/:id/lessons`, `/lessons/:id`, `/courses/:id/submit`, `/courses/:id/reopen-draft`, `/courses/:id/archive`, `/courses/:id/students/progress` |
| Admin | `/admin/users`, `/admin/users/:id`, `/admin/courses`, `/admin/courses/:id/status`, `/admin/analytics` |

**Phân chia component đề xuất cho #6:** `PublicLayout`, `LearnerLayout`, `InstructorLayout`, `AdminLayout`, `AuthGuard`, `RoleGuard`, `PageHeader`, `ResponsiveList`, `SearchFilters`, `FormField`, `Pagination`, `LoadingState`, `EmptyState`, `ErrorState`, `ConfirmDialog`, `StatusBadge`. Đây là tên định hướng, không phải component đã có. Các module tổ chức theo features như Implementation Guide; data server qua query hooks và API client chung, không hard-code nghiệp vụ trong component.

## 9. Review, kiểm thử thiết kế và nghiệm thu Issue #5

### 9.1. Checklist dành cho người review

| Mã review | Nội dung | Bằng chứng phải ghi nhận | Trạng thái lúc lập |
| --- | --- | --- | --- |
| UI-R01 | Sitemap/route bao phủ 4 actor và 7 module P0 | Đối chiếu §2–4 với Functional Specification và wireframe | Chờ nhóm review |
| UI-R02 | Guard đúng role/ownership; Admin không học như learner | Review §2/3 và các route direct/401/403/404 | Chờ nhóm review |
| UI-R03 | Desktop/mobile, list/detail/form, loading/empty/error/success | Review 13 SVG và §5–6; mở hình ở GitHub, không crop chữ | Chờ nhóm review |
| UI-R04 | Demo ReactJS đầy đủ, AI draft/READY/citation/quiz/flash/analytics | Walkthrough theo §7; ghi nhận điểm chưa rõ | Chờ nhóm review |
| UI-R05 | Hợp đồng FE và API dự thảo không bị nhầm | Dev B review §8, Dev C review data/owner; ghi câu hỏi #3/#4 | Chờ nhóm review |
| T23 | Responsive, keyboard, validation và lỗi mạng trên ứng dụng | Chạy ứng dụng thực tế, ghi môi trường/commit, expected/actual | NOT RUN — chưa có UI chạy được |

Đề xuất Dev B review Library/AI/API; Dev C review Learning Path, Quiz, Flashcards, Analytics, course enrollment và owner/data; Dev A tổng hợp role guard, UX, navigation và phản hồi. Nếu chưa thể review độc lập, ghi rõ pending, không đánh dấu AC3 chỉ vì một tài khoản khác approve PR. Dùng [GIT_WORKFLOW.md](../development/GIT_WORKFLOW.md) và [CONTRIBUTING.md](../../CONTRIBUTING.md).

### 9.2. Acceptance Criteria và DoD

Các checkbox bên dưới là checklist review **chưa đánh dấu**, không phản ánh tự động trạng thái Issue. Cập nhật bằng bằng chứng thực tế trên GitHub; tránh nhiều nguồn trạng thái.

- [ ] AC1: Sitemap và wireframe đủ Student, Instructor, Admin, public catalog; đã review.
- [ ] AC2: Các luồng chính có list/detail/form và trạng thái loading/empty/error; responsive desktop/mobile, label và focus keyboard được mô tả và kiểm tra ở mức thiết kế.
- [ ] AC3: Cả nhóm review navigation, role guard, demo ReactJS; ghi kết quả và vấn đề chuyển #3/#4/#6.
- [ ] DoD1: Có bằng chứng đối chiếu AC, kiểm tra render/link/diagram; ghi T23 NOT RUN vì chưa có ứng dụng chạy (kiểm thử runtime ở các Issue triển khai).
- [ ] DoD2: Đã rà soát validation, phân quyền và cập nhật tài liệu trong phạm vi thiết kế; FE/BE runtime chưa áp dụng cho Issue này.
- [ ] DoD3: PR được review theo quy tắc dự án và merge vào `main`.

Sau khi tất cả mục áp dụng được kiểm chứng, cập nhật checkbox gốc tại Issue #5 và ghi review evidence. Chỉ khi đủ AC/DoD mới đóng Issue. Nếu còn review/contract blocking, giữ trạng thái phù hợp, ghi rõ phần có thể bàn giao cho #6.

### 9.3. Mẫu ghi nhận kết quả review vào Issue

```text
Review ID: UI-R01 / UI-R02 / UI-R03 / UI-R04 / UI-R05
Môi trường: GitHub branch/commit, bản wireframe SVG; người review:
Mong đợi: ...
Kết quả thực tế / vấn đề cần xử lý: ...
Trạng thái: PASS | FAIL | BLOCKED | NOT RUN
Bằng chứng: link file / PR / comment; không chứa dữ liệu riêng.
T23 runtime: NOT RUN (chưa có Frontend hoạt động).
```

## 10. Tài liệu nguồn và duy trì

- [Issue #5](https://github.com/anyl-mely/brainspace/issues/5) — phạm vi, AC, DoD, mã NFR-01/T23.
- [Functional Specification](../../FUNCTIONAL_SPECIFICATION.md) — mục tiêu, actor/role, AUTH/PATH/COURSE/LIB/AI/QUIZ/FLASH/ANA và BR-01–BR-13.
- [Implementation Guide](../../IMPLEMENTATION_GUIDE.md) — kiến trúc, stack, bảo mật, môi trường, layout/feature structure.
- [API Specification](API_SPECIFICATION.md) và [Database Design](DATABASE_DESIGN.md) — contract dự thảo, chốt ở #3/#4.
- [Testing Guide](../development/TESTING_GUIDE.md) — T23 và ma trận kiểm thử runtime.
- [Dependency Analysis](../project-management/DEPENDENCY_ANALYSIS.md), [Project Roadmap](../project-management/PROJECT_ROADMAP.md) — đầu vào và thứ tự bàn giao.
- [Kickoff Issue #2](https://github.com/anyl-mely/brainspace/issues/2) — dependency đã đóng ở thời điểm đối chiếu; không suy ra các đầu ra thiết kế #5 đã nghiệm thu.

Khi có thay đổi route, nghiệp vụ hoặc contract: thống nhất với owner, cập nhật tài liệu/ảnh và PR liên quan; không âm thầm sửa phạm vi MVP, đổi role/enum hoặc đánh dấu test đã chạy. README là tiếng Anh; tài liệu làm việc và review dùng tiếng Việt theo quy ước hiện tại.

## Instructor Application

AUTH-07 dùng [workspace và route có kiểm quyền](../../frontend/src/app/router/app-routes.tsx), không gian học tập cho Học viên và Giảng viên. [Danh sách](../../frontend/src/features/instructor-application/Applications.tsx) tại `/app/instructor-application` hiển thị hướng dẫn, chính sách riêng tư, hồ sơ đang xử lý, lịch sử có bộ lọc và phân trang. Thêm `/:applicationId` để tiếp tục nháp, tải tệp riêng, gỡ, xác nhận gửi hoặc rút. Lưu thay đổi trước khi thêm minh chứng. Chỉ hiện quyền dạy theo phiên đăng nhập. Hồ sơ đã gửi chỉ đọc. Khi bị từ chối, đọc nhận xét và tạo bản mới. Sau phê duyệt đăng nhập lại vào không gian giảng dạy rồi có thể trở về lịch sử.

ADMIN vào `/admin/instructor-applications`, lọc trạng thái, tìm tên hoặc chuyên môn, mở `/:applicationId` để kiểm tra [chi tiết](../../frontend/src/features/instructor-application/Review.tsx), tải minh chứng và nhập lý do trước khi xác nhận. Quản lý người dùng có đường dẫn tới hàng đợi. Không cấp quyền từ danh sách tài khoản. Kiểm tra sự kiện tại `/admin/audit-logs`.

[Đối soát](../../frontend/src/features/instructor-application/operations.ts) giới hạn theo danh tính và vai trò. Chỉ giữ UUID thao tác tạo hoặc upload trong sessionStorage khi chưa rõ kết quả. Dừng tải không bảo đảm server chưa ghi. Kiểm tra kết quả trước khi thử lại. Gửi lại dùng cùng mã, cần chọn lại cùng tệp sau reload. Không tự phát lại quyết định. Khi có xung đột, hiển thị trạng thái mới nhất từ máy chủ. Phiên bị thu hồi yêu cầu đăng nhập lại.
