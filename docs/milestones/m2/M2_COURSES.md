# M2-B — Quản lý khóa học và ghi danh

Phần triển khai của #16/CORE-04, #17/CORE-05 và #18/CORE-06 được merge qua PR #52 tại `1cd243d`. Tra chi tiết endpoint và DTO trong [hợp đồng REST hiện hành](../../design/API_SPECIFICATION.md#course), và bằng chứng đã chạy trong [hồ sơ nghiệm thu local](M2_B_ACCEPTANCE.md).

## Kiến trúc và ràng buộc

- CourseModerationLog lưu ID actor/khóa học, role actor, snapshot tiêu đề, trạng thái trước/sau, lý do và thời gian cho các lần duyệt/từ chối và archive/restore thành công. Thay đổi trạng thái và sự kiện commit cùng nhau. API audit chỉ đọc. Khi đọc, tên hiển thị của actor được tra từ bản ghi User hiện tại. Account audit dùng bảng riêng.
- Instructor đang hoạt động và đã xác thực có thể tạo khóa học DRAFT và sửa metadata của khóa học DRAFT mình sở hữu. Server quản lý ownership, status và storage keys. Catalog công khai chỉ liệt kê PUBLISHED. Owner và Admin nhận managed metadata. Learner đã ghi danh chỉ xem chi tiết ARCHIVED khi chính sách archive cho phép.
- Giao dịch ghi dùng isolation Serializable, retry conflict có giới hạn, khóa dòng khóa học bằng truy vấn có tham số và cập nhật dòng cha. Sort order duy nhất trong cùng một parent. Reorder nhận hoán vị đầy đủ của các phần tử cùng cấp và cập nhật vị trí dương theo hai pha. Giới hạn 100 chương/khóa học và 200 bài/chương. Ở DRAFT, bài đã lưu tiến độ hoặc có attachmentKey chặn việc xóa bài đó và chương chứa bài. Xóa cứng khóa học yêu cầu chưa có enrollment.
- DRAFT → PENDING yêu cầu ít nhất một bài học. Admin duyệt hoặc từ chối khóa PENDING với lý do không rỗng (1–1000) và đúng revision đã review. Owner có thể mở lại khóa REJECTED/PUBLISHED về DRAFT và archive khóa PUBLISHED. Admin có thể archive PENDING/PUBLISHED. Restore về DRAFT, theo provenance của owner hoặc quyền Admin. Enrollment/progress được giữ. Learner tạm mất quyền truy cập cho đến khi khóa được xuất bản hoặc provenance cho phép đọc bản archive. Owner xem trước nội dung của mình. Admin có thể đọc metadata ở DRAFT và nội dung bài khi khóa ở ngoài DRAFT. Ghi danh mới chỉ áp dụng cho PUBLISHED và người dùng không thể ghi danh khóa mình sở hữu.
- Tiêu đề khóa 1–150, category 1–80, mô tả ≤10,000, tiêu đề chương/bài 1–150, Markdown ≤20,000 và HTTPS video URL ≤2,048, không kèm credentials. Request còn chịu giới hạn JSON của Express. Đặc tả cho phép URL video **hoặc** file đính kèm có kiểm quyền. Phạm vi này dùng URL video, không trả hoặc cho sửa attachmentKey legacy. UI mở liên kết HTTPS ngoài với no opener/referrer, không fetch từ server hoặc dùng iframe. Markdown chỉ hỗ trợ heading, chữ đậm, danh sách, code và liên kết HTTPS an toàn. HTML thô được coi là text, không tải ảnh từ xa hoặc chèn HTML vào trang. CommonMark/GFM đầy đủ và lưu file đính kèm private có kiểm soát được để lại sau.
- Ghi danh miễn phí, duy nhất theo user/course và idempotent khi lặp lại. Khóa archived/draft không nhận ghi danh mới. Tiến độ duy nhất theo enrollment+lesson, đánh dấu hoàn thành và hoàn tác có tính idempotent. Server làm tròn phần trăm, bằng 0 khi không có bài. Instructor chỉ xem tên/ID enrollment và tiến độ của khóa mình sở hữu, không lấy dữ liệu học tập riêng tư. UI phân vùng cache theo identity/role, dùng AccountContext đã xác thực và invalidate course queries sau khi ghi thành công. Catalog giữ hint đối với Instructor đang ở vai trò Learner. Guest sau đăng nhập chỉ được quay lại đường dẫn khóa học công khai hợp lệ chứa UUID.

