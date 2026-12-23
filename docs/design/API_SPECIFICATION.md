# Đặc tả REST API — BrainSpace 1.0

API dùng `/api/v1`. Đối chiếu [điểm lắp router](../../backend/src/server.ts), [middleware](../../backend/src/app.ts) và từng service ở mốc `cce1870`. Mục M1–M2 giữ tên để liên kết cũ tiếp tục hoạt động.

| Nhu cầu | Hợp đồng sử dụng |
|---|---|
| Phiên và phân quyền | [Auth và hồ sơ](#account-và-auth) · [Đăng ký giảng viên](#instructor-application). Cấp trực tiếp STUDENT → INSTRUCTOR qua Admin PATCH bị từ chối |
| Học | [Khóa học](#course) · [Chuyển bài](#chuyển-bài-học-sang-chương-khác) · [Lộ trình](#learning-path-core) · [Nháp lộ trình](#ai-learning-path) |
| Tệp riêng | Avatar nhận raw bytes. [Thư viện](#knowledge-library-core) dùng multipart và grant tải xuống. [Ghi chú](#smart-notes-core) liên kết tài liệu cùng chủ |
| Tìm nguồn và hỏi đáp | [Xử lý](#document-processing-core) · [Lập chỉ mục](#lập-chỉ-mục-ai) · [Gia sư](#gia-sư-ai). Các cờ AI tắt mặc định |
| Luyện tập | [Soạn Quiz](#quiz-core) · [Làm bài](#quiz-attempts) · [Kết quả](#quiz-results) · [Thẻ](#thẻ-ghi-nhớ) · [Ôn tập](#ôn-tập-thẻ-ghi-nhớ) · [Phân tích](#learning-analytics) |

[Các mục đánh số](#thiết-kế-ban-đầu-và-lịch-sử-hợp-đồng) lưu thiết kế và ví dụ theo từng mốc. Khi có khác biệt, dùng router, schema và test của module tương ứng.

## Hợp đồng hiện hành M1–M2

- JSON thành công dùng `{success:true,data}`. HTTP 204 không có body. Lỗi dùng `{success:false,error:{code,message,requestId,details?}}`. Server sinh `X-Request-Id`. Zod trả 400 `VALIDATION_ERROR` với danh sách field cho schema lỗi. JSON strict mặc định giới hạn 100 KiB. [POST tạo bộ thẻ](#thẻ-ghi-nhớ) có giới hạn riêng. JSON sai trả 400, quá giới hạn trả 413, encoding không hỗ trợ trả 415. Đường dẫn không tồn tại trả 404 và lỗi bất ngờ trả 500 generic.
- **Bearer** là phiên đã được kiểm tra trong DB. Thiếu/hết hạn/bị thu hồi trả 401 `UNAUTHENTICATED`, vai trò sai trả 403 `FORBIDDEN`. Course dùng 404 với tài nguyên không nhìn thấy. ID trong path và audit filters là UUID. Avatar version cũng là UUID. Response timestamps được serialize ISO UTC.
- **Origin** trong bảng yêu cầu header khớp chính xác allowlist. CORS kiểm tra Origin nếu có. Rate limit thuộc từng middleware trên mỗi process/IP, trả 429 `RATE_LIMITED` kèm `Retry-After`. Các handlers Account/Course, readiness và session probe dùng `Cache-Control: no-store`.

Nguồn chung: [Express app](../../backend/src/app.ts), [error handler](../../backend/src/middlewares/error-handler.ts), [auth middleware](../../backend/src/modules/auth/auth.middleware.ts), [API client](../../frontend/src/lib/api/api-client.ts), [API client contract tests](../../frontend/src/lib/api/api-client.contract.test.ts).

### Foundation

Health là HTTP liveness qua Health router. Readiness là DB probe gắn trực tiếp vào Express app. Session probe dùng cho xác thực phiên.

| Method / endpoint | Quyền và input | Thành công | Lỗi đặc thù |
|---|---|---|---|
| GET `/health` | Public | 200 `{status:"ok",service:"brainspace-api"}` | Liveness không query DB |
| GET `/ready` | Public | 200 `{status:"ready"}` sau DB probe | 503 `SERVICE_UNAVAILABLE` |
| GET `/auth/session` | Bearer | 200 `{id,role}` | 401 nếu phiên không hợp lệ |

Nguồn: [health route](../../backend/src/modules/health/health.routes.ts), [production wiring](../../backend/src/server.ts), [session route](../../backend/src/modules/auth/auth.routes.ts), [session verifier](../../backend/src/modules/auth/session-verifier.ts), [app tests](../../backend/tests/app.test.ts), [foundation auth tests](../../backend/tests/auth-foundation.test.ts).

### Account và Auth

**ProfileUser** gồm `id,email,displayName,avatarUrl,bio,preferences,role,status,emailVerifiedAt,createdAt,updatedAt`. `avatarUrl,bio,emailVerifiedAt` có thể null. **RegistrationUser** gồm `id,email,displayName,role,status,emailVerifiedAt`. **AdminUser** gồm `id,email,displayName,role,status,emailVerifiedAt,createdAt,updatedAt`. Session DTO là `{user:ProfileUser,accessToken}`. Các biến thể của user DTO dựa trên các field server chọn.

| Method / endpoint | Quyền và input | Thành công | Lỗi đặc thù |
|---|---|---|---|
| POST `/auth/register`, `/auth/resend-verification` | Public + Origin · `{email}` | 202 `{accepted:true}` · gửi mã nếu đủ điều kiện | 429 · có thể 409 nếu hết retry transaction |
| POST `/auth/verify-email` | Public + Origin · `{email,code}` | 200 `{grant}` | 400 `INVALID_OTP`, 429, 409 khi xung đột |
| POST `/auth/complete-registration` | Public + Origin · `{token,password,displayName}` | 201 RegistrationUser · tạo/khôi phục STUDENT đủ điều kiện | 400 `INVALID_EMAIL_TOKEN`, 409 `CONFLICT`, 429 |
| POST `/auth/forgot-password` | Public + Origin · `{email}` | 202 `{accepted:true}` · gửi mã cho user ACTIVE đã xác thực | 429, 409 khi xung đột |
| POST `/auth/verify-reset-code` | Public + Origin · `{email,code}` | 200 `{grant}` cho reset | 400 `INVALID_OTP`, 429, 409 khi xung đột |
| POST `/auth/reset-password` | Public + Origin · `{token,newPassword}` | 204, tiêu thụ grant, thu hồi phiên và xóa cookie tại browser gọi | 400 `INVALID_EMAIL_TOKEN`, 429, 409 khi xung đột |
| POST `/auth/login` | Public + Origin · `{email,password}` | 200 Session DTO + refresh cookie | 401 `INVALID_CREDENTIALS`, 403 `EMAIL_NOT_VERIFIED` cho ACTIVE có mật khẩu đúng, 429, 409 khi xung đột |
| POST `/auth/refresh` | Origin + refresh cookie hợp lệ | 200 Session DTO + cookie đã xoay, giữ hạn tuyệt đối | 401 nếu cookie hoặc phiên sai, 429, 409 khi xung đột |
| POST `/auth/logout` | Origin, cookie/Bearer nếu có | 204, thu hồi phiên khớp và xóa cookie · lặp lại vẫn an toàn | 403 nếu Origin sai/thiếu |
| GET `/users/me` | Bearer, chính mình | 200 ProfileUser | 401 nếu user không còn đủ điều kiện |
| PATCH `/users/me` | Bearer · ít nhất một trong `displayName,bio,preferences` | 200 ProfileUser | 400 payload ngoài allowlist, 401, 409 khi xung đột |
| POST `/users/me/change-password` | Bearer + Origin · `{currentPassword,newPassword}`, hai giá trị khác nhau | 204, thu hồi phiên và xóa cookie | 400 `INVALID_CURRENT_PASSWORD`, 401, 429, 409 khi xung đột |
| POST `/users/me/avatar` | Bearer + Origin · raw JPEG/PNG/WebP | 200 ProfileUser với avatar mới | 400 `INVALID_AVATAR`, 409, 413, 415, 429, 503 `STORAGE_UNAVAILABLE` |
| GET `/users/me/avatar/:version` | Bearer, owner và đúng version đang hoạt động | 200 `{contentType:"image/webp",base64}` | 400 UUID lỗi, 404 thiếu hoặc ngoài quyền, 503 storage lỗi |
| DELETE `/users/me/avatar` | Bearer + Origin | 200 ProfileUser với `avatarUrl:null` | 409 khi xung đột, 429 |
| GET `/admin/users` | Bearer ADMIN · `page,limit,search,role,status,sort` | 200 trang AdminUser | 400 filter không hợp lệ, 401/403 |
| PATCH `/admin/users/:id` | Bearer ADMIN · `{role?:"STUDENT"\|"INSTRUCTOR",status?:"ACTIVE"\|"LOCKED",expectedUpdatedAt?}` · có role hoặc status | 200 AdminUser · audit và thu hồi phiên theo thay đổi thực tế | 400 input, 404 target, 409 `INSTRUCTOR_APPLICATION_REQUIRED` nếu cấp trực tiếp từ STUDENT, `CONFLICT` nếu stale hoặc `INVALID_STATE` nếu vi phạm chính sách Admin |
| GET `/admin/audit-logs` | Bearer ADMIN · `page,limit,action?,actorId?,targetId?,from?,to?` | 200 trang audit gồm ID, createdAt, actor/target ID và tên hiện tại nullable, action, role/status trước và sau | 400 filter sai, 401/403 |
| GET `/admin/analytics` | Bearer ADMIN | 200 `{users,activeUsers,instructors,courses,documents,aiRequests,aiTokens}` · Documents loại DELETING, AI lấy count/sum từ DB | 401/403 |

- Account email trim/lowercase, tối đa 254 ký tự. `code` đúng 6 chữ số. `token` dùng grant Base64URL 43 ký tự. Password 8–72 byte UTF-8. DisplayName trim 1–100. Bio nullable tối đa 2.000. Preferences là object JSON, chuỗi serialize tối đa 10.000 ký tự. PATCH profile không nhận `avatarUrl`.
- OTP hết hạn sau 5 phút và bị khóa sau 5 lần sai. Cooldown 60 giây và tối đa 5 lần cấp trong cửa sổ một giờ theo email/mục đích. Grant hết hạn sau 10 phút, dùng một lần và tách mục đích. 202 có thể là request không đủ điều kiện, trong cooldown/quota hoặc mail delivery lỗi. Các endpoint gửi OTP chia sẻ bucket 6/phút. Verify chia sẻ 20/phút. Complete/reset chia sẻ 10/phút. Login 12/phút, refresh 60/phút, change-password 10/phút. Upload và delete avatar dùng chung 10/phút. Giới hạn ảnh 2 MiB, 12 triệu pixel và 2 tác vụ xử lý đồng thời.
- `brainspace_refresh`: HttpOnly, SameSite=Lax, Secure ở production, host-only và path `/api/v1/auth`. JWT HS256 có `sub,sid,exp`, issuer `brainspace-api`, audience `brainspace-web`. Mặc định access 15 phút (1–15), phiên tuyệt đối 7 ngày (1–30). Refresh xoay hash SHA-256. Request Bearer lấy role/status hiện hành từ DB.
- Trang trả `{items,pagination:{page,limit,total}}`. Account Admin page 1–100.000, limit 1–100, mặc định 1/20. Search tên/email trim tối đa 150. Sort `createdAt:desc` mặc định, `createdAt:asc,email:asc,email:desc`. Role filter nhận cả ADMIN. Audit action gồm `ROLE_CHANGED,STATUS_CHANGED,ROLE_AND_STATUS_CHANGED`, `from` inclusive, `to` exclusive, ISO UTC và from trước to. Audit ghi thay đổi thực tế, giữ Admin active cuối cùng và chặn tự khóa/tự hạ quyền.

Nguồn: [routes](../../backend/src/modules/account/account.routes.ts), [schemas](../../backend/src/modules/account/account.schemas.ts), [account service](../../backend/src/modules/account/account.service.ts), [OTP logic](../../backend/src/modules/account/otp.ts), [registration](../../backend/src/modules/account/registration.service.ts), [recovery](../../backend/src/modules/account/email-token.service.ts), [account client](../../frontend/src/features/auth/account.api.ts), [email pages](../../frontend/src/features/account/EmailPages.tsx), [admin DTO](../../frontend/src/features/account/admin-data.ts), [account integration](../../backend/tests/account.integration.test.ts), [avatar details](../milestones/m2/M2_PROFILE_STORAGE.md).

### Course

PublicCourse gồm `id,title,description,category,level,status,createdAt,updatedAt,instructor:{displayName},chapterCount`. ManagedCourse thêm `instructorId,moderationReason,enrollmentCount`. Owner là Instructor sở hữu khóa học. Learner gồm STUDENT và INSTRUCTOR. Quy ước trang giống Account. Course page 1–1.000, limit 1–100, mặc định 1/20, input là chuỗi số thập phân dương. Catalog filters gồm `search` tối đa 150 (chứa chuỗi literal trong title, không phân biệt hoa thường), `category` so khớp giá trị chính xác, và `level` thuộc BEGINNER/INTERMEDIATE/ADVANCED. Owned/Admin list thêm status thuộc DRAFT/PENDING/PUBLISHED/REJECTED/ARCHIVED.

| Method / endpoint | Quyền và input | Thành công / ràng buộc |
|---|---|---|
| GET `/courses` | Public · catalog filters | 200 trang PublicCourse PUBLISHED |
| GET `/courses/:id` | Public với Bearer tùy chọn | 200 PublicCourse cho PUBLISHED hoặc learner đã ghi danh với archive được phép · ManagedCourse cho owner/Admin · 401 nếu gửi Bearer không hợp lệ, 404 nếu ngoài phạm vi |
| GET `/instructor/courses` | Bearer INSTRUCTOR · owned filters | 200 trang ManagedCourse sở hữu |
| POST `/courses` | Bearer INSTRUCTOR · `{title,category,level,description?}` | 201 ManagedCourse ở DRAFT |
| PATCH `/courses/:id` | Owner, DRAFT · ít nhất một metadata field | 200 ManagedCourse · cập nhật revision |
| DELETE `/courses/:id` | Owner, DRAFT | 204 · 409 nếu có enrollment/dependency |
| GET `/courses/:id/content` | Bearer · owner, Admin ngoài DRAFT, hoặc Learner enrolled có quyền đọc | 200 `{id,title,status,chapters,completedIds,total,progress,canManage,canRestore,deletionPolicy?}` · outline chứa ID/title/sortOrder và lesson outlines · deletionPolicy chỉ cho owner DRAFT, gồm blockedLessonIds/blockedChapterIds |
| GET `/lessons/:id` | Bearer · quyền như content | 200 lesson editor DTO thêm `courseId,completed,canComplete` · 404 nếu ngoài phạm vi |
| POST `/courses/:id/chapters` | Owner DRAFT · `{title}` | 201 chapter DTO `{id,courseId,title,sortOrder}` · tối đa 100 chapter/course |
| PATCH `/chapters/:id` | Owner DRAFT · `{title}` | 200 chapter DTO |
| DELETE `/chapters/:id` | Owner DRAFT | 204 · 409 nếu child lesson có progress hoặc attachmentKey |
| PATCH `/courses/:id/chapters/reorder` | Owner DRAFT · `{orderedIds}` | 204 · toàn bộ sibling IDs đúng một lần |
| POST `/chapters/:id/lessons` | Owner DRAFT · `{title,markdown?,videoUrl?}` | 201 DTO `{id,chapterId,title,sortOrder,markdown,videoUrl}` · tối đa 200 lesson/chapter |
| PATCH `/lessons/:id` | Owner DRAFT · không rỗng, subset của lesson fields | 200 lesson editor DTO |
| DELETE `/lessons/:id` | Owner DRAFT | 204 · 409 nếu có progress hoặc attachmentKey |
| PATCH `/chapters/:id/lessons/reorder` | Owner DRAFT · `{orderedIds}` | 204 · toàn bộ sibling IDs đúng một lần |
| PATCH `/courses/:courseId/lessons/:lessonId/move` | Owner DRAFT · `{sourceChapterId,destinationChapterId,destinationIndex,expectedSourceIds,expectedDestinationIds}` | 204 rỗng · chuyển trong cùng khóa học, ghi `LESSON_MOVED` và đọc lại `/courses/:courseId/content` |
| POST `/courses/:id/submit` | Owner DRAFT · body rỗng hoặc `{reason?}` | 200 ManagedCourse ở PENDING khi có ít nhất một lesson |
| POST `/courses/:id/reopen-draft` | Owner PUBLISHED/REJECTED · body rỗng hoặc `{reason?}` | 200 ManagedCourse ở DRAFT |
| POST `/courses/:id/archive` | Owner PUBLISHED · body rỗng hoặc `{reason?}` | 200 ManagedCourse ở ARCHIVED, audit lifecycle |
| POST `/courses/:id/restore` | Owner ARCHIVED có provenance phù hợp · body rỗng hoặc `{reason?}` | 200 ManagedCourse ở DRAFT · audit lifecycle · 409 nếu owner không có quyền restore |
| GET `/admin/courses` | Bearer ADMIN · catalog filters và status, mặc định PENDING | 200 trang ManagedCourse mọi owner theo filter |
| PATCH `/admin/courses/:id/status` | Bearer ADMIN · `{status,reason,expectedUpdatedAt}` | 200 ManagedCourse · chỉ PENDING → PUBLISHED/REJECTED, publish cần lesson · stale/invalid state 409, schema sai 400 |
| POST `/admin/courses/:id/archive` | Bearer ADMIN · `{reason}` | 200 ManagedCourse, PENDING/PUBLISHED → ARCHIVED, audit lifecycle |
| POST `/admin/courses/:id/restore` | Bearer ADMIN · `{reason}` | 200 ManagedCourse, ARCHIVED → DRAFT, audit lifecycle |
| GET `/admin/course-analytics` | Bearer ADMIN | 200 `{total,draft,pending,published,rejected,archived}` |
| GET `/admin/course-audit-logs` | Bearer ADMIN · `page,limit,courseId?` | 200 trang `{id,createdAt,actorId,actorRole,actorDisplayName,courseId,courseTitle,beforeStatus,afterStatus,reason}` · actorDisplayName nullable, giá trị hiện tại |
| GET `/courses/:id/enrollment` | Bearer Learner | 200 membership `{id,courseId,enrolledAt}` hoặc null (không kiểm tra visibility của course) |
| POST `/courses/:id/enroll` | Bearer Learner | 200 membership hiện có hoặc mới nếu PUBLISHED · 409 tự ghi danh, 404 nếu course không có hoặc không mở cho ghi danh mới |
| GET `/enrollments/me` | Bearer Learner · `page,limit` | 200 trang `{id,enrolledAt,course:{id,title,status,instructor:{displayName}},completed,total,progress,available}` |
| GET `/enrollments/me/overview` | Bearer STUDENT hoặc INSTRUCTOR · không nhận query | 200 [tổng quan học tập](#tổng-quan-học-tập) của người đang đăng nhập |
| PATCH `/lessons/:id/progress` | Bearer Learner enrolled có quyền đọc · `{completed:boolean}` | 200 `{completed,total,completedCount,progress}` · complete/undo idempotent |
| GET `/courses/:id/students/progress` | Owner · `page,limit` | 200 trang `{id,enrolledAt,user:{id,displayName},completed,total,progress}` |

- Course 400 cho schema sai, 401/403 cho auth/role, 404 khi thiếu quyền theo ownership/visibility, 409 cho state/dependency/reorder conflict và khi hết retry ghi. Text trim và cấm null byte. Title 1–150, category 1–80, description ≤10.000, Markdown ≤20.000, HTTPS video URL ≤2.048 không có credentials, có thể null. Reorder nhận mảng UUID duy nhất, tối đa 200. Server kiểm tra đúng tập sibling. Reason trim 1–1.000 ký tự. Bắt buộc cho Admin. Approve/reject bắt buộc `expectedUpdatedAt` UTC ISO chính xác tới millisecond từ Course đã review. Archive/restore có contract riêng.
- Learner đã ghi danh giữ quyền đọc khi archive từ PUBLISHED hoặc legacy được policy chấp nhận. Archive PENDING hoặc provenance mâu thuẫn/mơ hồ sẽ chặn. Instructor restore cần lifecycle event mới nhất là PUBLISHED → ARCHIVED bởi chính owner, với thời điểm không mơ hồ. Admin restore xử lý cả legacy. Restore về DRAFT và phải review lại.
- Trường `progress` dùng chung cho outline, danh sách ghi danh, cập nhật tiến độ và danh sách học viên của Instructor. Với số bài hoàn thành C và tổng số bài T, server kiểm tra cả hai là số nguyên an toàn và `0 ≤ C ≤ T`. Khi C bằng 0, kết quả là 0 kể cả khi T bằng 0. Khi `C = T > 0`, kết quả là 100. Các trường hợp còn lại dùng `Math.round((C / T) * 100)` giới hạn trong 1–99. Ví dụ 1/201 trả 1 và 199/200 trả 99. Dữ liệu vi phạm bất biến gây lỗi nội bộ, không tự sửa số đếm. Hình dạng DTO giữ nguyên. [Kiểm thử policy](../../backend/tests/course.policy.test.ts)

#### Tổng quan học tập

Danh sách ghi danh phân trang không có thời điểm hoàn thành bài. [Course Enrollment](../../backend/src/modules/course/course-enrollment.service.ts) đọc [tổng quan](../../backend/src/modules/course/learning-overview.ts) trong một giao dịch `RepeatableRead` để tổng hợp toàn bộ khóa của `identity.id` mà không tải từng trang và từng chương trình học về trình duyệt. [Route](../../backend/src/modules/course/course.routes.ts) trả 400 nếu truyền query, kể cả `userId`. Áp dụng 401, 403 và `no-store` như các route ghi danh khác.

| Trường trong `data` | Ý nghĩa |
|---|---|
| `asOf` | Mốc UTC của lần đọc. Bộ lọc hoạt động dùng mốc này. |
| `stats` | `enrolled` đếm mọi ghi danh. `unavailable` đếm khóa bị [policy](../../backend/src/modules/course/course.service.ts) chặn. Ba chỉ số còn lại chỉ tính khóa truy cập được. `inProgress` đếm khóa có `0 < completed < total`, `completedCourses` đếm khóa có `completed = total > 0`, `completedLessons` cộng số bài hoàn thành thuộc đúng khóa của từng ghi danh. Chưa ghi danh thì mọi số đếm bằng 0. |
| `courses` | Tối đa 3 phần tử `{id,title,progress}`. Ưu tiên khóa đang học, kế đến khóa có bài nhưng chưa hoàn thành bài nào, khóa đã hoàn thành, cuối cùng là khóa trống hoặc không khả dụng. `progress` là `{completed,total,percent}` theo quy tắc phần trăm chung. Khóa trống trả ba số 0. Khóa bị chặn trả `progress: null`. |
| `nextLesson` | `{courseId,courseTitle,chapterTitle,id,title}` hoặc `null` khi hết bài có thể học. Trong nhóm đang học, ưu tiên lần hoàn thành bài gần nhất còn hiệu lực. Khi bằng nhau hoặc chưa hoàn thành bài nào, ưu tiên `enrolledAt` rồi UUID ghi danh giảm dần. Chọn bài chưa hoàn thành đầu tiên theo `Chapter.sortOrder`, rồi `Lesson.sortOrder` tăng dần. |
| `activity` | Tối đa 5 phần tử `{courseId,courseTitle,lessonId,lessonTitle,at}` của khóa truy cập được, mới nhất trước, `at <= asOf`. Ghi danh dùng `Enrollment.enrolledAt` và cả hai trường bài học là `null`. Hoàn thành dùng `LessonProgress.completedAt`. Hoàn tác loại hoạt động tương ứng. |

Hai mảng rỗng khi chưa ghi danh. Không có dữ liệu mở bài, thời lượng hay chuỗi ngày học. [Schema Frontend](../../frontend/src/features/course/learning-overview.ts) · [Kiểm thử DB](../../backend/tests/course.integration.test.ts)

#### Chuyển bài học sang chương khác

- Hai UUID chương phải khác nhau. Hai mảng UUID tối đa 200 phần tử mỗi mảng ghi lại **đúng thứ tự** khi mở hộp thoại. Không lặp ID trong hoặc giữa hai mảng. `lessonId` xuất hiện đúng một lần ở nguồn. `destinationIndex` là số nguyên từ 0 đến độ dài mảng đích, kể cả hai đầu. Giá trị 0 hợp lệ cho chương trống. Server tính thứ tự cuối từ dữ liệu đã khóa.
- Trả 400 `VALIDATION_ERROR` cho UUID, field thừa, chỉ số hoặc cấu trúc snapshot sai. Trả 401 `UNAUTHENTICATED` khi phiên không hợp lệ, 403 `FORBIDDEN` khi sai role, 404 `NOT_FOUND` khi không sở hữu khóa học hoặc khi bài/chương không tồn tại trong khóa học.
- Trả 409 `CONFLICT` khi khóa học đã rời DRAFT, thứ tự hoặc thành viên của một trong hai chương đã thay đổi, chương đích đủ 200 bài, vùng tạm vượt Int32 hoặc hết lượt thử giao dịch. Bài đã chuyển sang chương khác cùng khóa học cũng làm snapshot cũ. Thay đổi riêng tiêu đề hay Markdown không làm thay đổi hai danh sách ID.
- Khi gặp 409, tải lại trước khi chọn vị trí và xác nhận lại. Nếu mất phản hồi, đọc lại cả hai chương và đối chiếu kết quả trước khi quyết định tiếp. Không tự gửi lại PATCH. Thao tác không tạo sự kiện kiểm duyệt.

Xem [routes](../../backend/src/modules/course/course.routes.ts), [schemas](../../backend/src/modules/course/course.schemas.ts), [course service](../../backend/src/modules/course/course.service.ts), [content service](../../backend/src/modules/course/course-content.service.ts), [thứ tự khi chuyển](../../backend/src/modules/course/lesson-move.ts), [enrollment service](../../backend/src/modules/course/course-enrollment.service.ts), [frontend DTO](../../frontend/src/features/course/course-data.ts), [frontend request hooks](../../frontend/src/features/course/course-hooks.ts), [integration tests](../../backend/tests/course.integration.test.ts).

### Learning Path Core

[CORE-07](https://github.com/anyl-mely/brainspace/issues/19) và [CORE-08](https://github.com/anyl-mely/brainspace/issues/20) dùng `/api/v1`, Bearer, `Cache-Control: no-store` và envelope chung. Mỗi STUDENT hoặc INSTRUCTOR thao tác trong phạm vi tài khoản của mình. Server lấy `ownerId` từ phiên. Thiếu hoặc mất phiên trả 401, ADMIN trả 403, tài nguyên riêng tư không tồn tại hoặc thuộc người khác trả 404. Sai UUID, body ngoài danh sách trường, PATCH rỗng hoặc query danh sách sai trả 400.

| Endpoint | Đầu vào | Kết quả |
|---|---|---|
| GET `/learning-paths` | `search,level,status,page,limit,sort` | 200 trang Path và boolean `generationEnabled` |
| POST `/learning-paths` | `title,goal,level,targetDays,minutesPerDay` | 201 Path, chưa có nhiệm vụ |
| POST `/learning-paths/generate` | Bốn ràng buộc, consent và khóa sinh | 200 bản nháp [PATH-02](#ai-learning-path) |
| POST `/learning-paths` với `mode: "ai"` | Bản đã sửa và khóa lưu | 201 Path kèm tiến độ |
| GET `/learning-paths/:id` | UUID lộ trình | 200 Path kèm `items` theo `sortOrder` tăng dần |
| PATCH `/learning-paths/:id` | Một hoặc nhiều trường như khi tạo | 200 Path |
| DELETE `/learning-paths/:id` | UUID lộ trình | 204, xóa kèm nhiệm vụ và giữ các chủ đề |
| POST `/learning-paths/:id/items` | `title` và đúng một trong `topicId,topicLabel`. Có thể thêm `description,estimatedMinutes,status` | 201 Item ở cuối lộ trình |
| PATCH `/learning-path-items/:id` | Một hoặc nhiều trường của Item như khi tạo. Tối đa một trong `topicId,topicLabel` | 200 Item |
| DELETE `/learning-path-items/:id` | UUID nhiệm vụ | 204 |
| PATCH `/learning-paths/:id/items/reorder` | `{orderedIds: string[]}` theo thứ tự đích | 204 |
| GET `/topics` | `search,page,limit,sort` | 200 trang Topic |
| POST `/topics` | `{label}` | 201 Topic mới hoặc 200 Topic đã có |

- Hai danh sách trả `{items,pagination:{page,limit,total}}`. `page` mặc định 1, tối đa 100.000. `limit` mặc định 20, tối đa 100. Chỉ nhận `sort=createdAt:desc`, thứ tự mặc định là `createdAt DESC, id DESC`. Lọc trước khi đếm và phân trang. Tìm chuỗi con literal tối đa 150 ký tự trong tiêu đề hoặc tên chủ đề chuẩn hóa, không phân biệt hoa thường.
- Path gồm `id,title,goal,level,targetDays,minutesPerDay,createdAt,updatedAt,status,completed,total,progress`. Mục tiêu bắt buộc, tối đa 10.000 ký tự. Trình độ `BEGINNER`, `INTERMEDIATE` hoặc `ADVANCED`. Thời gian 1–365 ngày và 15–480 phút/ngày, số nguyên. Tiêu đề lộ trình và nhiệm vụ dài 1–150 ký tự sau trim. Các trường văn bản cấm byte NUL.
- Item gồm `id,pathId,title,description,estimatedMinutes,sortOrder,status,topicId,topic`. Mô tả tối đa 10.000 ký tự, mặc định rỗng. Số phút là số nguyên không âm trong Int32, mặc định 0. Trạng thái mặc định `NOT_STARTED`, có thể đổi qua lại giữa ba giá trị. Server cấp thứ tự, không nhận `sortOrder` trong form.
- Topic gồm `{id,label}`. Chuẩn hóa Unicode NFKC, trim, gộp khoảng trắng, kiểm tra 1–150 ký tự và chuyển chữ thường cho khóa tra cứu. Khóa duy nhất `(ownerId,normalizedName)` giữ nguyên ID và cách viết của lần tạo đầu. Khi gửi `topicLabel`, thao tác tìm hoặc tạo nằm trong cùng giao dịch với nhiệm vụ. `topicId` ngoài quyền trả 404.
- Theo [Database Design](DATABASE_DESIGN.md), lộ trình có ít nhất một nhiệm vụ và tất cả hoàn thành là `COMPLETED`. Có nhiệm vụ đang học hoặc hoàn thành và vẫn còn nhiệm vụ chưa hoàn thành là `IN_PROGRESS`. Còn lại là `NOT_STARTED`, kể cả lộ trình trống. `progress` bằng `completed / total × 100`, trả 0 khi trống. Backend tính trên dữ liệu cùng snapshot, không lưu trạng thái lộ trình hay phần trăm.
- Mỗi giao dịch sửa lộ trình hoặc nhiệm vụ khóa dòng lộ trình của người sở hữu trước khi ghi. Reorder yêu cầu toàn bộ ID hiện tại đúng một lần. Trùng UUID trả 400. Thiếu, thừa, sai parent hoặc hết vùng tạm Int32 trả 409 `CONFLICT`. Hai bước cập nhật chuyển sang vùng tạm rồi đánh số từ 0, cùng commit hoặc rollback. Nếu hai lần reorder đều hợp lệ trên cùng tập ID, lần ghi sau quyết định thứ tự. Khi gặp 409, đọc lại danh sách trước khi thử lại.

[Routes](../../backend/src/modules/learning-path/learning-path.routes.ts) · [Validation](../../backend/src/modules/learning-path/learning-path.schemas.ts) · [Service](../../backend/src/modules/learning-path/learning-path.service.ts) · [Frontend DTO](../../frontend/src/features/learning-path/path-data.ts) · [Kiểm thử](../development/TESTING_GUIDE.md#learning-path-core).

### AI Learning Path

PATH-02 #28 đã có trong [router](../../backend/src/modules/learning-path/learning-path.routes.ts). Chỉ nhận JSON UTF-8 không nén, tối đa 100 KiB. Các POST sinh và xác nhận không nhận query hoặc trường dư. Cùng policy Bearer, owner và `private, no-store` với Core. Xem [ví dụ](#3-ví-dụ-dữ-liệu-gửi-và-nhận).

1. **Sinh** — `POST /learning-paths/generate` yêu cầu `goal,level,targetDays,minutesPerDay,requestKey,confirmProviderTransfer`. Mục tiêu sau trim dài 1–1.000 đơn vị UTF-16, tối đa 2.800 byte UTF-8. Giữ enum và số nguyên BR-02 ở trên. Khóa UUIDv4 mới, xác nhận đúng `true` cho mỗi lần gửi. Chỉ bốn ràng buộc học tập đi vào context. Không nhận ID tài liệu, owner, prompt hoặc model từ client.
2. **Xem trước** — 200 trả `data` gồm bốn ràng buộc đã kiểm tra, `title` và `items` có thứ tự. Tiêu đề lộ trình và nhiệm vụ dài 1–100, mô tả 1–160, nhãn chủ đề 1–80 sau chuẩn hóa, không dùng UUID làm nhãn từ model. 1–8 nhiệm vụ, mỗi `estimatedMinutes` là số nguyên dương. Tổng không vượt `targetDays × minutesPerDay`. Một nhiệm vụ có thể kéo dài nhiều ngày. Không ghi Path, Item hoặc Topic. Lượt AI được ghi theo [quota #26](../architecture/AI_SERVICE.md#ai-learning-path).
3. **Lưu** — `POST /learning-paths` nhận body thủ công cũ hoặc toàn bộ bản nháp đã chỉnh sửa có `mode: "ai"` và UUIDv4 riêng cho lần lưu. Với nhánh này, áp dụng giới hạn Path Core và 1–50 nhiệm vụ, mỗi nhiệm vụ có `title` 1–150, `description` bắt buộc 0–1.000, `estimatedMinutes` nguyên dương và đúng một trong `topicId` của owner hoặc `topicLabel` theo BR-10. Vẫn kiểm tổng phút. Server cấp ID, thứ tự, trạng thái và tiến độ. Ghi nguyên tử, trả 201 Path sau commit. Không cần provider hay bằng chứng nguồn AI.
4. **Đối soát** — [receipt UUIDv8](DATABASE_DESIGN.md#ai-learning-path) dùng chung giữa browser và API. Khi lặp cùng owner/key với body hợp lệ, trả 201 cùng ID và tóm tắt hiện có, giữ nguyên dữ liệu đã lưu. Mất phản hồi thì đọc `GET /learning-paths/:receiptId`. 404 có thể đến trước commit. Giữ khóa cho lần kiểm tra hoặc gửi lại chủ động, kể cả khi yêu cầu sau bị từ chối. Bảo đảm này kết thúc khi xóa lộ trình.

Lỗi dùng envelope chung. 400 sai JSON, input hoặc consent, 401 mất phiên, 403 sai vai trò, 404 Topic hoặc Path ngoài quyền, 405 sai method generate, 409 xung đột hoặc trùng khóa sinh, 413 quá dung lượng, 415 sai media type hoặc encoding, 429 quota hay giới hạn tần suất, 502 phản hồi AI không hợp lệ, 503 tắt hoặc dịch vụ không sẵn sàng, 504 quá hạn. Không tự phát lại POST.

### Knowledge Library Core

[Router](../../backend/src/modules/library/library.routes.ts) · [Zod](../../backend/src/modules/library/library.schemas.ts) · [Service](../../backend/src/modules/library/library.service.ts) · [Client](../../frontend/src/features/library/library-data.ts). Áp dụng cho #21–22, #24 và #25, LIB-01 đến LIB-04, LIB-06, BR-05/06/12. Bearer STUDENT hoặc INSTRUCTOR trên **mọi** request, kể cả nhận bytes. Backend lấy owner từ session, kiểm phiên lại trong giao dịch ghi. ADMIN nhận 403, thiếu phiên nhận 401. Tài nguyên khác owner, thẻ ngoài quyền hoặc tài liệu đã bị chặn trả 404. Response dùng `Cache-Control: private, no-store`.

| Request dưới `/api/v1` | Input | Thành công |
|---|---|---|
| GET `/documents` | `search, tagId, type, status, page, limit, sort` | 200 trang Document |
| POST `/documents` | multipart `file, title, tagIds?` | 201 chi tiết Document, `UPLOADED` |
| GET `/documents/:id` | UUID | 200 chi tiết Document |
| PATCH `/documents/:id` | `{title?,tagIds?}`, ít nhất một trường | 200 chi tiết Document |
| DELETE `/documents/:id` | UUID | 204 rỗng khi đã hoàn tất dọn dẹp |
| POST `/documents/:id/retry` | UUID, không có tham số, body rỗng hoặc JSON `{}` | 202 chi tiết Document sau khi chấp nhận xử lý lại |
| POST `/documents/:id/index` | JSON `{"confirmProviderTransfer":true,"expectedUpdatedAt":"2026-12-15T04:00:00.000Z"}`. Dùng đúng `updatedAt` đã xem | 202 `{id,status:"PROCESSING"}` khi đã nhận việc |
| GET `/documents/:id/download` | UUID | 200 `{grant,expiresAt}` |
| POST `/documents/:id/content` | JSON `{grant}` | 200 binary attachment |
| GET `/tags` | `search, page, limit, sort` | 200 trang Tag |
| POST `/tags` | `{name}` | 201 Tag |
| PATCH `/tags/:id` | `{name}` | 200 Tag |
| DELETE `/tags/:id` | UUID | 204 rỗng, chỉ xóa thẻ và liên kết |

- Trang gồm `{items,pagination:{page,limit,total}}`. Page 1–100.000, limit 1–100, mặc định 1/20. Sort duy nhất `createdAt:desc`, thứ tự `createdAt DESC, id DESC`. Search tối đa 150 ký tự, tìm chuỗi con literal tiêu đề hoặc tên thẻ chuẩn hóa, không phân biệt hoa thường. Lọc `type=pdf` hoặc `txt`, `tagId` UUID thuộc owner, `status` thuộc UPLOADED, PROCESSING, READY, FAILED. Loại DELETING trước đếm và phân trang.
- Tag gồm `id,name,createdAt,updatedAt`. Tên hiển thị qua NFKC, trim, gộp khoảng trắng. Khóa duy nhất theo owner và tên viết thường. Trùng tên hoặc xung đột ghi trả 409. Tag độc lập với Topic. Tiêu đề và tên thẻ dài 1–150 ký tự sau chuẩn hóa tương ứng. `tagIds` tối đa 100 UUID khác nhau. PATCH thay cả tập, `[]` gỡ hết, bỏ trường thì giữ nguyên.
- Document gồm `id,title,originalName,mimeType,sizeBytes,status,processingAttempts,chunkCount,indexing,indexingBusy,indexingAvailable,failureCode,canRetry,createdAt,updatedAt,tags`. Chi tiết thêm `extractedText` nullable. Không trả owner, object key, đường dẫn, lease, vector, nội dung chunk riêng hay lỗi nội bộ. Tệp mới có `extractedText=null`, các bộ đếm bằng 0. Chỉ nhận các trường ghi trong bảng.
- [Upload](../../backend/src/modules/library/upload.ts) nhận đúng một file, tối đa hai field văn bản (8 KiB/field), `tagIds` là chuỗi JSON mảng. Giới hạn file 10 MiB, tổng request thêm tối đa 32 KiB, 30 giây nhận multipart, hai lượt đồng thời/process. TXT `text/plain` cần UTF-8 hợp lệ và nội dung ngoài khoảng trắng, loại ký tự điều khiển bất thường và chữ ký PDF. PDF `application/pdf` kiểm header, startxref, EOF và cây trang bằng [PDF.js](../../backend/src/modules/library/pdf-check.ts) ở tiến trình riêng, 1–100 trang, 8 giây, V8 old space 128 MiB. Kiểm tra cấu trúc không xác nhận mọi stream hay phát hiện bản scan. Worker thực hiện bước đó sau upload.
- Lỗi input hoặc PDF hỏng/quá trang trả 400, timeout upload 408, quá cỡ 413, sai loại 415, hết lượt truyền 429 kèm `Retry-After`. Storage lỗi 503 `STORAGE_UNAVAILABLE`. Ghi file trước giao dịch metadata, dọn khi callback chưa thể commit. Nếu kết quả commit không chắc chắn thì giữ object chờ đối soát. Khi mất phản hồi upload, kiểm tra danh sách trước khi gửi lại.
- [Grant](../../backend/src/modules/library/download.ts) HMAC gắn với owner, session, document và hạn tuyệt đối 60 giây. Client giữ trong bộ nhớ, gửi qua body POST để tránh URL, history và access log. Kiểm tra quyền, hạn, trạng thái trước và sau đọc tối đa 10 MiB, tối đa bốn lượt tải đồng thời/process. Hết hạn trả 409 `GRANT_EXPIRED`. Xin grant mới khi thử lại. Hợp lệ nhiều lần trong TTL nếu phiên và tài liệu còn hiệu lực. Khóa ngẫu nhiên theo process, restart làm mất hiệu lực, nhiều instance cần định tuyến cùng instance hoặc quản lý khóa chung. Không thu hồi được bytes đã phát. Tệp trả đúng MIME, `nosniff`, `Content-Disposition: attachment` với tên `document-<uuid>.pdf` hoặc `.txt`.
- [Xóa theo BR-06](../../backend/src/modules/library/document-cleanup.ts) commit DELETING và xử lý citation trước khi xóa file. Dọn file idempotent ngoài transaction, xóa metadata kèm cascade và SET NULL theo [DB](DATABASE_DESIGN.md#delete-archive-và-idempotency). Lỗi sau khi khóa trả 503 `CLEANUP_PENDING`. Có thể gọi lại DELETE khi còn DELETING. [Server](../../backend/src/server.ts) tự quét tối đa 20 dòng lúc khởi động và 60 giây sau mỗi lượt, đưa lỗi về cuối hàng đợi. Sau khi hoàn tất, gọi lại trả 404. Không có đường khôi phục truy cập khi dọn thất bại.

### Document Processing Core

[#24](https://github.com/anyl-mely/brainspace/issues/24) · [Worker](../../backend/src/modules/library/document-worker.ts) · [Hợp đồng dữ liệu cho #25](DATABASE_DESIGN.md#document-processing-core). Trả envelope chuẩn `{success:true,data}` cho upload, đọc metadata và retry. Đọc trạng thái qua GET chi tiết hoặc danh sách.

| Trạng thái | Ý nghĩa trên dữ liệu do worker tạo |
|---|---|
| UPLOADED | Đã lưu riêng tư, chờ worker. HTTP 201 chỉ xác nhận upload. |
| PROCESSING, `chunkCount=0` | Đang trích xuất, chưa có văn bản. |
| PROCESSING, `chunkCount>0`, `indexing=false` | Đã lưu văn bản và các đoạn, chờ xác nhận. Dừng polling. |
| PROCESSING, `indexing=true` | Đang lập chỉ mục. Tiếp tục đọc trạng thái. |
| FAILED | Đọc `failureCode` và `canRetry`. Vẫn tải được bản gốc. Lỗi lập chỉ mục có thể giữ văn bản. |
| READY | Đã lưu đủ vector và metadata trong cùng giao dịch với READY. |

`POST /api/v1/documents/:id/retry` khóa dòng theo phiên và owner. UUID hoặc trường JSON/query sai trả 400. Áp dụng 401/403/404 như Library, kể cả 404 cho DELETING. Chỉ chấp nhận FAILED khi `processingAttempts < 3` (kể cả lượt đầu). Sai trạng thái trả 409 `DOCUMENT_NOT_FAILED`, hết lượt trả 409 `PROCESSING_LIMIT_REACHED`. Hai request cùng retry một lần lỗi chỉ có một lần chuyển trạng thái. Nếu mất phản hồi, đọc lại trước khi chủ động thử tiếp.

- Thiếu văn bản hoặc chunk thì xóa phần trích xuất dở trong giao dịch, trả 202 UPLOADED. Worker tăng bộ đếm khi nhận việc.
- Đã có văn bản và chunk sau lỗi embedding thì tăng bộ đếm ngay, trả 202 PROCESSING và giữ nguyên tập chunk chờ xác nhận lại. Cả hai nhánh xóa mã lỗi và lease, giữ object gốc.
- `failureCode=null` ngoài FAILED. [Danh sách mã công khai](../../backend/src/modules/library/document-text.ts) gồm `UNSUPPORTED_SCANNED_PDF` (PDF không có văn bản, chưa hỗ trợ OCR), `INVALID_PDF` (kể cả mật khẩu), `INVALID_TEXT_ENCODING`, `INVALID_TEXT_CONTENT`, `EMPTY_DOCUMENT`, `UNSUPPORTED_MEDIA_TYPE`, `FILE_TOO_LARGE`, `TEXT_LIMIT_EXCEEDED` (100.000 đơn vị UTF-16), `CHUNK_LIMIT_EXCEEDED` (100 đoạn hoặc giới hạn byte), `STORAGE_UNAVAILABLE`, `PROCESSING_TIMEOUT`, `EMBEDDING_FAILED` (lỗi lập chỉ mục hoặc phiên/lease hết hạn) và `PROCESSING_FAILED` cho lỗi khác. Lỗi từ chối tại upload vẫn dùng HTTP như trên.

### Lập chỉ mục AI

[POST /api/v1/documents/:id/index](../../backend/src/modules/library/library.routes.ts) dành cho STUDENT hoặc INSTRUCTOR sở hữu tài liệu. Không nhận query. JSON bắt buộc có `confirmProviderTransfer: true` và `expectedUpdatedAt` là giá trị `updatedAt` từ GET bản đã xem, UTC ISO với ba chữ số mili giây và hậu tố Z. Backend kiểm phiên bản trong UPDATE nhận claim. Sau khi sửa tiêu đề, retry hoặc hết chỗ ở #26, phải đọc và xác nhận lại bản mới. Gia hạn lease nội bộ không thay đổi phiên bản. Không nhận input AI, key, model, owner hoặc session từ body. `indexingAvailable` cho biết cấu hình và mốc thời gian cho phép dùng tính năng trên tài liệu, không bảo đảm provider đang hoạt động hoặc còn chỗ.

- 400 khi sai UUID, thiếu hoặc sai xác nhận hay timestamp hoặc có trường lạ. 401 khi thiếu hoặc hết phiên, 403 sai role, 404 khi khác owner, đã xóa hoặc DELETING.
- 409 `INDEX_NOT_AVAILABLE` nếu bản đã thay đổi, trước mốc Development, chưa trích xuất xong, lượt không hợp lệ, đang lập chỉ mục, READY hoặc FAILED. 409 `INDEX_SOURCE_INVALID` nếu tập đoạn thiếu, sai ID hoặc không khớp văn bản. Không nhận việc khi kiểm tra thất bại. 429 `RATE_LIMITED` khi hai chỗ trên process đã bận. 503 `AI_UNAVAILABLE` khi AI tắt, cấu hình không hợp lệ hoặc đang ngừng nhận việc.
- 202 dùng envelope `{"success":true,"data":{"id":"<uuid>","status":"PROCESSING"}}`. Sau khi nhận việc, đọc GET chi tiết hoặc danh sách. Không suy ra READY từ HTTP 202. Nếu mất phản hồi, đọc lại trước khi thao tác. Nếu #26 từ chối đặt chỗ do concurrency ngay trước batch đầu, GET trả PROCESSING với `indexingBusy=true`, `indexing=false`, `failureCode=null`, `canRetry=false`. Dừng polling, giữ số lượt, cho phép xác nhận mới trực tiếp qua `/index`. Không gọi `/retry` hoặc tự gửi lại. Các lỗi khác sau khi nhận việc được công bố qua FAILED và `failureCode`, không chuyển tiếp lỗi provider. Với `EMBEDDING_FAILED`, gọi retry khi còn lượt rồi xác nhận lại. Upload, đọc và retry không tự gửi dữ liệu cho AI.

Xem [vòng đời và khóa DB](DATABASE_DESIGN.md#lập-chỉ-mục-và-truy-xuất) và [hợp đồng nội bộ](../architecture/AI_SERVICE.md#embedding-và-retrieval). Retrieval và generation chỉ dùng nội bộ. Xem [API hội thoại](#gia-sư-ai).

### Smart Notes Core

[#23](https://github.com/anyl-mely/brainspace/issues/23) · LIB-05, BR-06 · [Router](../../backend/src/modules/notes/notes.routes.ts) · [Zod](../../backend/src/modules/notes/notes.schemas.ts) · [Service](../../backend/src/modules/notes/notes.service.ts) · [Client](../../frontend/src/features/notes/notes-data.ts).

Mỗi request cần Bearer hợp lệ của STUDENT hoặc INSTRUCTOR. Thiếu hoặc mất phiên trả 401, ADMIN nhận 403. Backend lấy `ownerId` từ phiên đã xác minh và kiểm lại quyền trong transaction ghi. Truy vấn danh sách, tổng số, đọc, sửa và xóa đều giới hạn theo chủ sở hữu. UUID hợp lệ nhưng không tồn tại hoặc ngoài quyền trả 404. Response dùng `Cache-Control: private, no-store` và JSON `{success:true,data}` trừ 204.

| Request dưới `/api/v1` | Đầu vào | Thành công |
|---|---|---|
| GET `/notes` | `page` 1–100.000, `limit` 1–100, mặc định 1 và 20 | 200 `{items,pagination:{page,limit,total}}` theo `updatedAt DESC, id DESC` |
| POST `/notes` | `{title,markdown,documentId?}` | 201 chi tiết |
| GET `/notes/:id` | UUID ghi chú | 200 chi tiết |
| PATCH `/notes/:id` | Một hoặc nhiều trường trong `{title?,markdown?,documentId?}` | 200 chi tiết sau sửa |
| DELETE `/notes/:id` | UUID ghi chú | 204 rỗng, giữ tài liệu |

- Mỗi mục có `id,title,createdAt,updatedAt,documentId,document`. Chi tiết thêm `markdown`. Khi còn liên kết hợp lệ, `document` chỉ gồm `id,title`. Khi mất nguồn hoặc nguồn đang DELETING, cả hai trường liên kết trả `null`. Không trả khóa lưu trữ, nội dung trích xuất hay định danh chủ sở hữu.
- Tiêu đề sau trim dài 1–150 ký tự Unicode. Markdown là chuỗi bắt buộc khi tạo, cho phép rỗng, giữ nguyên khoảng trắng và xuống dòng, tối đa 32 KiB UTF-8. Toàn bộ JSON sau mã hóa vẫn phải nằm trong giới hạn 100 KiB. Quá giới hạn JSON trả 413. Từ chối UTF-8 lỗi, NUL, surrogate đơn lẻ, UUID sai, trường lạ kể cả `ownerId`, PATCH rỗng và tham số danh sách ngoài bảng bằng 400. MVP chưa hỗ trợ tìm kiếm hay lọc nguồn.
- Bỏ `documentId` khi tạo để ghi chú độc lập, bỏ khi PATCH để giữ liên kết, gửi `null` để gỡ. Khi gửi UUID, [lockSource](../../backend/src/modules/library/library-db.ts) khóa dòng tài liệu cùng chủ chưa DELETING trước khi ghi. Tài liệu không khả dụng trả 404. Xung đột ghi trả 409. [Quy trình xóa Library](../../backend/src/modules/library/document-cleanup.ts) chặn nguồn trước khi dọn tệp. FK SET NULL khi xóa metadata, giữ tiêu đề và Markdown của ghi chú. Dùng lại [schema hiện hành](../../backend/prisma/schema.prisma).
- Markdown lưu dưới dạng nguồn. [Bản xem trước](../../frontend/src/features/notes/NoteEditor.tsx) dựng phần tử React từ tập cú pháp giới hạn, giữ HTML dưới dạng chữ và chỉ tạo liên kết HTTPS an toàn.

## Gia sư AI

[Router #27](../../backend/src/modules/tutor/tutor.routes.ts) · [Zod](../../backend/src/modules/tutor/tutor.schemas.ts) · [Schema Frontend](../../frontend/src/features/tutor/tutor-data.ts). Dưới `/api/v1`, dùng Bearer của STUDENT hoặc INSTRUCTOR, envelope chung và `Cache-Control: private, no-store`. Mọi thao tác giới hạn theo chủ sở hữu. JSON strict, tối đa 100 KiB. Trang mặc định 1, limit 20, tối đa 100.

| Endpoint | Input và kết quả trong data |
|---|---|
| GET `/conversations` | `search` theo tiêu đề, `page,limit,sort=updatedAt:desc`. Trả `items, pagination:{page,limit,total}`, cùng thời điểm thì ID giảm dần. Mỗi mục có `id,title,createdAt,updatedAt,document`. Nguồn gồm `id,title` hoặc null. |
| POST `/conversations` | `{documentId,title}`. 201 chi tiết. Một tài liệu READY có chỉ mục tương thích, tiêu đề trim 1–150. Không gọi AI. |
| GET, PATCH `/conversations/:id` | 200 chi tiết thêm `canSend`. PATCH chỉ nhận `{title}`. Mất nguồn trả `document:null,canSend:false`. Khi Tutor tắt, nguồn hợp lệ vẫn mở được. |
| DELETE `/conversations/:id` | 204 rỗng, xóa cả tin nhắn và giữ tài liệu. |
| GET `/conversations/:id/messages` | `page,limit` tính từ mới nhất. Hoặc dùng `before` bằng ID tin cũ nhất đã nhận và giữ page 1 để tránh lệch trang khi có tin mới. Trả `items` từ cũ đến mới trong trang, `pagination, nextBefore, sourceAvailable`. Hết trang trả `nextBefore:null`. |
| POST `/conversations/:id/messages` | Chỉ nhận `{question,requestKey,confirmProviderTransfer:true}`. Câu hỏi trim 1–1.000 đơn vị UTF-16, khóa UUIDv4 mới cho mỗi lượt chủ động. 201 `{user,assistant}` sau commit. |
| GET `/conversations/:id/messages/:messageId/sources/:position` | Vị trí 1–3 của trích dẫn thuộc tin ASSISTANT trong hội thoại. Kiểm lại phiên, chủ, nguồn và quote. Trả các trường trích dẫn kèm `content` của đoạn gốc và `suggestedQuestion` để người học xem, chỉnh và gửi nếu muốn. |

Tin nhắn gồm `id,createdAt,sender,body,status,citations`. USER có status null. Để đối soát sau mất phản hồi, ID tin USER là UUIDv8 lấy 16 byte đầu SHA-256 của `conversationId:requestKey` chữ thường, đặt bit phiên bản và RFC variant. ASSISTANT có `answered` kèm 1–3 nguồn `{documentId,chunkId,page,quote}` (PDF từ 1, TXT null), `insufficient` hoặc `unavailable` với mảng rỗng. Mở nguồn đã mất hoặc hỏi tiếp trả 409 `SOURCE_UNAVAILABLE`. Chỉ mục chưa sẵn sàng trả 409 `INDEX_NOT_READY`.

Lỗi input 400, phiên 401, role 403, sai chủ hoặc tài nguyên không tồn tại 404. Khóa trùng 409 `CONFLICT` cần đọc lại lịch sử. 429 `AI_QUOTA_EXCEEDED` khi hết lượt ngày, `RATE_LIMITED` khi bận hoặc provider giới hạn. 502 `AI_INVALID_RESPONSE`, 503 `AI_UNAVAILABLE` khi tắt hoặc `SERVICE_UNAVAILABLE` khi dịch vụ lỗi, 504 `UPSTREAM_TIMEOUT`. Xem [quota và kiểm nguồn](../architecture/AI_SERVICE.md#gia-sư-ai).

## Thẻ ghi nhớ

[Router FLASH-01](../../backend/src/modules/flashcard/flashcard.routes.ts) · [Zod DTO](../../backend/src/modules/flashcard/flashcard.schemas.ts) · [Bản nháp](../architecture/AI_SERVICE.md#tạo-thẻ-ghi-nhớ). Các đường dẫn dưới đây thuộc `/api/v1`, trả `Cache-Control: private, no-store`. Chỉ STUDENT và INSTRUCTOR có phiên hợp lệ. Thiếu hoặc mất phiên trả 401, ADMIN trả 403, tài nguyên không tồn tại hoặc ngoài quyền trả 404. Từ chối trường và query ngoài hợp đồng. Mọi lần tạo dùng `requestKey` UUIDv4 mới cho một thao tác logic.

| Phương thức và đường dẫn | Dữ liệu và kết quả thành công |
|---|---|
| GET `/flashcard-decks` | `search?` tìm chuỗi trong title, không phân biệt hoa thường, `page?`, `limit?`, `sort=createdAt:desc` tùy chọn, `receiptId?` lọc đúng ID bộ. Trả `{items, pagination, generationEnabled}`. |
| POST `/flashcard-decks` | 201 trả tóm tắt bộ mới. Chế độ `manual` nhận `{mode, title, requestKey, documentId?, cards?}` với 0–50 thẻ. Chế độ `ai` nhận `{mode, title, requestKey, documentId, expectedUpdatedAt, proof, cards}` sau khi người học xác nhận 1–50 thẻ, không trùng mặt trước sau chuẩn hóa. |
| POST `/flashcard-decks/generate` | `{documentId, expectedUpdatedAt, requestKey, count, confirmProviderTransfer:true}`, count nguyên 1–50. 200 trả `{title, documentId, expectedUpdatedAt, proof, cards}`. Mỗi thẻ có `front, back, topicLabel, source:{sourceId, page, excerpt}`. Chưa lưu bộ, thẻ hay chủ đề. |
| GET `/flashcard-decks/:id` | Tóm tắt kèm `cards, pagination`. Hỗ trợ `page?, limit?, receiptId?` để tìm ID thẻ, thứ tự `createdAt ASC, id ASC`. |
| PATCH `/flashcard-decks/:id` | `{title, expectedUpdatedAt}` trả 200 với tóm tắt mới. Nguồn cố định từ khi tạo. |
| DELETE `/flashcard-decks/:id` | 204, xóa cả thẻ và review con. |
| POST `/flashcard-decks/:id/cards` | Các trường của một thẻ và `requestKey`, trả 201 với thẻ mới. Có thể thêm sau khi bộ đã đủ 50 thẻ. |
| PATCH `/flashcards/:id` | `expectedUpdatedAt` và ít nhất một thay đổi cho nội dung hoặc chủ đề. Trả 200 với thẻ đã sửa. |
| DELETE `/flashcards/:id` | 204, xóa cả review của thẻ, giữ chủ đề. |

- Tóm tắt gồm `id, title, createdAt, updatedAt, cardCount, document`. Document là `{id,title}` hoặc null nếu chưa liên kết, mất nguồn, đang xóa hay không còn thuộc người dùng. Danh sách sắp theo `createdAt DESC, id DESC`. Phân trang mặc định trang 1, 20 dòng, tối đa 100 dòng, trả `{page, limit, total}` theo bộ lọc.
- Thẻ khi ghi gồm `front` 1–500, `back` 1–2.000 đơn vị UTF-16 và đúng một trong `topicId` hoặc `topicLabel` khi gán chủ đề. Tên bộ và chủ đề 1–150. Trim, cấm NUL và surrogate lẻ. Chỉ POST tạo bộ nhận tối đa 800 KiB để đủ cho 50 thẻ JSON escape toàn phần. Thẻ khi đọc gồm `id, front, back, updatedAt, topic:{id,label}`. Không nhận owner, dueAt, review, mã bộ đích hay đoạn nguồn do client tự khai.
- Mốc phiên bản dùng ISO UTC chính xác đến mili giây. Generate và confirm dùng phiên bản tài liệu đã xem. PATCH dùng phiên bản tài nguyên cần sửa. Lỗi 409 khi phiên bản, chữ ký, chỉ mục hoặc trạng thái không còn hợp lệ. 429 theo hạn mức, 502 khi đầu ra không đạt, 503 khi dịch vụ tắt hoặc không sẵn sàng, 504 khi hết thời gian. Lỗi giữa các nhóm không trả bản nháp dở dang.
- Khi tạo bộ hoặc thêm thẻ, server gán [ID biên nhận](DATABASE_DESIGN.md#bộ-thẻ-và-chủ-đề). Trùng khóa với tài nguyên còn tồn tại trả 409. Nếu mất phản hồi, đối chiếu bằng GET với `receiptId` trên danh sách tương ứng trước khi gửi lại thủ công với cùng khóa. Không gửi khóa tạo hoặc chữ ký qua URL. Mỗi lần chủ động tạo lại bằng AI cần xác nhận mới và có thể dùng thêm hạn mức.

### Ôn tập thẻ ghi nhớ

Áp dụng cùng envelope, quyền, kiểm tra phiên và no-store của FLASH-01. UUID được chuẩn hóa về chữ thường. Mọi mốc thời gian là ISO UTC độ chính xác mili giây.

- GET `/flashcards/due?page=1&limit=20` trả 200 với `{asOf, items, pagination:{page,limit,total}}`. Chỉ nhận page 1–100000, limit 1–100. Cùng một snapshot đếm và lấy các thẻ có bộ và chủ đề thuộc người gọi, `dueAt <= asOf` theo giờ server, tăng dần theo `dueAt, id`. Mỗi item gồm `id, front, back, topic:{id,label}, deck:{id,title}, dueAt, updatedAt`. Dashboard và danh sách bộ lấy total với limit=1.
- POST `/flashcards/:id/reviews` nhận đúng `{rating, requestKey, expectedUpdatedAt, repeatOfReviewId?}`. Dùng UUIDv4 mới cho một đánh giá, giữ nguyên payload khi gửi lại. Trả 201 khi tạo, 200 khi phát lại cùng khóa và rating trên cùng thẻ. Data gồm `{review:{id,flashcardId,rating,reviewedAt,nextDueAt,updatedAt}, current:{updatedAt,dueAt}}`. Phiên bản trong review là phiên bản thẻ ngay sau lần ghi đó. Biên nhận bất biến, current mô tả thẻ tại lúc xử lý yêu cầu và có thể đã thay đổi.
- Sau khi kiểm quyền và khóa, đối chiếu khóa trước phiên bản và hạn. Khác rating trả 409 `REVIEW_KEY_CONFLICT`. Ghi mới cần phiên bản hiện hành (409 `STALE_CARD`) và thẻ đến hạn (409 `CARD_NOT_DUE`). Nếu có `repeatOfReviewId`, phải là ID của AGAIN trên chính thẻ, khớp phiên bản và lịch hiện hành (409 `INVALID_REPEAT`), kể cả khi đã đến hạn. Đây là cách duy nhất để ôn sớm.
- Server ghi lịch từ reviewedAt trong cùng giao dịch. AGAIN cộng 10 phút, HARD cộng 24 giờ, GOOD cộng 72 giờ, EASY cộng 168 giờ. Trong phiên mở, AGAIN quay về cuối hàng đợi với phiên bản mới. Khi đóng phiên, lịch đã ghi vẫn có hiệu lực. Không gửi lại tự động khi mất phản hồi.
- POST `/flashcards/review-status` chỉ đọc, nhận `{flashcardId,requestKey,expectedUpdatedAt}` trong JSON để tránh đưa khóa vào URL. Khi gửi lại gặp 404/409 sau khi mất phản hồi, người học có thể kiểm tra riêng trong phạm vi tài khoản. Trả 200 với `{state}`. `UNAVAILABLE` nghĩa là không có thẻ khả dụng của người gọi (kể cả ID ngoài quyền), không kết luận lịch sử trước khi xóa. `SUPERSEDED` nghĩa là phiên bản đã thay đổi và không có biên nhận cho khóa này trong cùng snapshot. Hai trạng thái này cho phép kết thúc đối chiếu mà không cộng tiến độ. `REPLAY` yêu cầu tiếp tục dùng đúng thao tác cũ, kể cả khi server chưa thấy khóa và phiên bản vẫn khớp.

## Quiz Core

[#29](https://github.com/anyl-mely/brainspace/issues/29) · QUIZ-01/02, AI-06 · [Router](../../backend/src/modules/quiz/quiz.routes.ts) · [Zod](../../backend/src/modules/quiz/quiz.schemas.ts) · [Service](../../backend/src/modules/quiz/quiz.service.ts) · [Kiểm thử T15](../development/TESTING_GUIDE.md#quiz-core)

Các đường dẫn dưới đây dùng tiền tố `/api/v1`, Bearer và phiên còn hiệu lực của STUDENT hoặc INSTRUCTOR. Phản hồi riêng tư dùng `Cache-Control: private, no-store`. Chủ sở hữu lấy từ phiên. Đối tượng ngoài quyền và đối tượng không tồn tại cùng trả 404. Tất cả JSON và query được kiểm chặt. GET và DELETE không nhận body. Chỉ GET danh sách nhận query. Độ dài URL tối đa 4.096. Giới hạn 480 KiB dành riêng cho POST tạo và PATCH, đủ cho 20 câu với ký tự escape JSON. Generate dùng giới hạn 100 KiB.

| Phương thức và đường dẫn | Đầu vào | Kết quả trong `data` |
|---|---|---|
| GET `/quizzes` | `page` 1–100000, `limit` 1–100, mặc định 1 và 20. `search` tối đa 150, tìm chuỗi con của tên, `difficulty` tùy chọn | 200, `items` tóm tắt theo `createdAt DESC, id DESC`, `pagination {page,limit,total}`, `generationEnabled`, thêm `generationFrom` nếu AI bật và có mốc giới hạn |
| POST `/quizzes` | `mode`, `requestKey`, `title`, `difficulty`, `questions` và trường nguồn theo chế độ | 201, tóm tắt của bài đã lưu |
| POST `/quizzes/generate` | `documentId`, `expectedUpdatedAt` của tài liệu, `count` nguyên 1–20, `difficulty`, `requestKey`, `confirmProviderTransfer: true` | 200, bản nháp gồm `title`, `difficulty`, `documentId`, `expectedUpdatedAt`, `proof`, `questions` với `topicLabel` và `source {sourceId,page,excerpt}`. Trang TXT là null |
| GET `/quizzes/:id` | ID UUID của bài | 200, tóm tắt kèm `questions` theo thứ tự, mỗi câu có `id`, nội dung và `topic {id,label}` |
| PATCH `/quizzes/:id` | `expectedUpdatedAt` của Quiz, `title`, `difficulty`, toàn bộ `questions`. Chỉ PATCH nhận `id` của câu cũ | 200, tóm tắt phiên bản mới |
| DELETE `/quizzes/:id` | ID UUID của bài | 204 rỗng, giữ snapshot lịch sử |

Tóm tắt gồm `id, title, difficulty, questionCount, createdAt, updatedAt, document`. Nguồn là `{id,title}` hoặc null khi không có liên kết, đã mất hoặc DELETING. Danh sách không chứa đáp án. Chi tiết dành riêng cho quản lý, có cả đáp án và lời giải. [Quiz Attempts #31](#quiz-attempts) dùng DTO riêng cho người làm bài.

- Mọi phiên bản là ISO UTC chính xác đến mili giây. `difficulty` nhận BEGINNER, INTERMEDIATE hoặc ADVANCED. Tên bài dài 1–150. Mỗi bài có 1–20 câu. Mỗi câu có `prompt` 1–500, `options` đúng bốn chuỗi dài 1–300, `correctIndex` nguyên 0–3, `explanation` 1–2.000 và đúng một trong `topicId` UUID hoặc `topicLabel` 1–150.
- Đếm đơn vị UTF-16 sau trim, loại NUL và surrogate lỗi. Nhãn phải hợp lệ cả sau chuẩn hóa. So trùng prompt trong bài và lựa chọn trong câu bằng NFKC, gộp khoảng trắng và chữ thường. Giữ nguyên khoảng trắng nội bộ của nội dung hiển thị. Server gán thứ tự theo mảng. PATCH bỏ câu vắng mặt, từ chối ID trùng hoặc ngoài bài, không đổi nguồn.
- `mode: manual` có thể thêm `documentId` thuộc người dùng, chưa DELETING. `mode: ai` yêu cầu ID, phiên bản tài liệu và proof 64 ký tự hex từ [bản nháp đã kiểm nguồn](../architecture/AI_SERVICE.md#quiz-core). Người dùng được sửa mọi nội dung và số câu. Khi lưu bỏ `source`, gửi khóa tạo riêng và kiểm lại toàn bộ nguồn trong giao dịch.
- Mỗi thao tác tạo dùng một UUIDv4. ID bài là UUIDv8 từ 16 byte đầu SHA-256 của `JSON.stringify(["quiz-create/v1",ownerId,requestKey])` với bit phiên bản và variant RFC. Cùng khóa đã tồn tại trả tóm tắt hiện có, kể cả khi đổi nội dung hợp lệ. Cạnh tranh khóa có thể trả 409. Sau mất phản hồi chỉ đối soát GET đúng ID. GET 404, lỗi GET hoặc POST sau bị từ chối đều chưa loại trừ lần ghi trước. [Client](../../frontend/src/features/quiz/quiz-data.ts) giữ khóa tới khi nhận đúng biên nhận. Xóa Quiz cũng xóa biên nhận, không có tombstone.

Lỗi gồm 400 VALIDATION_ERROR, 401 UNAUTHENTICATED, 403 FORBIDDEN, 404 NOT_FOUND, 405 METHOD_NOT_ALLOWED, 409 CONFLICT/SOURCE_CHANGED/INDEX_NOT_READY/INVALID_STATE, 413 PAYLOAD_TOO_LARGE, 415 UNSUPPORTED_MEDIA_TYPE, 429 AI_QUOTA_EXCEEDED/RATE_LIMITED, 502 AI_INVALID_RESPONSE, 503 AI_UNAVAILABLE/SERVICE_UNAVAILABLE và 504 UPSTREAM_TIMEOUT. [Ánh xạ Shared AI](../../backend/src/modules/ai/ai-error.ts) không trả lỗi thô của nhà cung cấp.

## Learning Analytics

[#34](https://github.com/anyl-mely/brainspace/issues/34) · ANA-01/04 · [Router](../../backend/src/modules/analytics/analytics.routes.ts) · [DTO](../../backend/src/modules/analytics/analytics.schemas.ts) · [Công thức và nguồn](DATABASE_DESIGN.md#learning-analytics) · [T20](../development/TESTING_GUIDE.md#learning-analytics).

`GET /api/v1/analytics/overview?days=7` trả 200 với `{success:true,data}`. Chỉ chấp nhận một tham số `days` có giá trị chính xác `7` hoặc `30`. Bỏ qua tham số này khi muốn dùng mặc định 7. Không nhận GET body hoặc bộ lọc người dùng. Bearer phải thuộc phiên hợp lệ của STUDENT hoặc INSTRUCTOR đang ACTIVE và đã xác minh email. Server lấy người dùng từ phiên và kiểm tra lại trong transaction. Header tùy chỉnh không quyết định chủ sở hữu. Phản hồi riêng tư và lỗi đều có `Cache-Control: private, no-store`. Endpoint quản trị `/admin/analytics` có hợp đồng riêng.

| Trường trong data | Kiểu và ý nghĩa |
|---|---|
| `asOf, days, activityFrom` | Mốc server và cận dưới dạng ISO UTC mili giây, số ngày là 7 hoặc 30. Chỉ lọc hoạt động trong đoạn đóng từ asOf trừ days × 24 giờ đến asOf. |
| `learningPaths` | totalPaths, completedPaths, totalItems, completedItems, progressPercent. Tổng theo mục trên toàn bộ lộ trình. |
| `courses` | totalEnrollments, accessibleEnrollments, unavailableEnrollments, totalLessons, completedLessons, progressPercent. Chỉ tính bài của khóa được phép học. |
| `quizzes` | submittedAttempts, totalQuestions, answeredQuestions, correctAnswers, unansweredQuestions, accuracyPercent. Tất cả lượt đã nộp kể cả luyện lại. Chưa có câu đã trả lời thì accuracyPercent là null. |
| `flashcards` | totalCards, dueCards. Hạn ôn nhỏ hơn hoặc bằng asOf. |
| `studyTime` | `{status:"UNAVAILABLE",activeSeconds:null}`. Chưa có nguồn đo thời lượng. |
| `activity` | `{items,hasMore}`. Tối đa 20 mục, sắp theo occurredAt giảm dần, type tăng dần theo thứ tự ASCII rồi id giảm dần. hasMore khi có mục thứ 21. |

Các bộ đếm là số nguyên không âm. Phần trăm nằm trong [0, 100]. Tiến độ khi mẫu số bằng 0 là 0. Các chỉ số ngoài activity không phụ thuộc days. Hai yêu cầu ở hai thời điểm khác nhau có thể phản ánh dữ liệu mới.

Mỗi hoạt động có `type, id, occurredAt, title`. id là UUID bản ghi sự kiện. PATH_CREATED và QUIZ_SUBMITTED dùng trực tiếp id của lộ trình và lượt làm bài. COURSE_ENROLLED thêm courseId, LESSON_COMPLETED thêm courseId và lessonId, FLASHCARD_REVIEWED thêm deckId. Không có URL tự do, nội dung thẻ, đáp án, lời giải, snapshot thô hoặc thông tin tài khoản. Mở chi tiết vẫn phải kiểm quyền tại API đích.

400 cho query không hợp lệ, trùng, trường lạ hoặc GET có body. 401 cho phiên thiếu, hết hạn hoặc thu hồi. 403 khi bị từ chối quyền, gồm ADMIN. 405 khi sai phương thức, OPTIONS theo CORS chung. 409 `INVALID_ATTEMPT` khi dữ liệu lượt nộp không thể xác minh, `INVALID_ANALYTICS` khi kết quả tổng hợp không hợp lệ hoặc `CONFLICT` khi transaction xung đột. Dùng error envelope hiện có. Không thay lỗi bằng dữ liệu rỗng. Xem thêm [kết quả theo chủ đề #35](#topic-analytics).

### Topic Analytics

[#35](https://github.com/anyl-mely/brainspace/issues/35) · ANA-02 · [Schema](../../backend/src/modules/analytics/topics.schemas.ts) · [Nguồn](DATABASE_DESIGN.md#topic-analytics) · [T20](../development/TESTING_GUIDE.md#topic-analytics).

`GET /api/v1/analytics/topics` dùng xác thực và lỗi của overview, gồm `Cache-Control: private, no-store`. STUDENT và INSTRUCTOR chỉ xem dữ liệu học của mình. Không nhận bộ chọn tài khoản. Query chỉ gồm các giá trị đơn sau.

| Tham số | Quy tắc |
|---|---|
| days | Bỏ qua để xem toàn lịch sử đến asOf. Chỉ chấp nhận 7 hoặc 30 nếu có. Lọc submittedAt trong khoảng UTC đóng từ asOf − days × 24 giờ đến asOf. |
| page | Số nguyên thập phân 1–100000, mặc định 1 |
| limit | Số nguyên thập phân 1–100, mặc định 20 |

Không nhận số có dấu, số 0 ở đầu, tham số trống, lặp, array, trường khác hoặc body. Ví dụ dữ liệu trả về cho một chủ đề trong toàn lịch sử.

```json
{
  "success": true,
  "data": {
    "asOf": "2026-12-17T04:00:00.000Z",
    "days": null,
    "from": null,
    "items": [
      {
        "topicId": "11111111-1111-4111-8111-111111111111",
        "label": "React Hooks",
        "correctCount": 3,
        "answeredCount": 5,
        "accuracy": 60,
        "classification": "PRACTICE_MORE"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1 }
  }
}
```

Khi lọc, days là số và from là ISO UTC chính xác tới mili giây. Mỗi yêu cầu có snapshot riêng. Sắp xếp theo normalizedName với collation C, sau đó theo UUID tăng dần. total tính trước khi phân trang và gồm cả chủ đề chưa có mẫu. Trang vượt phạm vi trả mảng rỗng và tổng thực.

Mẫu là số câu có lựa chọn trong các lượt đã nộp. accuracy = correctCount / answeredCount × 100, bằng null khi mẫu bằng 0. Dưới 5 mẫu trả INSUFFICIENT_DATA dù tỷ lệ là 0% hay 100%. Từ 5 mẫu, so sánh tỷ lệ chính xác trước khi làm tròn. Dưới 60% trả REINFORCE, từ 60% đến dưới 80% trả PRACTICE_MORE, từ 80% trả GOOD.

Lỗi 409 INVALID_ATTEMPT khi không xác minh được lượt thuộc phạm vi, thiếu submittedAt hoặc có tham chiếu Topic thiếu/sai chủ sở hữu. Không trả số liệu một phần, nội dung câu hỏi, câu trả lời, snapshot, ID tài khoản hoặc URL. Bộ lọc của endpoint này độc lập với overview.

### Review Recommendations

[#36](https://github.com/anyl-mely/brainspace/issues/36) · ANA-03 · [Schema](../../backend/src/modules/analytics/recommendations.schemas.ts) · [Xếp hạng](DATABASE_DESIGN.md#review-recommendations) · [T21](../development/TESTING_GUIDE.md#review-recommendations).

`GET /api/v1/analytics/recommendations` trả 200 với envelope success/data và `Cache-Control: private, no-store`. Chỉ STUDENT hoặc INSTRUCTOR đã xác thực. Lấy danh tính từ phiên. Không nhận tham số, bộ lọc hay body. Trả 400 cho query kể cả days, page, limit, ownerId, khóa trùng, URL dài hơn 4096 hoặc body. 401 cho phiên không hợp lệ, 403 cho ADMIN, 405 khi sai method. OPTIONS theo CORS chung.

| Trường trong data | Ý nghĩa |
|---|---|
| asOf | Mốc UTC do server lấy một lần trong transaction, chính xác tới mili giây |
| dueCards | Tổng thẻ đến hạn của người học, bao gồm đúng mốc, kể cả ngoài batch ôn |
| weakTopicCount, hasMoreWeakTopics | Tổng chủ đề REINFORCE trước giới hạn và cờ tổng lớn hơn 5 |
| weakTopics | Đúng min(tổng, 5) nhóm theo ưu tiên. Mỗi nhóm gồm topicId (UUID), label, correctCount, answeredCount, accuracy (phần trăm), classification luôn là REINFORCE và targets |
| targets | 0–3 đích theo thứ tự bảng dưới. Mỗi đích chỉ gồm type, title và trường UUID tương ứng |

| type | UUID | Điều kiện |
|---|---|---|
| QUIZ_RESULT | attemptId | Lượt đã nộp có đáp án đã chọn sai thuộc chủ đề. Dùng tiêu đề snapshot |
| QUIZ | quizId | Thay cho QUIZ_RESULT khi thiếu lượt an toàn. Bài hiện có, dùng được và có câu thuộc chủ đề |
| FLASHCARD_DECK | deckId | Bộ còn thẻ thuộc chủ đề, kể cả thẻ chưa đến hạn |
| DOCUMENT | documentId | Tài liệu đọc được qua liên kết hiện tại của bài hoặc bộ thẻ cùng chủ đề |

Mọi đích thuộc chính người gọi. API không trả URL, thông tin phiên, nội dung câu hỏi, đáp án, mặt thẻ, khóa lưu trữ hay nội dung tài liệu. Lỗi 409 dùng `INVALID_ATTEMPT` cho lịch sử hỏng hoặc tham chiếu Topic sai kể cả ngoài top 5, `INVALID_ANALYTICS` cho kết quả tổng hợp bất nhất và `CONFLICT` cho xung đột giao dịch. Lỗi giữ nguyên envelope chuẩn. Đọc đề xuất không tạo lượt làm, lần ôn hay yêu cầu AI.

## Quiz Attempts

[#31](https://github.com/anyl-mely/brainspace/issues/31) · QUIZ-03 · BR-07 · [Router](../../backend/src/modules/quiz/quiz.routes.ts) · [Schemas](../../backend/src/modules/quiz/attempt.schemas.ts) · [Service](../../backend/src/modules/quiz/attempt.service.ts)

Các đường dẫn dưới đây có tiền tố `/api/v1`. Dùng Bearer với phiên còn hiệu lực, tài khoản ACTIVE đã xác minh, role STUDENT hoặc INSTRUCTOR. Chỉ chủ sở hữu được tạo lượt trên Quiz của mình và đọc hoặc nộp lượt của mình. Mọi phản hồi đều có `Cache-Control: private, no-store`. Thành công dùng envelope `{success:true,data}`. Ba route #31 không nhận query, GET có body hay trường ngoài hợp đồng. POST dùng JSON UTF-8, tối đa 100 KiB.

| Phương thức và đường dẫn | Body | Phản hồi |
|---|---|---|
| `POST /quizzes/:id/attempts` | `{requestKey}`, UUIDv4 | 201, lượt mới hoặc lượt đã lưu theo cùng mã |
| `GET /quiz-attempts/:id` | Không có | 200, trạng thái hiện hành theo chủ lượt |
| `POST /quiz-attempts/:id/submit` | `{answers:[{questionKey,selectedIndex}]}` | 200, kết quả SUBMITTED đã lưu |

Mã lượt được tạo từ 16 byte đầu SHA-256 của UTF-8 `JSON.stringify(["quiz-attempt/v1", ownerId, quizId, requestKey])`, các UUID viết thường, đặt version 8 và variant RFC. Đây là namespace riêng với tạo Quiz. Cùng chủ, Quiz và khóa có thể tìm lại lượt đã lưu ngay cả khi Quiz gốc bị xóa. Một hành động bắt đầu mới dùng khóa mới. GET 404 có thể đến trước commit. Khi mất phản hồi, giữ nguyên mã và đối soát bằng GET hoặc gửi lại có chủ đích.

- Cả hai DTO có `id, status, quizId, title, difficulty, createdAt, questions`. Thời gian là ISO UTC đến mili giây. `quizId` có thể null. Mỗi câu có `questionKey` là UUID, `prompt`, bốn `options` theo thứ tự và `topic: {id,label}`.
- IN_PROGRESS chỉ thêm `questionCount`. [Player](../../frontend/src/features/quiz/Player.tsx) không dùng endpoint chi tiết trình soạn. Không trả đáp án đúng, lời giải, điểm, lựa chọn, snapshot thô, chủ sở hữu hoặc dữ liệu nguồn.
- SUBMITTED thêm `submittedAt, totalQuestions, correctCount, unansweredCount, score` và trả thêm `selectedIndex, correctIndex, isCorrect, explanation` cho từng câu. GET và POST gửi lại dùng cùng biên nhận. Giao diện #31 chỉ hiển thị tổng kết.
- `answers` có 0–20 phần tử, mỗi khóa duy nhất và thuộc snapshot. Chỉ nhận số nguyên 0–3 hoặc null. Thiếu câu và chọn null đều tính sai. Không nhận điểm hoặc cờ đúng sai. Sau khi nộp thành công, payload hợp lệ khác vẫn trả kết quả đầu tiên, không ghi lại. [Cách khóa và tính điểm](DATABASE_DESIGN.md#quiz-attempts).
- 400 khi ID, JSON, khóa hoặc lựa chọn sai. 401 khi phiên không hợp lệ, 403 khi role bị từ chối, 404 khi thiếu hoặc khác chủ, 405 khi sai phương thức. 409 cho xung đột hoặc `INVALID_ATTEMPT` khi dữ liệu đã lưu không nhất quán. 413 khi quá lớn, 415 khi sai kiểu nội dung hoặc encoding. Client xử lý 429, lỗi mạng và 5xx bằng đối soát có chủ đích. Không dùng AI hay quota để chấm.

## Quiz Results

[#32](https://github.com/anyl-mely/brainspace/issues/32) · QUIZ-04 · BR-07 · BR-13 · [Giao dịch và snapshot](DATABASE_DESIGN.md#quiz-results) · [Giao diện](UI_DESIGN.md#quiz-results) · [Kiểm thử T17](../development/TESTING_GUIDE.md#quiz-results).

Dùng cùng tiền tố `/api/v1`, xác thực Bearer, quyền STUDENT/INSTRUCTOR, envelope và `Cache-Control: private, no-store` kể cả lỗi như [Quiz Attempts](#quiz-attempts). Backend lấy chủ lượt từ phiên và kiểm lại trong giao dịch. ADMIN nhận 403. ID không tồn tại hoặc thuộc người khác trả 404.

| Phương thức và đường dẫn | Đầu vào | Dữ liệu thành công |
|---|---|---|
| `GET /quiz-attempts` | Chỉ query `page` 1–100000 và `limit` 1–100, mặc định 1 và 20 | 200, `{items,pagination:{page,limit,total}}` |
| `GET /quiz-attempts/:id` | UUID của lượt | 200, DTO #31. Chỉ SUBMITTED mới trả chi tiết kết quả |
| `POST /quiz-attempts/:id/retry` | UUID của lượt gốc và JSON duy nhất `{requestKey}` UUIDv4 | 201, Player IN_PROGRESS khi tạo mới hoặc biên nhận hiện tại khi gửi lại |
| `POST /quiz-attempts/:id/submit` | `answers` như #31 trên ID mới | 200, kết quả lần nộp thành công đầu tiên của lượt mới |

- Lịch sử chỉ có lượt SUBMITTED của chính người gọi, sắp theo `submittedAt DESC, id DESC`. Mỗi phần tử chỉ có `id, status, quizId, title, difficulty, createdAt, submittedAt, totalQuestions, correctCount, unansweredCount, score`. Trang vượt phạm vi trả mảng rỗng và tổng thực. Không nhận bộ lọc chủ sở hữu, trạng thái hoặc thứ tự tùy ý. Một dòng lỗi trong trang làm cả yêu cầu trả 409 `INVALID_ATTEMPT`.
- Chi tiết dùng snapshot và các câu trả lời đã lưu. Điểm, thời gian, nội dung, thứ tự, chủ đề và lời giải không đổi sau khi sửa hoặc xóa Quiz. Khi `quizId=null`, vẫn xem được kết quả và luyện lại. Câu sai đã chọn có `selectedIndex != null` và `isCorrect=false`. Câu bỏ trống có `selectedIndex=null`, cũng tính sai theo BR-07.
- Server tự chọn tất cả câu có `isCorrect=false`. Body luyện lại phải là JSON UTF-8 không nén, tối đa 100 KiB. Từ chối trường lạ hoặc query (400), quá lớn (413), kiểu dữ liệu hoặc mã hóa không hỗ trợ (415). Từ chối nguồn chưa nộp bằng 409 `ATTEMPT_NOT_SUBMITTED`, nguồn đúng hết bằng 409 `NO_WRONG_QUESTIONS`. Không tạo lượt rỗng.
- Dùng cùng thuật toán SHA-256 → UUIDv8 như #31 với đầu vào UTF-8 `JSON.stringify(["quiz-retry/v1", ownerId, sourceAttemptId, requestKey])`, UUID viết thường. Cùng chủ, lượt nguồn và khóa luôn trả cùng lượt, kể cả khi đã SUBMITTED. Một khóa mới tương ứng với một lần luyện mới do người dùng xác nhận. Sau khi mất phản hồi, kiểm tra bằng GET theo ID đã suy ra hoặc gửi lại POST cùng khóa. Lỗi 400, 404, 409, 429 hay 5xx ở yêu cầu sau không chứng minh yêu cầu trước chưa ghi thành công. Khi gặp 401 cần xác thực lại. Không tự động gửi POST.

## Thiết kế ban đầu và lịch sử hợp đồng

Các mục dưới đây giữ baseline và ví dụ thiết kế của BrainSpace 1.0. Xem [Learning Path Core](#learning-path-core) cho hợp đồng thủ công hiện hành. Tham khảo [Module Status](../development/MODULE_STATUS.md) trước khi dùng một endpoint trong mục này.

## 1. Quy ước chung

Request cần xác thực sử dụng `Authorization: Bearer <access-token>`; làm mới phiên qua HttpOnly cookie, kết hợp kiểm tra CSRF/Origin khi phù hợp. Endpoint công khai được ghi rõ trong bảng. Mỗi tài nguyên phải được giới hạn theo người sở hữu đã xác thực, quyền của giảng viên hoặc quyền ghi danh tương ứng; phạm vi Admin chỉ phục vụ chức năng quản trị. Trả 404 khi người gọi không có quyền nhìn thấy tài nguyên riêng tư, 403 khi vai trò không được phép, 401 khi chưa xác thực hoặc phiên đã hết hạn/bị thu hồi. Dùng 201 khi tạo tài nguyên, 202 khi tiếp nhận xử lý bất đồng bộ, 200 khi đọc/cập nhật, 204 khi xóa và không trả body, 400 khi đầu vào không hợp lệ, 409 khi xung đột, 429 khi vượt giới hạn tần suất/quota, 502/503/504 khi provider/dịch vụ gặp lỗi và 500 khi có lỗi ngoài dự kiến. Không trả stack trace. Phản hồi 204 không có body.

```json
{
  "success": true,
  "data": { "id": "example-id", "title": "Learn ReactJS" }
}
```

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid input",
    "details": [{ "field": "title", "message": "Title is required" }],
    "requestId": "example-request-id"
  }
}
```

Danh sách sử dụng `?page=1&limit=20&search=react&sort=createdAt:desc` cùng các bộ lọc riêng của từng tài nguyên. Giới hạn tối đa là 100. Trả `data.items` và `data.pagination` gồm page, limit, total. Chỉ cho phép các khóa sắp xếp đã định nghĩa; không đưa trực tiếp chuỗi query thô vào SQL. Ngày giờ theo ISO 8601 UTC. ID là chuỗi mà client không cần diễn giải cấu trúc bên trong. Ký hiệu `GET/PATCH/DELETE .../:id` trong bảng là cách viết gọn của ba endpoint riêng; tạo mới bằng POST vào collection. PATCH chỉ nhận các trường trong danh sách cho phép.

## 2. Danh mục endpoint

| Phương thức | Đường dẫn (tính từ đường dẫn cơ sở) | Phạm vi quyền / chức năng |
|---|---|---|
| GET | /health | Công khai, chỉ cung cấp trạng thái dịch vụ |
| POST | /auth/register, /auth/resend-verification | Công khai, yêu cầu OTP email; phản hồi chung 202 |
| POST | /auth/verify-email, /auth/complete-registration | Xác thực OTP và hoàn tất đăng ký bằng grant một lần |
| POST | /auth/forgot-password, /auth/verify-reset-code, /auth/reset-password | Khôi phục mật khẩu bằng OTP và grant riêng |
| POST | /auth/login | Công khai, trả access token và refresh cookie |
| POST | /auth/refresh | Yêu cầu phiên refresh hợp lệ |
| POST | /auth/logout | Thu hồi phiên, xóa cookie |
| GET/PATCH | /users/me | Đã xác thực, hồ sơ của chính người dùng |
| POST/DELETE | /users/me/avatar | Đã xác thực, quản lý ảnh đại diện của chính mình |
| GET | /users/me/avatar/:version | Đã xác thực, ảnh hiện tại của chính mình |
| POST | /users/me/change-password | Đã xác thực, thu hồi các phiên |
| GET | /admin/users | Admin, tìm kiếm/lọc người dùng |
| PATCH | /admin/users/:id | Admin, chỉ cập nhật role/status trong danh sách cho phép |
| GET | /admin/audit-logs | Admin, lọc và phân trang lịch sử thay đổi tài khoản |
| GET | /admin/analytics | Admin, chỉ xem số lượng và mức sử dụng tổng hợp |
| GET/POST | /learning-paths | Người học, xem danh sách/tạo mới |
| GET/PATCH/DELETE | /learning-paths/:id | Người sở hữu |
| POST | /learning-paths/generate | Người học, trả bản nháp, chưa ghi lộ trình hoặc chủ đề |
| POST | /learning-paths/:id/items | Người sở hữu, tạo mục theo topic |
| PATCH/DELETE | /learning-path-items/:id | Người sở hữu, sửa/cập nhật trạng thái/xóa |
| GET | /courses | Công khai, danh sách khóa học đã xuất bản |
| GET | /courses/:id | Metadata đã xuất bản được công khai; metadata bản nháp dành cho người sở hữu/Admin |
| POST | /courses | Giảng viên, tạo bản nháp |
| PATCH/DELETE | /courses/:id | Giảng viên sở hữu khóa học, chỉ thao tác ở trạng thái được phép |
| GET | /instructor/courses | Giảng viên, danh sách khóa học do mình sở hữu |
| POST | /courses/:id/chapters | Giảng viên sở hữu khóa học |
| PATCH/DELETE | /chapters/:id | Giảng viên sở hữu khóa học |
| POST | /chapters/:id/lessons | Giảng viên sở hữu khóa học |
| PATCH/DELETE | /lessons/:id | Giảng viên sở hữu khóa học |
| POST | /courses/:id/submit | Giảng viên sở hữu khóa học, chuyển sang PENDING |
| POST | /courses/:id/reopen-draft | Giảng viên sở hữu khóa học, chuyển trạng thái theo quy tắc cho phép |
| POST | /courses/:id/archive | Giảng viên sở hữu khóa học, ngừng nhận ghi danh mới |
| GET | /admin/courses | Admin, hàng đợi kiểm duyệt |
| PATCH | /admin/courses/:id/status | Admin, duyệt/từ chối kèm lý do và `expectedUpdatedAt`; phiên bản cũ trả 409 |
| POST | /courses/:id/enroll | Người học, khóa học đã xuất bản, bảo đảm ghi danh duy nhất |
| GET | /enrollments/me | Người học, các khóa học mình đã ghi danh |
| GET | /lessons/:id | Người học đã ghi danh / giảng viên sở hữu khóa học / Admin trong phạm vi kiểm duyệt |
| PATCH | /lessons/:id/progress | Người học đã ghi danh, cập nhật cờ hoàn thành |
| GET | /courses/:id/students/progress | Giảng viên sở hữu khóa học |
| GET/POST | /documents | Người học, xem danh sách / tải lên bằng multipart |
| GET/PATCH/DELETE | /documents/:id | Người sở hữu, xem metadata/sửa/xóa |
| GET | /documents/:id/download | Người sở hữu, nhận URL có thời hạn ngắn sau khi kiểm tra quyền |
| POST | /documents/:id/retry | Người sở hữu, chỉ áp dụng khi xử lý thất bại |
| GET/POST | /tags | Người học, tag của chính mình |
| PATCH/DELETE | /tags/:id | Người sở hữu |
| GET/POST | /notes | Người học, ghi chú của chính mình |
| GET/PATCH/DELETE | /notes/:id | Người sở hữu |
| GET/POST | /conversations | Người học, hội thoại của chính mình; tạo mới yêu cầu tài liệu READY |
| GET/PATCH/DELETE | /conversations/:id | Người sở hữu |
| GET/POST | /conversations/:id/messages | Người sở hữu, xem lịch sử / hỏi gia sư AI |
| GET/POST | /quizzes | Người học, xem danh sách/tạo mới, bao gồm bản nháp đã xác nhận |
| POST | /quizzes/generate | Người học, tạo bản nháp bằng AI |
| GET/PATCH/DELETE | /quizzes/:id | Người sở hữu, xem/sửa nội dung chi tiết dành cho trình biên tập, không phải dữ liệu của màn hình làm bài |
| POST | /quizzes/:id/attempts | Người sở hữu, tạo snapshot bất biến |
| GET | /quiz-attempts/:id | Người sở hữu, DTO làm bài/kết quả tùy theo trạng thái |
| POST | /quiz-attempts/:id/submit | Người sở hữu, chấm điểm đúng một lần |
| GET | /quiz-attempts | Người sở hữu, xem lịch sử làm bài |
| GET/POST | /flashcard-decks | Người học, xem danh sách/tạo mới từ bản nháp đã xác nhận |
| POST | /flashcard-decks/generate | Người học, tạo bản nháp bằng AI |
| GET/PATCH/DELETE | /flashcard-decks/:id | Người sở hữu |
| POST | /flashcard-decks/:id/cards | Người sở hữu |
| PATCH/DELETE | /flashcards/:id | Người sở hữu |
| GET | /flashcards/due | Người học, thẻ đến hạn ôn tập |
| POST | /flashcards/:id/reviews | Người sở hữu, gửi khóa định danh lượt ôn tập và mức đánh giá |
| GET | /analytics/overview | Người học, dữ liệu của chính mình |
| GET | /analytics/topics | Người học, số mẫu và độ chính xác theo topic của chính mình |
| GET | /analytics/recommendations | Người học, hành động tiếp theo được đề xuất cho chính mình |

Người học (Learner) gồm Student hoặc Instructor. Route guard ở Frontend không thay thế việc kiểm tra quyền tại API. Admin chỉ sử dụng metadata/nội dung khóa học trong phạm vi kiểm duyệt, không có quyền truy cập thư viện cá nhân từ quyền kiểm duyệt này.

## 3. Ví dụ dữ liệu gửi và nhận

Ví dụ PATH-02 dùng `POST /learning-paths/generate`

```json
{"goal":"Học ReactJS","level":"BEGINNER","targetDays":30,"minutesPerDay":120,"requestKey":"fc7e5132-7218-4364-bd46-ce0d208efdb9","confirmProviderTransfer":true}
```

Phản hồi 200 minh họa với hai chặng trong ngân sách 3.600 phút

```json
{"success":true,"data":{"goal":"Học ReactJS","level":"BEGINNER","targetDays":30,"minutesPerDay":120,"title":"ReactJS cơ bản","items":[{"title":"Tạo component","description":"Thực hành JSX và props.","topicLabel":"React","estimatedMinutes":1200},{"title":"Xây ứng dụng","description":"Quản lý danh sách bằng state.","topicLabel":"State","estimatedMinutes":2400}]}}
```

Sau khi người học chỉnh sửa và xác nhận, gửi `POST /learning-paths`

```json
{"mode":"ai","requestKey":"87585c36-0e26-44ed-a714-e43fbec43704","goal":"Học ReactJS","level":"BEGINNER","targetDays":30,"minutesPerDay":120,"title":"Ứng dụng ReactJS đầu tiên","items":[{"title":"Tạo component","description":"Thực hành JSX và props.","topicLabel":"React","estimatedMinutes":1200},{"title":"Làm danh sách việc cần làm","description":"Thêm và lọc việc bằng state.","topicLabel":"State","estimatedMinutes":2100}]}
```

Tạo thủ công vẫn dùng `POST /learning-paths` với năm trường ban đầu

```json
{"title":"ReactJS","goal":"Learn ReactJS","level":"BEGINNER","targetDays":30,"minutesPerDay":120}
```

`POST /documents`: multipart gồm `file`, `title`
và `tagIds` tùy chọn (chuỗi JSON chứa mảng UUID).
Trả HTTP 201 sau khi lưu private object và metadata UPLOADED.
Quy trình xử lý tiếp theo chuyển PROCESSING rồi READY hoặc FAILED.
READY chỉ có sau khi lưu embeddings thành công.
Mốc M2 chỉ có avatar. [Library Core](#knowledge-library-core) đã triển khai upload và metadata. [LIB-06](#document-processing-core) đã có trích xuất và retry. Chỉ [lập chỉ mục](#lập-chỉ-mục-ai) sau khi chủ sở hữu xác nhận.

`POST /documents/:id/retry`: HTTP 202 khi chấp nhận xử lý lại
document FAILED. Không tạo processing job trùng.

Bản triển khai `POST /conversations/:id/messages` bổ sung khóa chống trùng và xác nhận gửi dữ liệu. Xem [hợp đồng #27](#gia-sư-ai).

`POST /quizzes/generate`: `{ "documentId": "doc-id", "count": 5, "difficulty": "BEGINNER" }` → câu hỏi dạng bản nháp với các lựa chọn, chỉ số đáp án đúng, lời giải và topic; người dùng có thể xem bản nháp của mình trong trình biên tập. Endpoint dành cho lượt làm bài **không** gửi chỉ số đáp án đúng hoặc lời giải trước khi nộp bài; tách DTO cho trình biên tập và màn hình làm bài.

`POST /quiz-attempts/:id/submit`:

```json
{"answers":[{"questionKey":"q1","selectedIndex":1},{"questionKey":"q2","selectedIndex":0}]}
```

Server kiểm tra khóa câu hỏi theo snapshot, tính câu bỏ trống là sai và chấm điểm nguyên tử đúng một lần; gửi lại request sẽ trả kết quả đã lưu mà không thay đổi điểm. Phản hồi sau khi nộp gồm đáp án đúng, lời giải và phần tổng hợp. Không nhận điểm do client gửi lên.

Ví dụ ban đầu của `POST /flashcards/:id/reviews` chỉ có rating và requestKey. [Hợp đồng #33 hiện hành](#ôn-tập-thẻ-ghi-nhớ) yêu cầu thêm expectedUpdatedAt và dùng UUIDv4 cho requestKey.

`GET /analytics/topics?days=7`: mỗi mục gồm topicId, label, correctCount, answeredCount, accuracy (có thể null), classification; dưới 5 câu trả lời được coi là chưa đủ dữ liệu. `GET /analytics/recommendations` trả các hành động ôn thẻ đến hạn và củng cố topic yếu, liên kết tới tài nguyên hiện có; không tạo ID không tồn tại.

## 4. Điều kiện chốt hợp đồng API

Trước khi viết code, thống nhất chính xác các trường DTO, enum, phương án auth/cookie, phân trang và lỗi, giới hạn upload, phiên bản schema, idempotency và trường hợp cho phép null. Mỗi PR thay đổi API phải cập nhật tài liệu này hoặc OpenAPI được sinh ra, đồng thời cập nhật type của Frontend và kiểm thử. Trước khi merge, kiểm thử trường hợp chưa có quyền, sai người sở hữu, payload không hợp lệ và luồng thành công.

## 5. Hợp đồng triển khai M1 — Issue #4

### Quy ước HTTP

- API version: /api/v1.
- Content-Type: application/json, ngoại trừ multipart upload.
- Success: { success: true, data: ... }.
- Error: { success: false, error: { code, message, details?, requestId } }.
- X-Request-Id do server sinh, trả trong response header.
- HTTP 204 không có response body.
- Validation sử dụng Zod tại server.
- PATCH chỉ nhận allowlist fields, từ chối trường ngoài contract.
- ID: UUID; timestamp: ISO 8601 UTC.
- Pagination mặc định page=1, limit=20, tối đa 100.
- List data: { items, pagination: { page, limit, total } }.
- Sort dùng allowlist; mặc định createdAt:desc, tie-break id.
- Không trả stack trace, password hash, session hash,
  storage secret hoặc API key.

### Foundation health contract

GET /api/v1/health — public, HTTP 200:

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "service": "brainspace-api"
  }
}
```

Health chỉ xác nhận HTTP service hoạt động.
Database readiness được kiểm tra riêng tại deployment smoke.

### Authentication contract

| Endpoint | Request | Success |
|---|---|---|
| POST /auth/register, /auth/resend-verification | email | 202, accepted true (generic) |
| POST /auth/verify-email | email, code (6 chữ số) | 200, grant |
| POST /auth/complete-registration | token (grant), displayName, password | 201, verified STUDENT user |
| POST /auth/forgot-password | email | 202, accepted true (generic) |
| POST /auth/verify-reset-code | email, code (6 chữ số) | 200, reset-only grant |
| POST /auth/reset-password | token (grant), newPassword | 204, revoke sessions |
| POST /auth/login | email, password | 200, user + accessToken, refresh cookie |
| POST /auth/refresh | Refresh cookie | 200, user + accessToken, rotate cookie |
| POST /auth/logout | Phiên hiện tại | 204, revoke session + clear cookie |
| GET /users/me | Bearer token | 200, user |
| PATCH /users/me | displayName, bio, preferences | 200, user |
| POST /users/me/avatar | Bearer, Origin, raw JPEG/PNG/WebP <= 2 MiB | 200, user |
| GET /users/me/avatar/:version | Bearer, own current avatar version | 200, contentType + base64 |
| DELETE /users/me/avatar | Bearer, Origin | 200, user (avatarUrl null) |
| POST /users/me/change-password | currentPassword, newPassword | 204, revoke sessions |

User DTO: id, email, displayName, avatarUrl, bio, preferences, role, status, createdAt, updatedAt, emailVerifiedAt (nullable).

- Registration gán STUDENT và ACTIVE ở server.
- Access token JWT hết hạn sau 15 phút.
- Refresh token ngẫu nhiên, lưu hash server-side.
- Session TTL mặc định 7 ngày.
- Protected API kiểm tra JWT, session và user status.
- Refresh cookie HttpOnly; Secure khi production.
- CORS allowlist origin chính xác, không wildcard credentials.
- Login/refresh/logout có kiểm tra Origin phù hợp.
- Kiểm chứng cookie flow trên public deployment;
  ưu tiên same-site hoặc proxy cùng origin nếu cần.
- Không lưu refresh token trong localStorage.

### Core CRUD DTO và ownership

| Resource | Create/update fields chính | Authorization |
|---|---|---|
| Admin user | role, status | ADMIN |
| Learning path | title, goal, level, targetDays, minutesPerDay | Owner learner |
| Path item | title, description, topicId hoặc topicLabel khi tạo, estimatedMinutes, status | Owner learner |
| Course | title, description, level, category | Owner instructor |
| Chapter | title | Owner instructor |
| Lesson | title, markdown, videoUrl, attachmentKey được phép | Owner instructor |
| Course moderation | status, reason, expectedUpdatedAt (ISO UTC timestamp from reviewed Course); stale revision: HTTP 409 | ADMIN |
| Lesson progress | completed: boolean | Enrolled learner |
| Document | title, tagIds; file khi upload | Owner learner |
| Tag | name | Owner learner |
| Note | title, markdown, documentId nullable | Owner learner |

Các DTO response chứa id, trường nghiệp vụ được phép
và timestamps. List/detail bổ sung progress, trạng thái
và tài nguyên con tương ứng. Không trả private object key
ra client; download qua URL ngắn hạn có kiểm tra quyền.

### Bổ sung endpoint

| Method | Endpoint | Scope |
|---|---|---|
| GET | /topics | Topic của learner hiện tại |
| POST | /topics | Tạo hoặc trả topic chuẩn của learner |
| PATCH | /learning-paths/:id/items/reorder | Owner |
| PATCH | /courses/:id/chapters/reorder | Owner instructor |
| PATCH | /chapters/:id/lessons/reorder | Owner instructor |

Reorder request: { orderedIds: [...] }.
Server kiểm tra danh sách đầy đủ, không trùng,
chỉ chứa các bản ghi thuộc parent rồi cập nhật transaction.
Response 200 chứa danh sách đã sắp xếp.

### Validation và business rules

- Email hợp lệ, unique, trim/lowercase.
- Nếu dùng bcrypt: password tối thiểu 8 ký tự,
  tối đa 72 byte UTF-8, không truncate.
- displayName: 1–100 ký tự.
- Path title: 1–150 ký tự.
- targetDays: 1–365; minutesPerDay: 15–480.
- Item status: NOT_STARTED, IN_PROGRESS, COMPLETED.
- Course status theo Functional Specification BR-03/04.
- PENDING không cho sửa.
- Không hard-delete course có enrollment.
- Upload PDF text/TXT UTF-8, tối đa 10 MiB, 100 trang PDF.
- Kiểm tra MIME, signature, encoding và file rỗng.
- Markdown không thực thi HTML tùy ý.
- Quiz: 1–20 câu, 4 đáp án khác nhau, correctIndex 0–3.
- AI flashcard generation: 1–50 thẻ/deck.
- Progress = completed / total * 100; total=0 trả 0.
- Topic accuracy: correct / answered * 100;
  answered=0 trả null.
- Draft AI chỉ lưu sau khi người dùng xác nhận bằng
  endpoint POST collection tương ứng, trong transaction.

### Search và filters

- Admin users: search, role, status.
- Learning paths: search title, level, status.
- Course catalog: search title, category, level;
  public chỉ thấy PUBLISHED.
- Instructor courses: search, status.
- Documents: search title, tagId, type, status.
- Notes: search title, documentId (đề xuất lịch sử, ngoài [MVP #23](#smart-notes-core)).
- Analytics hỗ trợ days=7 hoặc days=30. Khi bỏ days, overview mặc định 7 ngày cho hoạt động, topics mặc định toàn bộ lịch sử.

### Error codes

| HTTP | Code |
|---|---|
| 400 | VALIDATION_ERROR |
| 401 | UNAUTHENTICATED / INVALID_CREDENTIALS |
| 403 | FORBIDDEN |
| 404 | NOT_FOUND |
| 409 | CONFLICT / INVALID_STATE |
| 413 | FILE_TOO_LARGE |
| 415 | UNSUPPORTED_MEDIA_TYPE |
| 429 | RATE_LIMITED / AI_QUOTA_EXCEEDED |
| 500 | INTERNAL_ERROR |
| 502 | AI_INVALID_RESPONSE / UPSTREAM_ERROR |
| 503 | SERVICE_UNAVAILABLE |
| 504 | UPSTREAM_TIMEOUT |

Tài nguyên riêng tư không thuộc người gọi trả 404.
Sai role tại endpoint trả 403.
Không tin role hoặc ownerId do client gửi.

### AI contract

- AI calls chỉ ở backend.
- Document phải READY và thuộc người gọi.
- Citation: chunkId, documentId, page nullable, quote.
- Validate citation theo các chunk thực sự retrieved.
- Không đủ bằng chứng: trả answer thông báo thiếu ngữ cảnh,
  citations rỗng.
- Quota baseline: 20 generation/chat requests/user/ngày UTC.
- Quota provider và chính sách production hoàn thiện ở #26.
- Timeout provider: 30 giây theo spike.
- Không trả câu trả lời giả khi provider lỗi.

### Trạng thái

Hợp đồng v1 được dùng làm baseline triển khai M1/M2.
DTO chi tiết bổ sung cho các chức năng M3/M4 tại Issue
tương ứng, không làm thay đổi phạm vi hoặc phá vỡ contract
đã tích hợp nếu chưa có review.

Review của cả nhóm và nghiệm thu chính thức: pending.


### Foundation readiness and session probe (#9/#10)

- GET /ready: public, 200 with data.status=ready when DB responds; 503 otherwise. No secrets.
- GET /auth/session: Bearer access token, 200 with data.id and data.role from active server-side session; 401 when invalid. No token issuance in M1.
- HS256 access JWT: issuer brainspace-api, audience brainspace-web, sub=user UUID, sid=session UUID, exp required. Role is loaded from active user/session, not trusted from claims.

### Cập nhật Profile v4.4

`avatarUrl` do server quản lý; không chấp nhận trường này trong PATCH hồ sơ. Endpoint avatar riêng yêu cầu Bearer token và kiểm tra quyền sở hữu. Chi tiết: [M2_PROFILE_STORAGE.md](../milestones/m2/M2_PROFILE_STORAGE.md).

### Quản trị tài khoản v4.5

- Admin user DTO thêm `emailVerifiedAt` (nullable). PATCH `/admin/users/:id` nhận `role`/`status` và optional `expectedUpdatedAt` ISO UTC; 409 nếu dữ liệu thay đổi. Không cấp ADMIN qua API, không ghi audit khi no-op hoặc bị từ chối.
- GET `/admin/audit-logs`: ADMIN; filter action, actorId, targetId, from (inclusive), to (exclusive), page, limit. Đọc audit không cấp quyền đọc dữ liệu học tập riêng tư. Chi tiết: [M2_ADMIN.md](../milestones/m2/M2_ADMIN.md).

### M2-A v4.6 — Đối chiếu hợp đồng hiện hành

Luồng đăng ký/khôi phục dùng OTP 6 chữ số, thời hạn 5 phút, tối đa 5 lần sai, cooldown 60 giây, tối đa 5 lần cấp mã/giờ/email/mục đích. Grant 32 byte, 10 phút, một lần, tách mục đích. Request email trùng đã xác thực vẫn nhận 202 chung; không tạo thêm tài khoản. `avatarUrl` chỉ đọc qua DTO và do server quản lý. PATCH hồ sơ không nhận avatarUrl; dùng endpoint avatar riêng. Xem [M2_AUTH.md](../milestones/m2/M2_AUTH.md) và [M2_A_ACCEPTANCE.md](../milestones/m2/M2_A_ACCEPTANCE.md). Hai thay đổi AC #13/#14 cần ghi nhận khi nghiệm thu Issue.

## M2-B v1.0 unified — contract implementation

Xem DTO, đầu vào, vòng đời, phạm vi quyền và phân trang trong [hợp đồng API khóa học M2-B](../milestones/m2/M2_COURSES.md#api-base-apiv1). M2-B bổ sung GET `/courses/:id/content`, GET `/courses/:id/enrollment` và GET `/admin/course-audit-logs`. Mốc này dùng liên kết video HTTPS và từ chối file đính kèm hoặc storage key tùy ý. Audit kiểm duyệt khóa học dùng nhật ký riêng với account audit.

### M2-B v1.0.2 — Course lifecycle, analytics and audit

| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| POST | `/courses/:id/restore` | Instructor sở hữu, nếu chính Instructor đã Archive | Khôi phục ARCHIVED về DRAFT |
| POST | `/admin/courses/:id/archive` | Admin | Archive khóa học PENDING/PUBLISHED, bắt buộc reason |
| POST | `/admin/courses/:id/restore` | Admin | Khôi phục ARCHIVED về DRAFT, bắt buộc reason |
| GET | `/admin/course-analytics` | Admin | Tổng số khóa học theo từng trạng thái |
| GET | `/admin/course-audit-logs` | Admin | Nhật ký moderation và archive/restore, có actorRole và actorDisplayName |

Account Audit và Course Lifecycle Audit tiếp tục lưu ở hai bảng riêng, nhưng được trình bày trong cùng trang Nhật ký quản trị bằng hai tab. Archive/Restore là soft state transition; không xóa Enrollment hoặc LessonProgress. Restore không tự xuất bản.

## Instructor Application

AUTH-07 dùng tiền tố `/api/v1`, Bearer, envelope chung và `private, no-store`. [Router](../../backend/src/modules/instructor-application/routes.ts) · [Zod](../../backend/src/modules/instructor-application/schemas.ts) · [DTO phía trình duyệt](../../frontend/src/features/instructor-application/data.ts). JSON UTF-8 tối đa 40 KiB. Chỉ nhận các trường nêu dưới đây. GET và DELETE không nhận body. Ký hiệu `O` là `/instructor-applications`, `A` là `/admin/instructor-applications`. ID là UUID. Người học gồm STUDENT và INSTRUCTOR, chỉ đọc hồ sơ của chính mình. Chỉ STUDENT ghi vào O. ADMIN dùng A và chỉ thấy hồ sơ từng nộp.

| Route | Dữ liệu gửi | Kết quả |
| --- | --- | --- |
| GET O | page 1–100000, limit 1–100, status mặc định ALL hoặc một trạng thái hồ sơ | 200 trang theo createdAt, id giảm dần |
| POST O | Thông tin cá nhân và requestKey | 201 chi tiết nháp hoặc bản hiện tại khi trùng khóa |
| GET O/:id | Không | 200 chi tiết |
| PATCH O/:id | expectedVersion và ít nhất một trường thông tin | 200 chi tiết nháp |
| POST O/:id/evidence | multipart gồm file, requestKey, expectedVersion dạng số thập phân, evidenceType là CERTIFICATE, DEGREE hoặc OTHER | 201 biên nhận tệp |
| GET O/:id/evidence/:file | Không | 200 biên nhận tệp |
| DELETE O/:id/evidence/:file | Query expectedVersion | 204 rỗng, chỉ nháp |
| POST O/:id/submit | expectedVersion, confirmSubmission bằng true | 200 chi tiết PENDING sau khi đủ tệp sẵn sàng |
| POST O/:id/withdraw | expectedVersion, confirmWithdrawal bằng true | 200 chi tiết WITHDRAWN từ DRAFT hoặc PENDING |
| GET A | page, limit như O, search 1–100 theo tên hoặc chuyên môn, status mặc định PENDING, cho phép ALL, APPROVED, REJECTED, WITHDRAWN | 200 trang theo submittedAt, id giảm dần |
| GET A/:id | Không | 200 chi tiết cho ADMIN |
| GET O/:id/evidence/:file/content hoặc A/:id/evidence/:file/content | Không | 200 bytes, MIME đã kiểm, attachment tên theo UUID, nosniff. Kiểm phiên và quyền cả trước và sau đọc |
| POST A/:id/decision | expectedVersion, decision APPROVE hoặc REJECT, reason bắt buộc 1–1000 | 200 chi tiết. Cùng người duyệt, phiên bản trước quyết định và cùng ý định, lý do được đọc lại mà không thực thi lần hai |

Thông tin gồm `applicantName` 1–100, `education` 1–500, `expertise` 1–300, `motivation` 1–2000, `institution` tối đa 200 và `experience` tối đa 2000. Hai trường cuối mặc định chuỗi rỗng khi tạo. Cắt khoảng trắng, tính độ dài theo UTF-16, loại ký tự điều khiển ngoài tab và xuống dòng, ký tự định dạng ẩn và surrogate lẻ. `expectedVersion` là số nguyên 1–2147483646. Bắt đầu tại 1, tăng khi thay đổi nháp, hoàn tất thêm hoặc gỡ tệp và chuyển trạng thái.

Trang trả `{items,pagination:{page,limit,total}}`, mặc định 1/20. Tóm tắt gồm `id,status,version,applicantName,expertise,createdAt,updatedAt,submittedAt,reviewedAt,withdrawnAt`. Ngày giờ ISO UTC, sự kiện chưa xảy ra là null. Chi tiết thêm các trường thông tin còn lại, `reviewReason,consentAt,evidenceExpired,evidence[]`. ADMIN nhận thêm `applicant:{role,status}` là tài khoản hiện tại và `reviewerId` ở chi tiết. Biên nhận gồm `id,state,evidenceType,mimeType,sizeBytes,createdAt` với READY hoặc PROCESSING. Tệp đã gỡ hoặc hết hạn chỉ trả `{id,state:"REMOVED"}` khi tra biên nhận, ẩn khỏi chi tiết và cấm tải.

Tạo và upload dùng `requestKey` UUIDv4 riêng cho mỗi ý định. [Mã đối soát](../../frontend/src/lib/receipt.ts) là UUIDv8 từ 16 byte đầu SHA-256 của JSON mảng `["instructor-application/v1",userId,requestKey]` hoặc `["instructor-evidence/v1",userId,applicationId,requestKey]` với UUID chữ thường. Sau mất phản hồi, GET đúng ID trước khi gửi lại. Một lần đọc 404 chưa loại trừ ghi muộn. Giữ khóa nếu còn chưa rõ, không phát lại tự động. Quyết định và chuyển trạng thái đối soát bằng GET chi tiết.

Mỗi lần tải một PDF tối đa 100 trang, PNG hoặc JPEG tối đa 12 triệu điểm ảnh. Tối đa 5 MiB mỗi tệp, 3 tệp và 10 MiB mỗi hồ sơ, 20 MiB đang giữ mỗi tài khoản. Hạn mức 3 hồ sơ mới trong 24 giờ, 180 yêu cầu và 20 upload mỗi phút theo IP, 2 upload mỗi tiến trình và một cho mỗi người cùng lúc trong tiến trình.

Lỗi gồm 400 dữ liệu sai, 401 thiếu hoặc hết phiên, 403 sai vai trò hoặc tự duyệt, 404 ngoài phạm vi, 409 xung đột trạng thái hoặc phiên bản, 413 quá lớn, 415 sai định dạng, 429 vượt hạn mức và 503 kho tạm gián đoạn. Duyệt yêu cầu người nộp STUDENT đang ACTIVE và đã xác minh. Tài khoản bị khóa chỉ có thể bị từ chối. `PATCH /admin/users/:id` từ STUDENT sang INSTRUCTOR trả 409 `INSTRUCTOR_APPLICATION_REQUIRED` cả khi kèm status. Giữ hạ quyền và khóa/mở khóa theo AUTH-05.