## Bổ sung sau M2-B · Chuyển bài giữa các chương

- Trong [Course editor](../../../frontend/src/features/course/CourseTeachingPages.tsx), Instructor sở hữu khóa học DRAFT mở menu bài học và chọn **Chuyển sang chương khác**. Cần tải đủ chương trình, có chương đích còn chỗ, không có thay đổi chưa lưu hay yêu cầu đang xử lý. Các chương luôn mở trong editor. Bài có tiến độ hoặc tệp vẫn chuyển được.
- [Hộp thoại](../../../frontend/src/features/course/MoveLessonDialog.tsx) giữ snapshot tại lúc mở. Chọn chương đích và vị trí, mặc định ở cuối. Sau 204, client làm mới cache Course, kiểm tra ID và thứ tự cả hai chương rồi trả focus về bài vừa chuyển. Giữ lựa chọn hiện tại theo ID và giữ URL. Khi lỗi, tải lại và đối chiếu trước khi xác nhận tiếp. Blocker của editor bảo vệ cả thời gian chờ.
- [Content service](../../../backend/src/modules/course/course-content.service.ts) dùng `write`, `serialWrite` và `lockOwnedDraft` để kiểm phiên và khóa Course trước khi so sánh hai danh sách. Chỉ thử lại các xung đột ghi đã phân loại, tối đa ba lần chạy giao dịch Serializable. [Thuật toán](../../../backend/src/modules/course/lesson-move.ts) không phụ thuộc `Course.updatedAt`. Ghi [nhật ký nội dung](../../design/DATABASE_DESIGN.md#nhật-ký-chuyển-bài-học) cùng giao dịch. Không đổi ownership, lifecycle hoặc lịch sử kiểm duyệt.

## API (base /api/v1)

Dùng envelope `{success:true,data:...}` và error envelope đã lọc. HTTP 204 có body rỗng. GET catalog là public, GET chi tiết nhận Bearer tùy chọn. Các API còn lại yêu cầu phiên đã xác minh. HTTP 400 cho input không hợp lệ, 401 cho chưa xác thực, 403 cho sai role, 404 cho tài nguyên ngoài quyền truy cập/private và 409 cho trạng thái không hợp lệ hoặc xung đột ràng buộc.

| Phương thức và đường dẫn | Đầu vào / kết quả |
|---|---|
| GET /courses | search, category khớp chính xác, level, page (1–1000), limit (1–100), mặc định 1/20. Danh sách Published DTO `{items,pagination:{page,limit,total}}` |
| GET /courses/:id | DTO công khai hoặc managed DTO theo quyền, gồm id, title, description, category, level, status, createdAt, updatedAt, instructor:{displayName}, chapterCount. Managed thêm instructorId, moderationReason, enrollmentCount |
| GET /instructor/courses | Danh sách của owner, dùng các bộ lọc tương tự và thêm status |
| POST /courses | title, category, level, description tùy chọn. Managed DTO (201) |
| PATCH/DELETE /courses/:id | Các trường metadata có thể sửa ở DRAFT / xóa trả 204 |
| GET /courses/:id/content | Owner, Admin trong phạm vi hoặc Learner đã ghi danh đủ điều kiện · outline `{id,title,status,chapters:[{id,title,sortOrder,lessons:[{id,title,sortOrder}]}],completedIds,total,progress,canManage,canRestore,deletionPolicy?}` |
| POST /courses/:id/chapters | `{title}` và chapter DTO (201) |
| PATCH/DELETE /chapters/:id | `{title}` / 204 |
| PATCH /courses/:id/chapters/reorder | `{orderedIds:[UUID...]}` và 204 |
| POST /chapters/:id/lessons | `{title,markdown?,videoUrl?:string\|null}` và lesson editor DTO (201) |
| PATCH/DELETE /lessons/:id | Các trường bài học được sửa / 204 |
| PATCH /chapters/:id/lessons/reorder | `{orderedIds:[UUID...]}` và 204 |
| PATCH /courses/:courseId/lessons/:lessonId/move | [Hai snapshot và vị trí chèn](../../design/API_SPECIFICATION.md#chuyển-bài-học-sang-chương-khác), trả 204 |
| GET /lessons/:id | Lesson DTO theo quyền, thêm courseId, completed, canComplete. Không trả attachmentKey |
| POST /courses/:id/submit, /reopen-draft, /archive, /restore | reason tùy chọn · managed DTO và quy tắc trạng thái ở trên |
| GET /admin/courses | Managed list, status mặc định PENDING, chỉ Admin |
| PATCH /admin/courses/:id/status | `{status:'PUBLISHED'\|'REJECTED',reason,expectedUpdatedAt}`. ISO UTC timestamp của bản Course đã xem. Revision cũ trả 409 và không ghi quyết định hoặc audit event. Quyết định và event chung transaction |
| GET /admin/course-audit-logs | page, limit, courseId tùy chọn. Danh sách audit riêng |
| POST /admin/courses/:id/archive, /restore | Bắt buộc reason · managed DTO |
| GET /admin/course-analytics | Tổng số khóa và bộ đếm theo cả năm trạng thái |
| GET /courses/:id/enrollment | Enrollment hiện tại của Learner hoặc null. Không lộ dữ liệu khóa private |
| POST /courses/:id/enroll | Enrollment idempotent `{id,courseId,enrolledAt}` |
| GET /enrollments/me | Trang tóm tắt enrollment, định danh/tiêu đề/trạng thái/giảng viên của khóa, completed,total,progress,available |
| PATCH /lessons/:id/progress | `{completed:boolean}` và `{completed,total,completedCount,progress}` |
| GET /courses/:id/students/progress | Owner nhận trang enrollment, displayName/ID của user, completed,total,progress |

## Route giao diện

- `/courses`, `/courses/:courseId` là public. Catalog và chi tiết chỉ dùng dữ liệu API thật.
- `/instructor/courses`, `/instructor/courses/new`, `/instructor/courses/:courseId/edit`, `/instructor/courses/:courseId/students` yêu cầu Instructor.
- `/admin/courses`, `/admin/courses/:courseId`, `/admin/course-audit-logs` yêu cầu Admin. Account audit ở `/admin/audit-logs`.
- `/app/enrollments`, `/app/enrollments/:courseId`, `/app/enrollments/:courseId/lessons/:lessonId` dành cho các role Learner. UI dùng chung ConfirmationDialog, ActionMenu, nhãn tiếng Việt, phân trang, xử lý overflow responsive, điều hướng bằng bàn phím và các trạng thái lỗi/đang tải/rỗng.

## Triển khai và bằng chứng

1. Theo [Implementation Guide](../../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) để chuẩn bị DB test cô lập và chạy quality checks lẫn integration trên branch hiện tại.
2. [Runner M2-B lịch sử](../../../scripts/m2b_regression.py) kiểm tra branch `milestone/m2-core-crud` ở preflight. `--run` chạy hai Quality Gate và hai integration suite, từ chối bằng chứng bị skip/thiếu và ghi source fingerprint. `--migrate-dev` yêu cầu bằng chứng test khớp.
3. Với T07/T08 thủ công, thực hiện tạo/reorder/gửi duyệt, từ chối/sửa/duyệt, ghi danh/lặp lại, hoàn thành/hoàn tác, kiểm tổng hợp của owner, archive từ PUBLISHED hoặc PENDING, từ chối ghi danh mới và restore bằng actor đủ quyền. Ghi bằng chứng trình duyệt thực tế riêng với CI.

## Quyết định và giới hạn đã biết

Audit kiểm duyệt riêng, tập con Markdown và video chỉ qua link là các quyết định phạm vi. Chưa có thanh toán, chứng chỉ, đánh giá, marketing media, phiên bản nội dung đã xuất bản, E2E tự động đầy đủ hoặc attachment private. Đọc tiến độ dùng phép đếm có giới hạn theo từng enrollment. Cân nhắc group query/index sau khi đo tải. Giao dịch ghi tuần tự theo khóa học, phù hợp dự án mô phỏng. Năng lực production tải cao chưa được chứng minh. Storage production, quyền DB, backup và rate limit vẫn là điều kiện phát hành. Chỉ ghi kết quả kiểm thử khi đã chạy thực tế trên checkout của người dùng.

### M2-B v1.0.1 — Tương thích retry transaction

- Giữ isolation Serializable, khóa khóa học cha, unique constraint của enrollment và giới hạn ba lần thử. Retry toàn bộ transaction đã rollback, bao gồm kiểm tra phiên và role đã lưu, với P2034, PostgreSQL 40001/40P01 và Prisma raw/adapter wrapper chỉ rõ conflict tương ứng. Không retry lỗi P2010 tùy ý, vi phạm unique, lỗi quyền, lỗi kết nối hoặc kết quả commit chưa rõ. Hết lượt retry conflict trả HTTP 409 an toàn như hiện có.
- Hồi quy local v1.0 từng ghi nhận một request ghi danh trùng đồng thời trả HTTP 500. Phân tích source gợi ý wrapper chưa khớp, chưa thu được SQLSTATE để xác nhận. Giữ assertion PostgreSQL ban đầu (cả hai HTTP 200, cùng ID, một dòng). Chạy lặp lại trên DB cô lập rồi chạy đầy đủ unified regression. Unit suite mới kiểm tra tương thích và các trường hợp không retry. Chỉ migrate development khi unified regression của source hiện tại đạt.

## M2-B v1.0.2 — Tinh chỉnh soạn khóa học, vòng đời và audit

- Instructor dùng trình soạn curriculum theo cấp Chapter/Lesson. Bài đã lưu có thao tác Edit rõ ràng và mở editor bên cạnh ổn định ở desktop. Mobile đặt editor dưới outline. Thay đổi chưa lưu kích hoạt cảnh báo before-unload và xác nhận bỏ thay đổi trước khi chuyển bài hoặc đóng editor.
- Admin Dashboard hiển thị tổng số khóa và số lượng cho DRAFT, PENDING, PUBLISHED, REJECTED, ARCHIVED. Dữ liệu đếm lấy từ DB. Catalog công khai chỉ phục vụ tra cứu các khóa đã xuất bản.
- Trang Admin Audit chung có hai tab Account và Course. Account audit lưu trong `admin_audit_logs`, còn sự kiện kiểm duyệt/vòng đời khóa lưu trong `course_moderation_logs`. Nhật ký khóa lưu role actor và snapshot tiêu đề khóa. Tên hiển thị của actor được tra khi đọc.
- Course lifecycle audit ghi Admin duyệt/từ chối, Admin archive/restore và Instructor archive/restore. Instructor chỉ archive PUBLISHED của mình và chỉ restore khóa chính mình đã archive. Admin có thể archive PENDING/PUBLISHED và restore mọi khóa ARCHIVED. Restore luôn về DRAFT và cần quyết định kiểm duyệt mới trước khi xuất bản.
- ARCHIVED giữ Enrollment và LessonProgress hiện có. Learner đã ghi danh giữ quyền truy cập đối với bản archive từ PUBLISHED và bản legacy đủ điều kiện theo provenance bên dưới. Archive/restore bảo toàn nội dung và lịch sử học.
- Content versioning được hoãn. Muốn sửa khóa PUBLISHED vẫn cần mở lại về DRAFT rồi gửi duyệt lại. Learner đã ghi danh tạm mất quyền đọc bài cho đến khi được duyệt lại. Giới hạn này được ghi lại để phục vụ xuất bản theo phiên bản sau này.

## M2-B v1.0.3 — Điều kiện restore

- `GET /courses/:id/content` thêm `canRestore` (boolean). Giá trị true chỉ dành cho Instructor sở hữu khóa ARCHIVED nếu lần archive mới nhất đã ghi là PUBLISHED → ARCHIVED và do chính Instructor đó thực hiện.
- Bản archive do Admin tạo, gồm PENDING → ARCHIVED, được ưu tiên hơn các lần archive cũ của Instructor. Bản legacy chưa rõ provenance chỉ Admin được restore. Không tạo giả bản ghi audit lịch sử.
- Editor của Instructor chỉ hiện Restore sau khi server xác nhận đủ điều kiện. Server kiểm lại dưới khóa khóa học và transaction hiện có trước khi ghi. Admin có thể dùng endpoint hiện có để restore bản legacy về DRAFT và cần duyệt lại.
- Schema và migration giữ nguyên. Giữ nội dung, enrollment và tiến độ bài học. Chạy toàn bộ hồi quy và nghiệm thu thủ công trước khi ghi PASS.

### Tinh chỉnh hợp nhất v1.0.3

- Quyền Restore của Instructor dựa trên sự kiện vòng đời mới nhất trong transaction đã khóa. Nếu không có provenance, provenance mâu thuẫn hoặc timestamp trùng, chỉ Admin được restore. Có integration test cho request không có JSON body.
- Admin preview bài học có layout hai cột responsive, nút Close, bật/tắt khi bấm, trạng thái chọn và trả focus. Approve dùng primary, Reject dùng danger, Archive dùng secondary và yêu cầu xác nhận thao tác phá hủy.
- Curriculum ActionMenu có trigger gọn với độ rộng cố định. Xóa ở DRAFT dùng kiểm dependency từng mục đã được server xác nhận. Riêng enrollment không chặn xóa bài hoặc chương. Quy tắc xóa cứng khóa học cha giữ nguyên.
- Khi Admin archive khóa PENDING, learner đã ghi danh không được thấy nội dung chưa duyệt. Bản đã được ghi là archive từ PUBLISHED và bản legacy v1.0 giữ quyền của learner đã ghi danh. Archive từ PENDING chặn detail/content/lesson/progress và đánh dấu enrollment availability là false. Mốc này không thêm migration hoặc bản ghi audit lịch sử giả. Enrollment và progress được giữ.
- Ghi bằng chứng hồi quy và trình duyệt đã được phép chạy trong [hồ sơ nghiệm thu M2-B](M2_B_ACCEPTANCE.md).

### Xóa curriculum theo dependency (v1.0.3)

- Quy tắc mới chỉ thay điều kiện cấm xóa chương/bài dựa trên enrollment của cả khóa. Khóa có enrollment vẫn không được xóa. Bắt buộc Instructor là owner và khóa ở DRAFT.
- Xóa cứng bài chỉ khi không có dòng LessonProgress và attachmentKey là null. Chỉ xóa chương nếu mỗi bài con thỏa điều kiện đó. Chương rỗng xóa được. Kiểm dưới khóa Serializable của khóa học cha đang dùng. Restrictive progress FK giữ nguyên. Quy trình này không xóa file hoặc thêm workflow storage.
- Outline DRAFT của owner trả deletionPolicy với blockedLessonIds và blockedChapterIds. Khi thiếu policy, UI tắt xóa. Backend kiểm lại ở mỗi lần ghi. Policy không tiết lộ tiến độ của từng learner.
- Thứ tự bài hiện có được giữ. Khoảng trống giữa các vị trí không ảnh hưởng vì UI suy ra số thứ tự từ các dòng đã sort. Query enrollment/outline/student progress tính tổng động. Xóa bài chưa hoàn thành có thể làm phần trăm tăng và vẫn giữ các dòng đã hoàn thành. Cần review lại trước khi xuất bản.
- Mô hình dữ liệu hiện tại không phân biệt bài đã từng mở nhưng chưa lưu LessonProgress với bài chưa dùng. Soft delete, lịch sử bài học và versioning khóa học đầy đủ là các phần thiết kế riêng. Giữ foreign keys và bảo toàn dữ liệu hoàn thành.
