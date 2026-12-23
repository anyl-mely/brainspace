# Thiết kế cơ sở dữ liệu — BrainSpace 1.0

Mã công khai tại `cce1870` dùng PostgreSQL 17 với pgvector. [Prisma](../../backend/prisma/schema.prisma) có 33 model, [11 migration SQL](../../backend/prisma/migrations) gồm cả các ràng buộc ngoài Prisma. ERD mô tả quan hệ nghiệp vụ chính. Xem SQL để xác định FK, index có điều kiện và quy tắc xóa.

[Khởi tạo DB](../../IMPLEMENTATION_GUIDE.md#3-postgresql-prisma-và-backend) tách role migration và role ứng dụng. [Kiểm tra quyền](../../backend/scripts/verify-db.ts) xác nhận role, quyền tạo đối tượng, quyền đọc lịch sử migration và chiều embedding. Đối chiếu [trạng thái module](../development/MODULE_STATUS.md) trước khi suy ra tính năng từ bảng.

| Phạm vi | Ràng buộc hiện hành |
|---|---|
| Registration và recovery | RegistrationRequest có PK email, tokenHash unique và index expiresAt. AccountEmailToken có unique userId/purpose, FK Session/AccountEmailToken đến User theo cascade |
| Audit | AdminAuditLog và CourseModerationLog giữ UUID lịch sử độc lập FK. Course lifecycle SQL kiểm các cặp trạng thái hợp lệ và lưu actor role. Service ghi event cùng transaction với thay đổi thành công |
| Curriculum và progress | Course/Chapter và Chapter/Lesson cascade. LessonProgress unique theo enrollmentId/lessonId và Restrict ở FK lesson. Enrollment unique theo userId/courseId và Restrict theo course. Xóa curriculum kiểm từng dependency trên Lesson trong DRAFT, còn archive/restore giữ nguyên enrollment và progress |
| Vector | DocumentChunk có `vector(768)` nullable. [Truy xuất trong ứng dụng](../../backend/src/modules/library/retrieval.service.ts) giới hạn theo chủ, tài liệu READY và model. [Spike](RAG_PROVIDER_SPIKE.md) chạy riêng |

## Nhật ký chuyển bài học

[Migration bổ sung](../../backend/prisma/migrations/20261214_course_content_events/migration.sql) tạo `CourseContentEventType` và `course_content_events`. Mỗi lần chuyển thành công ghi một `LESSON_MOVED` với UUID sự kiện, thời điểm UTC, actor, khóa học, bài, chương nguồn và đích, hai chỉ số tính từ 0 và UUID yêu cầu do middleware tạo. Hai chương phải khác nhau, mỗi chỉ số nằm trong 0–199. Có chỉ mục theo thời gian và theo từng khóa học, bài, actor kết hợp `created_at, id`.

Các UUID lịch sử độc lập với FK để việc xóa tài khoản hoặc nội dung sau này không xóa sự kiện hay chặn thao tác xóa hợp lệ. Service kiểm chứng các quan hệ trước khi ghi trong cùng giao dịch. Không lưu nội dung, URL, khóa tệp, token hay thông tin đăng nhập. Không có tác vụ tự xóa lịch sử. Thời hạn lưu, sao lưu và quyền vận hành production chờ quyết định. [Quyền local](../../backend/scripts/grant-local.mjs) giới hạn `brainspace_app` ở SELECT và INSERT trên bảng này.

[Cập nhật thứ tự](../../backend/src/modules/course/lesson-move.ts) giữ nguyên PK bài và FK của tiến độ. Lượt đầu gán các vị trí duy nhất lớn hơn cả giá trị hiện có và vị trí cuối lớn nhất của hai chương, sau khi kiểm tra Int32. Lượt hai đổi chương của đúng bài rồi đánh số 1…n trong từng chương. Unique `(chapter_id, sort_order)` và CHECK `sort_order >= 0` luôn có hiệu lực. Prisma cũng khai báo chỉ mục `course_moderation_actor_role_idx` đã có trong [migration lifecycle](../../backend/prisma/migrations/20261209_m2b_course_lifecycle_audit/migration.sql).

Xem [kiến trúc & dữ liệu](../architecture/SYSTEM_OVERVIEW.md#postgresql-quan-hệ-và-migration), [Course policy](../milestones/m2/M2_COURSES.md) và [module status](../development/MODULE_STATUS.md). Các mục thiết kế dưới đây lưu baseline/ý định dài hạn.

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : owns
    USERS ||--o{ TOPICS : owns
    USERS ||--o{ LEARNING_PATHS : owns
    LEARNING_PATHS ||--o{ LEARNING_PATH_ITEMS : contains
    TOPICS ||--o{ LEARNING_PATH_ITEMS : identifies
    USERS ||--o{ COURSES : creates
    COURSES ||--o{ CHAPTERS : contains
    CHAPTERS ||--o{ LESSONS : contains
    USERS ||--o{ ENROLLMENTS : joins
    COURSES ||--o{ ENROLLMENTS : receives
    ENROLLMENTS ||--o{ LESSON_PROGRESS : tracks
    LESSONS ||--o{ LESSON_PROGRESS : records
    USERS ||--o{ DOCUMENTS : owns
    DOCUMENTS ||--o{ DOCUMENT_CHUNKS : contains
    USERS ||--o{ NOTES : writes
    DOCUMENTS o|--o{ NOTES : references
    USERS ||--o{ TAGS : owns
    DOCUMENTS ||--o{ DOCUMENT_TAGS : labeled
    TAGS ||--o{ DOCUMENT_TAGS : labels
    USERS ||--o{ CONVERSATIONS : owns
    DOCUMENTS o|--o{ CONVERSATIONS : grounds
    CONVERSATIONS ||--o{ MESSAGES : contains
    USERS ||--o{ AI_USAGE_LOGS : consumes
    USERS ||--o{ QUIZZES : owns
    DOCUMENTS o|--o{ QUIZZES : source
    QUIZZES ||--o{ QUESTIONS : contains
    TOPICS ||--o{ QUESTIONS : identifies
    USERS ||--o{ QUIZ_ATTEMPTS : submits
    QUIZZES o|--o{ QUIZ_ATTEMPTS : source
    QUIZ_ATTEMPTS ||--o{ QUIZ_ANSWERS : contains
    USERS ||--o{ FLASHCARD_DECKS : owns
    DOCUMENTS o|--o{ FLASHCARD_DECKS : source
    FLASHCARD_DECKS ||--o{ FLASHCARDS : contains
    TOPICS ||--o{ FLASHCARDS : identifies
    FLASHCARDS ||--o{ FLASHCARD_REVIEWS : tracks
    USERS ||--o{ LEARNING_SESSIONS : records
    USERS ||--o{ ACCOUNT_EMAIL_TOKENS : requests
    USERS ||--o{ INSTRUCTOR_APPLICATIONS : submits
    INSTRUCTOR_APPLICATIONS ||--o{ INSTRUCTOR_APPLICATION_EVIDENCE : attaches
    ADMIN_AUDIT_LOGS o|--o| INSTRUCTOR_APPLICATIONS : records_approval
```

RegistrationRequest tồn tại trước khi tạo User. CourseModerationLog và CourseContentEvent giữ ID lịch sử độc lập. Sơ đồ không nối các ID này thành FK. [Xét hồ sơ](#instructor-application) mô tả liên kết audit khi duyệt và giới hạn minh chứng.

## Thực thể và ràng buộc

| Bảng | Thuộc tính chính (ngoài id và các mốc thời gian) | Ràng buộc / chỉ mục chính |
|---|---|---|
| users | email, password_hash, display_name, role, status, preferences | Email sau chuẩn hóa phải duy nhất |
| sessions | user_id, refresh_hash, expires_at, revoked_at | Hash token duy nhất; chỉ mục theo người dùng/thời điểm hết hạn |
| topics | owner_id, normalized_name, label | Duy nhất theo chủ sở hữu/tên; danh mục chủ đề chuẩn riêng của mỗi người dùng |
| learning_paths | owner_id, title, goal, level, target_days, minutes_per_day | Chỉ mục theo chủ sở hữu/thời điểm tạo |
| learning_path_items | path_id, topic_id, title, description, sort_order, status | Duy nhất theo lộ trình/thứ tự; kiểm tra chủ sở hữu thông qua lộ trình |
| courses | instructor_id, title, description, level, category, status, moderation_reason | Chỉ mục theo giảng viên/trạng thái; khóa học đã xuất bản/tiêu đề |
| chapters | course_id, title, sort_order | Duy nhất theo khóa học/thứ tự |
| lessons | chapter_id, title, markdown, video_url, attachment_key, sort_order | Duy nhất theo chương/thứ tự |
| enrollments | user_id, course_id, enrolled_at | Duy nhất theo người dùng/khóa học |
| lesson_progress | enrollment_id, lesson_id, completed_at | Duy nhất theo lần ghi danh/bài học; bảo đảm bài học thuộc đúng khóa học đã ghi danh |
| documents | owner_id, object_key, title, mime_type, size_bytes, status, failure_reason, extracted_text, processing_attempts, processing_started_at | object_key duy nhất; chỉ mục theo chủ sở hữu/trạng thái/thời điểm tạo |
| document_chunks | document_id, chunk_index, content, page_start/end, segment_index, start_offset, end_offset, embedding, embedding_model, embedding_format_version | Duy nhất theo tài liệu/chỉ số đoạn; số chiều vector gắn với model |
| notes | owner_id, document_id cho phép null, title, markdown | Chỉ mục theo chủ sở hữu/thời điểm cập nhật |
| tags | owner_id, name | Duy nhất theo chủ sở hữu/tên đã chuẩn hóa |
| document_tags | document_id, tag_id | Ràng buộc duy nhất trên tổ hợp hai trường; tài liệu và tag phải cùng chủ sở hữu |
| conversations | owner_id, document_id cho phép null, title | Chỉ mục theo chủ sở hữu/thời điểm cập nhật; tài liệu phải thuộc chủ sở hữu cuộc trò chuyện |
| messages | conversation_id, sender, body, citations_json, created_at | Chỉ mục theo cuộc trò chuyện/thời điểm tạo |
| ai_usage_logs | user_id, operation, status, token_count, request_key | Chỉ mục theo người dùng/ngày/thao tác; request_key duy nhất khi cần |
| quizzes | owner_id, document_id cho phép null, title, difficulty | Chỉ mục theo chủ sở hữu/thời điểm tạo |
| questions | quiz_id, topic_id, prompt, options_json, correct_index, explanation, sort_order | Duy nhất theo quiz/thứ tự; kiểm tra 4 lựa chọn và chỉ số đáp án |
| quiz_attempts | user_id, quiz_id cho phép null, snapshot_json, status, score, submitted_at | Chỉ mục theo người dùng/thời điểm nộp; snapshot bất biến |
| quiz_answers | attempt_id, snapshot_question_key, selected_index cho phép null, is_correct | Duy nhất theo lần làm bài/câu hỏi; đối chiếu khóa câu hỏi với snapshot |
| flashcard_decks | owner_id, document_id cho phép null, title | Chỉ mục theo chủ sở hữu/thời điểm tạo |
| flashcards | deck_id, topic_id, front, back, due_at | Chỉ mục theo bộ thẻ/thời điểm đến hạn |
| flashcard_reviews | flashcard_id, rating, reviewed_at, next_due_at, request_key | Duy nhất theo flashcard/request_key |
| learning_sessions | user_id, start_at, end_at, active_seconds | Chỉ mục theo người dùng/thời điểm bắt đầu; tùy chọn nếu MVP có theo dõi thời gian học |

`topics` được tổ chức riêng theo từng người dùng để đơn giản hóa việc kiểm tra quyền sở hữu; phần phân tích học tập chỉ tổng hợp các topic ID của người dùng hiện tại. Nếu bổ sung hệ thống phân loại chủ đề dùng chung sau này, phải thực hiện migration rõ ràng. Tài liệu có thể liên kết gián tiếp với chủ đề thông qua câu hỏi, thẻ và các mục trong lộ trình; truy vấn đề xuất đối chiếu các tài nguyên đã tạo qua những topic ID này. Có thể bổ sung quan hệ ánh xạ trực tiếp giữa tài liệu và chủ đề nếu cần. Ban đầu, danh mục khóa học có thể dùng enum được kiểm tra hợp lệ thay vì một bảng riêng.

## AI Learning Path

[PATH-02](API_SPECIFICATION.md#ai-learning-path) dùng nguyên schema hiện tại. Preview chỉ có thể làm thay đổi AiUsageLog theo #26. [Xác nhận](../../backend/src/modules/learning-path/learning-path.service.ts) dùng ReadCommitted, khóa User bằng FOR NO KEY UPDATE trước khi giữ khóa chia sẻ trên User và Session. Kiểm phiên, trạng thái tài khoản và vai trò trong giao dịch. Hai phiên cùng owner lần lượt kiểm tra receipt sau khóa. Nếu trống, tạo LearningPath, dùng resolver #20 cho từng chủ đề khác nhau theo owner, rồi tạo theo lô LearningPathItem với sortOrder từ 0 và NOT_STARTED. Lỗi giữa chừng rollback cả lộ trình, mục và chủ đề mới. Analytics đọc dữ liệu đã commit theo BR-09/10.

ID của bản lưu là UUIDv8 từ 16 byte đầu SHA-256 của UTF-8 JSON compact `["learning-path-create/v1",ownerId,requestKey]`, khóa UUIDv4 dạng chữ thường, đặt bit version 8 và variant RFC. [Backend](../../backend/src/shared/receipt.ts) và [Web Crypto](../../frontend/src/lib/receipt.ts) dùng cùng vector kiểm thử. Scope owner và auth vẫn bắt buộc khi đọc. Không có bảng receipt, tombstone, bản nháp bền vững hay migration. Sau khi xóa, gửi lại cùng khóa có thể tạo lại tài nguyên.

## Learning Analytics

[API #34](API_SPECIFICATION.md#learning-analytics) dùng [service chỉ đọc](../../backend/src/modules/analytics/analytics.service.ts) với Prisma SQL tham số hóa. Không thay schema, quyền DB hoặc lịch sử migration. Một transaction RepeatableRead kiểm phiên và vai trò, giữ khóa chia sẻ của User và Session, lấy một mốc asOf trên server và kiểm lại trước khi trả kết quả. Các truy vấn nghiệp vụ chỉ đưa hai dòng tổng hợp và tối đa 21 dòng hoạt động về API. Không gọi provider, không thêm dịch vụ nền.

| Nguồn | Quy tắc tổng hợp và thời gian |
|---|---|
| LearningPath, LearningPathItem | Lọc owner cả lộ trình và Topic của mục. Cộng số mục COMPLETED chia tổng mục × 100, mẫu 0 trả 0. Lộ trình trống không tính hoàn tất. Một lộ trình 1/1 và một lộ trình 1/9 cho 20%. Dùng createdAt cho hoạt động tạo, không dùng updatedAt để suy thời điểm hoàn thành. |
| Enrollment, Course, Chapter, Lesson, LessonProgress | Lấy tất cả ghi danh của learner, cả khi người đó là giảng viên. Cùng chính sách [canLearnCourse](../../backend/src/modules/course/course.service.ts). PUBLISHED hợp lệ. ARCHIVED hợp lệ nếu chưa có log theo quy tắc cũ, hoặc sự kiện gần nhất có afterStatus PUBLISHED, hoặc chuyển PUBLISHED → ARCHIVED. Hai sự kiện mới nhất trùng giờ thì từ chối khóa lưu trữ. Chỉ nối progress đúng cả enrollment và bài thuộc chương của khóa đó. Dùng [percentage](../../backend/src/modules/course/course-content.service.ts) trên tổng bài. Chưa hoàn thành bài nào trả 0, hoàn thành tất cả khi tổng dương trả 100, còn lại làm tròn số nguyên và chặn 1–99. Hoạt động dùng enrolledAt và completedAt. |
| QuizAttempt, QuizAnswer | [Truy vấn tổng hợp](../../backend/src/modules/analytics/quiz-totals.ts) lọc userId và SUBMITTED trên toàn bộ lịch sử. Kiểm snapshot v1, khóa câu, đáp án lưu, số lượng, thời gian và điểm theo [#31](#quiz-attempts). Lỗi ở bất kỳ lượt nộp nào, kể cả ngoài cửa sổ, làm yêu cầu thất bại an toàn. Không sửa dữ liệu. Dùng submittedAt và tiêu đề snapshot. Xóa Quiz gốc vẫn giữ lượt nộp. |
| Flashcard, FlashcardDeck, Topic, FlashcardReview | Cả deck và Topic thuộc caller theo [#33](../../backend/src/modules/flashcard/flashcard.service.ts). Đến hạn khi dueAt ≤ asOf. Mỗi review còn tồn tại có một hoạt động tại reviewedAt với tên bộ thẻ. Không thay đổi lịch ôn. |
| LearningSession | Có schema nhưng chưa có luồng ứng dụng đo activeSeconds. Không suy thời lượng từ mục tiêu, estimatedMinutes, thời điểm đăng nhập, thời điểm nộp hoặc mở trang. |

Theo BR-09, độ chính xác toàn lịch sử là số câu đã trả lời đúng chia số câu có selectedIndex khác null × 100. Không có lựa chọn thì trả null. Đã chọn nhưng không đúng câu nào thì trả 0. Ví dụ [lượt gốc và lượt luyện](#quiz-results) 2/4 và 2/2 có một câu trống cho độ chính xác 4/5 = 80%. Quy tắc chấm BR-07 vẫn tính câu trống vào mẫu số của từng lượt. Không nhóm theo Topic.

Feed dùng UNION ALL năm nguồn, lọc theo quyền và thời gian trước khi cắt trang. Bỏ hoàn thành bài học, mất quyền học hay xóa thẻ có thể làm hoạt động biến mất. Đây là bản xem dữ liệu còn tồn tại. Dùng index enrollment theo user/course, log vòng đời theo course/time, lộ trình theo owner/time, lượt nộp theo user/time và các khóa quan hệ hiện có. Kiểm tra toàn lịch sử Quiz có chi phí tăng theo số câu. [T20](../development/TESTING_GUIDE.md#learning-analytics) chạy EXPLAIN ANALYZE trên fixture Test, không đặt ngưỡng hiệu năng dựa vào máy cá nhân.

### Topic Analytics

[Truy vấn #35](../../backend/src/modules/analytics/topics.service.ts) dùng lại [kiểm tra snapshot v1](../../backend/src/modules/analytics/quiz-totals.ts) và transaction RepeatableRead của cùng kiến trúc. Từng request kiểm quyền, khóa chia sẻ phiên và lấy một mốc server. Một câu SQL tham số hóa trả metadata và tối đa limit hàng, kể cả khi trang rỗng. Không cần migration, bảng cache hay dịch vụ nền.

- BR-10 lấy mọi Topic thuộc owner theo [resolver #20](../../backend/src/modules/learning-path/learning-path.service.ts), gồm cả chủ đề chỉ có ở lộ trình hoặc thẻ. Ghép QuizAnswer theo cặp attemptId và snapshotQuestionKey của từng câu. Topic ID trong snapshot phải khớp UUID thuộc owner, dùng label hiện tại để hiển thị. Không ghép bằng tên hay câu hỏi nguồn. Sửa câu, xóa Quiz hoặc tài liệu không chuyển nhóm lịch sử. Một lần luyện lại đã nộp là một lượt độc lập.
- BR-09 đếm selectedIndex khác null và isCorrect đã lưu sau khi đối chiếu. Kiểm score, thời gian, khóa câu, nội dung và cardinality trên mọi lượt trong kỳ trước LIMIT. Câu bỏ trống vẫn phải có Topic hợp lệ. Dữ liệu hỏng ở trang khác cũng làm cả yêu cầu thất bại. Không backfill.
- Chỉ SUBMITTED của caller. Tương lai bị loại. Lượt thiếu submittedAt không thể xác định kỳ nên luôn trả 409. Không xác minh dữ liệu ngoài kỳ có timestamp hợp lệ. Với cùng dữ liệu hợp lệ đã phát sinh tại asOf, tổng correct/answered qua mọi trang không lọc khớp overview. Hai endpoint không chia sẻ snapshot. Giữ nguyên cách đọc toàn lịch sử của #34.
- Sử dụng khóa hiện có trên user và submittedAt, cặp lượt và khóa câu, owner và normalizedName. UUID snapshot được đối chiếu dưới dạng text để không ép kiểu đầu vào lỗi. Đếm trong PostgreSQL, kiểm tra số nguyên an toàn ở API. Chi phí tăng theo tổng số câu trong kỳ. [Test kế hoạch thực thi](../../backend/tests/analytics.integration.test.ts) đo trên 121 Topic và 121 lượt × 4 câu, không suy diễn SLA production.

### Review Recommendations

[Service #36](../../backend/src/modules/analytics/recommendations.service.ts) kiểm phiên và role trong RepeatableRead. Hai truy vấn dữ liệu dùng chung asOf. Không migration, bảng đề xuất, cache, tác vụ nền hay yêu cầu AI.

1. Đếm mọi Flashcard với cả deck và Topic của người học, dueAt ≤ asOf theo #33/#34.
2. Dùng chung [tập dữ kiện #35](../../backend/src/modules/analytics/topics.service.ts) cho SUBMITTED toàn thời gian đến asOf. Kiểm toàn bộ snapshot, điểm, câu trả lời và Topic trước giới hạn. Bỏ trống không góp mẫu. Chọn answered ≥ 5 và correct × 5 < answered × 3 theo [BR-09](../../backend/src/modules/analytics/topics.schemas.ts). Xếp tỷ lệ tăng bằng numeric với 40 chữ số thập phân, số mẫu giảm, normalized_name COLLATE "C" rồi UUID tăng. Lấy tối đa 5 sau khi tính tổng.
3. Chỉ nối tài nguyên sau khi tổng hợp theo Topic ID. Chọn lượt mới nhất có câu đã chọn sai trong nhóm, cùng submittedAt lấy ID lớn hơn. Nếu quizId khác null phải có bài thuộc người học. Quiz bị xóa để lại snapshot dùng được. Quiz thay thế phải hợp lệ toàn bài và có nhiều câu khớp nhất. Bộ thẻ ưu tiên nhiều thẻ đến hạn khớp nhất, sau đó nhiều thẻ khớp nhất. Cả hai phá hòa bằng updatedAt giảm rồi ID tăng.
4. Lọc chủ sở hữu xuyên suốt Question → Quiz hoặc Flashcard → Deck đến documentId. Hợp nhất hai nguồn, loại tài liệu thiếu, khác chủ hoặc DELETING, ưu tiên READY rồi updatedAt giảm, ID tăng. Chỉ dùng quan hệ hiện tại, không suy từ tên hoặc nhãn. Trang đích kiểm quyền lại và xử lý tệp mất. Không dò storage khi đọc đề xuất.

Số dòng trả ra bị giới hạn nhưng chi phí xác minh tăng theo lịch sử. [Kiểm thử PostgreSQL](../../backend/tests/recommendations.integration.ts) đo EXPLAIN ANALYZE riêng trên dữ liệu Test.

## Quiz Attempts

[Service #31](../../backend/src/modules/quiz/attempt.service.ts) dùng lại QuizAttempt, QuizAnswer và [các ràng buộc](../../backend/prisma/migrations/20261207_init/migration.sql). Không cần migration, backfill, Redis hay worker.

- [Giao dịch chung](../../backend/src/modules/quiz/quiz-db.ts) xác minh lại quyền, giữ khóa chia sẻ trên User và Session, rồi khóa Quiz theo chủ sở hữu bằng `FOR UPDATE` trước khi đọc. Kiểm tra lại mã lượt sau khi lấy khóa để xử lý hai tiến trình tạo đồng thời. Sửa, đổi thứ tự và xóa Quiz cũng phải lấy khóa này.
- `snapshotJson` v1 có `version: 1`, title, difficulty và 1–20 questions theo sortOrder liên tục từ 0. Mỗi câu lưu UUID Question tại thời điểm chụp làm questionKey, prompt, bốn options, correctIndex, explanation, topic gồm id và label cùng chủ. Chỉ ghi một lần. Đọc và chấm dùng [schema snapshot](../../backend/src/modules/quiz/attempt.schemas.ts), không nối với câu hỏi hoặc chủ đề hiện tại. ID chủ đề là dữ liệu lịch sử cho khả năng đối chiếu sau này. Xóa tài liệu không ảnh hưởng. Xóa Quiz đặt quizId null, giữ cả lượt đang làm và lượt đã nộp.
- IN_PROGRESS chưa có QuizAnswer, score và submittedAt là null. GET khóa chia sẻ dòng lượt trong khi đọc cả quan hệ. Submit dùng `FOR UPDATE` theo id và userId. Lần ghi thành công đầu tiên tạo đúng một QuizAnswer cho mỗi câu, với unique theo attemptId và snapshotQuestionKey. Câu bỏ trống có selectedIndex null và isCorrect false. Cùng transaction chuyển thành SUBMITTED, ghi thời gian server và Float `correctCount / totalQuestions * 100` trong [0, 100], không làm tròn trước khi lưu. Lỗi bất kỳ rollback cả hai bước.
- Lần gửi sau vẫn kiểm tra membership rồi trả đúng dữ liệu đã lưu. Không thay đổi thời gian, điểm hoặc lựa chọn. Bản ghi khác phiên bản, thiếu câu, sai ánh xạ hoặc sai điểm bị từ chối 409. Fixture lịch sử của #29 chỉ chứng minh FK, không được diễn giải thành một lượt hợp lệ.

## Quiz Results

[QUIZ-04](API_SPECIFICATION.md#quiz-results) dùng lại [QuizAttempt và QuizAnswer](../../backend/prisma/schema.prisma) và [giao dịch của #31](../../backend/src/modules/quiz/attempt.service.ts). Không đổi schema hoặc cần backfill.

- Lịch sử lọc `userId` và `status=SUBMITTED` trong DB, tận dụng index trên người dùng và thời gian nộp. Dùng `RepeatableRead` cho truy vấn trang và tổng số lượt, sắp thêm theo id khi trùng giờ. Chỉ đọc snapshot và câu trả lời của trang hiện tại để kiểm tra tính nhất quán. Giới hạn đọc 21 đáp án mỗi lượt để phát hiện vượt trần 20. Không sửa dữ liệu trong lúc đọc.
- Khi luyện lại, khóa User và Session theo quy ước chung. Đọc `quizId` dự kiến của lượt thuộc người gọi. Nếu còn liên kết, khóa Quiz trước khi khóa lượt nguồn `FOR UPDATE` để cùng thứ tự với DELETE và FK `ON DELETE SET NULL`. Đọc lại lượt sau khi chờ. Liên kết đã về null vẫn hợp lệ. Liên kết còn nguyên phải cùng chủ và đã khóa. Kiểm tra trạng thái và tính nhất quán của biên nhận rồi mới tìm lượt cùng khóa hoặc ghi một lượt mới. Hai kết nối cùng luyện trên một nguồn được tuần tự hóa ngay cả khi Quiz đã mất.
- Lượt mới chứa snapshot v1 gồm đúng các câu sai và bỏ trống theo thứ tự cũ. Giữ nguyên title, difficulty, questionKey, prompt, bốn lựa chọn, đáp án, lời giải, Topic id và nhãn. Không tra nội dung Quiz, Document hoặc Topic hiện tại. Không sao chép lựa chọn, điểm hay thời điểm nộp. Chấm trên tổng số câu của lượt mới. Mọi lần nộp giữ nguyên khóa, tính nguyên tử và quy tắc lần ghi đầu của #31.
- Mỗi lượt đã nộp là một bản ghi thực hành riêng. ID nguồn chỉ tham gia tạo mã lượt, không có cột quan hệ cha con hoặc loại lượt. Giữ nguyên `selectedIndex=null` và `isCorrect=false` cho câu bỏ trống. Không tổng hợp độ chính xác theo chủ đề hoặc suy đoán quan hệ từ tiêu đề.

## Quiz Core

[#29](API_SPECIFICATION.md#quiz-core) dùng [schema hiện có](../../backend/prisma/schema.prisma) và [ràng buộc ban đầu](../../backend/prisma/migrations/20261207_init/migration.sql), không thêm migration. Quiz giữ nguồn tùy chọn và độ khó. Question giữ `optionsJson`, chỉ số đáp án, lời giải, chủ đề và thứ tự. CHECK của DB kiểm mảng dài bốn, khoảng chỉ số và thứ tự không âm. [Schema đầu vào](../../backend/src/modules/quiz/quiz.schemas.ts) bổ sung số câu, loại phần tử, giới hạn, tính duy nhất và quy tắc chủ đề.

[CRUD](../../backend/src/modules/quiz/quiz.service.ts) khóa user và session trước tài liệu hoặc Quiz, kiểm lại quyền trước commit. POST tạo bài và toàn bộ câu trong một giao dịch. [resolveTopic](../../backend/src/modules/learning-path/learning-path.service.ts) dùng khóa duy nhất theo chủ sở hữu và tên chuẩn hóa, dùng chung với Path và Flashcards. Bản nháp chỉ phát sinh nhật ký sử dụng AI. Không tạo Topic, ghi đoạn gốc hay proof khi sinh nháp.

PATCH khóa hàng Quiz của chủ sở hữu bằng `FOR UPDATE` rồi so phiên bản. ID cũ phải thuộc bài. Xóa câu bị bỏ, dịch thứ tự các câu giữ lại lên 20 để giải phóng dải 0–19, sau đó ghi theo vị trí mới và giữ ID. Phiên bản mới bằng thời điểm lớn hơn giữa giờ hiện tại và phiên bản cũ cộng 1 ms. Lỗi ở bất kỳ câu nào rollback cả bộ. #31 cần dùng cùng khóa trước khi tạo snapshot.

Khi xóa tài liệu, DELETING chặn ngay việc dùng nguồn. FK SET NULL giữ bài và câu hỏi. DELETE Quiz cascade Question, giữ Topic, đặt `QuizAttempt.quizId` về null và bảo toàn `snapshotJson` cùng QuizAnswer. #29 không tạo hay cập nhật lượt làm bài qua API. [Kiểm thử PostgreSQL](../../backend/tests/quiz.integration.test.ts) dùng fixture lịch sử riêng.

## Chính sách toàn vẹn dữ liệu và xóa dữ liệu

- Mặc định xử lý tài khoản bằng cách khóa; việc xóa hoặc xuất dữ liệu cần chính sách quyền riêng tư đã được thống nhất. Thu hồi các phiên khi tài khoản bị khóa. Không lưu mật khẩu dạng rõ.
- Bản ghi con của lộ trình/khóa học nháp chỉ được xóa lan truyền (cascade) khi an toàn; khóa học đã có người ghi danh được lưu trữ (archive), giữ lại tiến độ. Việc sửa khóa học đã xuất bản và sắp xếp lại thứ tự phải dùng transaction. Không xóa chủ đề đã được dùng trong lịch sử; chặn xóa hoặc archive.
- Xóa tài liệu: trước hết đánh dấu không còn khả dụng và chặn truy xuất (retrieval), sau đó xóa các đoạn nội dung (chunk) và đối tượng lưu trữ riêng tư, có retry khi thất bại; đặt liên kết nguồn về null trong note, quiz, deck và conversation, vô hiệu hóa trích dẫn cũ hoặc hiển thị nguồn không còn khả dụng. Lịch sử trò chuyện được quản lý riêng và người dùng có thể xóa; cần thông báo cho người dùng về chính sách lưu giữ. Không truy vấn kết hợp (join) chéo dữ liệu giữa các chủ sở hữu.
- Xóa quiz: giữ lại các lần làm bài đã nộp, snapshot và điểm số bằng cách cho phép quiz_id nhận null. Lần làm bài đang diễn ra có thể hoàn tất theo snapshot hoặc bị hủy; phương án của bản kế hoạch này là cho phép hoàn tất. Xóa thẻ sẽ xóa lịch sử ôn của thẻ đó; phần phân tích trong MVP chỉ tính các thẻ hiện còn. Nếu cần giữ lịch sử, chuyển sang xóa mềm (soft-delete).
- Ràng buộc duy nhất và transaction ngăn tạo trùng lần ghi danh, bản ghi tiến độ, kết quả nộp bài và lượt ôn. Khi sắp xếp lại, dùng các vị trí tạm an toàn trong transaction hoặc cách tương đương để tránh xung đột ràng buộc duy nhất.

## Tìm kiếm vector và quản lý migration

Ứng dụng dùng vector 768 chiều và tìm kiếm cosine trong [retrieval](../../backend/src/modules/library/retrieval.service.ts). Cần benchmark trước khi thêm chỉ mục gần đúng. Dùng SQL có tham số, kết hợp với bảng tài liệu để kiểm tra chủ sở hữu hiện tại và trạng thái READY trước khi truy xuất. Không truy xuất dữ liệu của nhiều người dùng rồi mới lọc ở Frontend. Bảo đảm không trộn embedding khác model hoặc số chiều.

[Seed local](../../backend/prisma/seed.ts) tạo tài khoản mẫu cho ba vai trò. Fixture hành trình được tạo riêng trong [bộ test](../../frontend/tests/journey-fixture.mjs). Quy trình đề nghị cho migration mới gồm review SQL, chạy trên DB tách biệt, kiểm tra dữ liệu, quyền và phục hồi trước khi xin duyệt triển khai. Giữ credential ngoài Git.

## 4. Quyết định triển khai M1 — Issue #3

### Kiểu dữ liệu và enum

- PK: UUID do server/database sinh.
- FK: UUID, có index phục vụ truy vấn.
- Timestamp: timestamptz, UTC.
- Nội dung Markdown và nội dung chunk: text.
- Preferences, quiz snapshot, options và citations: JSONB.
- UserRole: STUDENT, INSTRUCTOR, ADMIN.
- UserStatus: ACTIVE, LOCKED.
- LearningLevel: BEGINNER, INTERMEDIATE, ADVANCED.
- LearningItemStatus: NOT_STARTED, IN_PROGRESS, COMPLETED.
- CourseStatus: DRAFT, PENDING, PUBLISHED, REJECTED, ARCHIVED.
- DocumentStatus: UPLOADED, PROCESSING, READY, FAILED, DELETING.
- DELETING là trạng thái nội bộ để chặn truy cập trong lúc cleanup.
- QuizAttemptStatus: IN_PROGRESS, SUBMITTED.
- FlashcardRating: AGAIN, HARD, GOOD, EASY.

### Constraints và ownership

- Email trim/lowercase trước khi ghi, unique.
- Password chỉ lưu password_hash.
- User có display_name, avatar_url nullable, bio nullable,
  preferences JSONB, role và status.
- Topic và tag chuẩn hóa tên bằng Unicode NFKC,
  trim, gộp khoảng trắng và lowercase.
- Topic unique(owner_id, normalized_name).
- Tag unique(owner_id, normalized_name).
- Path item có estimated_minutes và status.
- Path progress tính từ items, không lưu giá trị dư thừa.
- Path status: COMPLETED nếu tất cả item đã hoàn thành
  và có ít nhất một item; IN_PROGRESS nếu đã bắt đầu
  nhưng chưa hoàn thành; còn lại NOT_STARTED.
- Các vị trí sort_order là số nguyên không âm.
- Mỗi enrollment unique(user_id, course_id).
- Mỗi lesson_progress unique(enrollment_id, lesson_id).
- Session refresh_hash unique; phiên hết hạn hoặc
  bị thu hồi không được xác thực.
- Topic, tag, document và các tài nguyên liên kết phải
  cùng owner; kiểm tra trong transaction khi ghi.
- Lesson progress phải thuộc course của enrollment.
- Không nhận owner_id hoặc role tùy ý từ client.
- Các index list ưu tiên owner_id, status, created_at.
- Thứ tự phân trang ổn định bằng created_at và id.

### Vector storage

Spike #8 chọn baseline. [Schema hiện hành](../../backend/prisma/schema.prisma) và [kiểm thử #25](../development/TESTING_GUIDE.md#embedding-và-retrieval) xác minh phần lưu trữ và truy vấn trên PostgreSQL.

- Provider: Gemini Developer API.
- Generation: gemini-3.5-flash-lite.
- Embedding: gemini-embedding-2.
- Dimension: 768.
- PostgreSQL column: vector(768).
- Prisma field là Unsupported("vector(768)").
- Embedding format version: gemini2-qa-v1.
- Similarity: cosine distance, toán tử <=>.
- Unique(document_id, chunk_index).
- Page metadata nullable cho TXT.
- Offset UTF-16 trong source segment, end-exclusive.
- Embedding có thể nullable trước khi xử lý hoàn tất.
- Chỉ chuyển document sang READY khi toàn bộ chunk
  và embedding hợp lệ đã được lưu thành công.
- Retrieval phải lọc owner, document, READY, model
  và format version trước khi lấy kết quả.
- Exact search trước; chưa cần HNSW hoặc IVFFlat.
- Dùng SQL có tham số cho thao tác vector.

Tham chiếu: [RAG Provider Spike](RAG_PROVIDER_SPIKE.md).

### Document Processing Core

[Migration #24](../../backend/prisma/migrations/20261215_document_processing/migration.sql) giữ dữ liệu cũ, FK và enum. `processing_attempts` là số lượt đã nhận, mặc định 0, có CHECK không âm. [Service](../../backend/src/modules/library/library.service.ts) và [worker](../../backend/src/modules/library/document-worker.ts) giới hạn 3 lượt. `processing_started_at` là giờ DB nhận việc trích xuất hoặc gia hạn lập chỉ mục, kiểu timestamptz(3) nullable. Không dùng `updated_at` vì sửa metadata cũng đổi giá trị này. Index `documents_processing_idx` bắt đầu bằng status và thời điểm nhận việc, dùng cho hàng đợi liên owner và tìm lease hết hạn.

- Worker chọn một dòng UPLOADED theo `created_at, id`, khóa `FOR UPDATE SKIP LOCKED`, tăng số lượt và chuyển PROCESSING trong cùng câu lệnh. Không giữ khóa trong lúc đọc storage hoặc chạy parser.
- Khi ghi kết quả hoặc lỗi, khóa lại theo ID, owner, key, trạng thái PROCESSING, văn bản NULL, số lượt và thời điểm nhận việc. Kiểm tra lease 60 giây bằng giờ DB sau khi khóa. Bỏ qua kết quả cũ, tài liệu đã xóa hoặc DELETING. Thành công thay toàn bộ chunk và lưu `extracted_text` trong một transaction, đặt lease NULL, giữ PROCESSING. Lỗi ghi FAILED với mã chuẩn. Sau restart và mỗi vòng worker, tối đa 20 dòng PROCESSING thiếu văn bản với lease hết hạn hoặc bị thiếu chuyển FAILED, mã `PROCESSING_TIMEOUT`. Không tự xử lý lại. Xem [retry](API_SPECIFICATION.md#document-processing-core).
- [Chuẩn hóa](../../backend/src/modules/library/document-text.ts) giữ TXT UTF-8 giải mã nghiêm ngặt, bỏ BOM, trim và chuyển CRLF/CR thành LF. PDF dùng chuỗi văn bản và ngắt dòng của PDF.js, trim từng trang, bỏ trang trống. Nối các đoạn nguồn bằng hai LF, tính cả dấu phân cách trong giới hạn 100.000 đơn vị UTF-16. Mỗi trang có chữ là một đoạn nguồn. TXT là một đoạn có trang NULL.
- [word-aware-char-v1](../../backend/src/modules/library/chunk-document.ts) theo [baseline spike](RAG_PROVIDER_SPIKE.md#22-document-processing-configuration) chia trong từng đoạn nguồn, tối đa 420 code point. Ưu tiên khoảng trắng trong 25% cuối, chồng lấn tối đa 80 code point, cắt cứng chuỗi dài liền nhau. Trên 100 chunk thì từ chối toàn bộ. `segmentIndex` đếm đoạn không rỗng từ 0. `chunkIndex` liên tục từ 0 trên toàn tài liệu. `pageStart=pageEnd` là trang PDF thực từ 1 hoặc cả hai NULL với TXT. `[startOffset,endOffset)` tính theo UTF-16 trong đoạn nguồn đã chuẩn hóa, không tính từ đầu chuỗi ghép. Dùng cặp trang và segment với offset khi trích dẫn. Hai LF cũng có thể xuất hiện trong một trang.
- ID là UUIDv8 từ 16 byte đầu SHA-256 của JSON UTF-8 `[version,documentId,segmentIndex,page,startOffset,endOffset,420,80,content]`, đặt bit version 8 và variant RFC, còn 122 bit digest. Giữ PK UUID và unique `(document_id,chunk_index)`. Đổi thuật toán hoặc quy ước chuẩn hóa làm thay đổi định danh cần đánh phiên bản mới.

#### Bàn giao cho #25

Trên Development, giữ [mốc bảo vệ tài liệu cũ](../../backend/README.md#knowledge-library-core) cho cả bước lập chỉ mục. Không tự quét hoặc gửi tài liệu trước mốc cho provider. Chỉ đưa tài liệu cũ vào xử lý sau khi có xác nhận phạm vi và quyền của chủ sở hữu. Tài liệu còn UPLOADED phải qua trích xuất trước. Không gỡ mốc để xử lý một tệp riêng lẻ.

1. Lấy đúng owner, PROCESSING, văn bản khác NULL, lease trích xuất NULL và 1–100 chunk theo `chunkIndex ASC`. Giữ ID, thứ tự, nội dung và số lượt khi nhận. Retry sau lỗi embedding dùng lại các đoạn đã lưu. #24 không có worker embedding.
2. [Shared AI Service](../architecture/AI_SERVICE.md) yêu cầu identity hợp lệ từ phiên và quyền gửi dữ liệu. #25 cung cấp ngữ cảnh xác thực này và hàm kiểm tra nguồn khi gọi `embed`. Không suy ra phiên từ ownerId. Dùng UUIDv4 riêng cho từng batch logic 1–4 chuỗi. Kiểm tra lại từng chuỗi sau khi định dạng, tối đa 4.096 byte UTF-8. Chunk thô tối đa 1.680 byte. Không suy số token từ số ký tự. Ghi token do provider đo nếu có.
3. Trước khi chốt, khóa lại Document và đối chiếu owner, PROCESSING, lượt xử lý và toàn bộ tập ID theo thứ tự. Kiểm đủ vector 768 chiều, hữu hạn, norm khác 0, cùng model và format. Lưu trọn bộ và chuyển READY trong cùng giao dịch. Lỗi hoặc thiếu vector không được READY. Khi thất bại xác định, giữ text và chunk, ghi FAILED với `EMBEDDING_FAILED` nếu lượt còn hợp lệ. Bỏ kết quả cũ hoặc mất nguồn. [Adapter giả trong test](../../backend/tests/document-processing.integration.test.ts) chỉ mô phỏng bước này.

### Bộ thẻ và chủ đề

[FLASH-01](../../backend/src/modules/flashcard/flashcard.service.ts) tái sử dụng schema hiện tại. Khóa user/session, kiểm tra quyền và khi cần khóa tài liệu hoặc bộ thẻ trước khi ghi. Khi sửa thẻ, đọc deckId theo owner rồi khóa bộ và kiểm lại quan hệ. PATCH so sánh updatedAt dưới khóa. Sửa nội dung giữ ID thẻ, deckId, dueAt và review. Chỉ thay topicId khi người dùng chọn chủ đề khác. Thẻ mới nhận dueAt mặc định từ DB.

[Resolver #20](../../backend/src/modules/learning-path/learning-path.service.ts) kiểm tra topicId thuộc cùng owner hoặc chuẩn hóa nhãn NFKC, trim, gộp khoảng trắng và hạ chữ để tìm khóa unique theo owner. Insert bỏ qua xung đột rồi đọc lại trong ReadCommitted. Tạo chủ đề, bộ và các thẻ trong một transaction. Lỗi ở bất kỳ thẻ nào rollback cả chủ đề mới. Xóa bộ hoặc thẻ cascade review theo FK, không xóa Topic. #33 dùng ID thẻ và dueAt đã có. #34 đếm thẻ đến hạn, #35 liệt kê cả chủ đề chỉ có thẻ với 0 mẫu Quiz.

Khi tạo, ID là UUIDv8 từ 16 byte đầu SHA-256 của JSON `["flashcard-create/v1", ownerId, deckIdHoặcNull, requestKey]`, đặt version và variant RFC. Khóa chính bảo vệ tạo đồng thời. Không có bảng biên nhận riêng nên khi tài nguyên đã bị xóa không còn bằng chứng chống phát lại khóa cũ. Không dùng lại khóa đã hoàn tất.

Bộ thủ công có thể gắn tài liệu chưa bị xóa, cùng owner. Bản nháp AI nhận HMAC-SHA256 riêng cho miền `flashcard-source/v1` gắn owner, ID tài liệu, phiên bản và dãy ID chunk đã đối chiếu nội dung. Lúc lưu, kiểm chữ ký với snapshot hiện tại và validate lại mọi trường có thể sửa. Chữ ký xác nhận nguồn, không chứng nhận nội dung từng thẻ sau chỉnh sửa. Không lưu trích dẫn cấp thẻ. DELETING ẩn liên kết, FK SET NULL khi dọn tài liệu và giữ thẻ theo BR-06.

### Lịch ôn cố định

[#33](../../backend/src/modules/flashcard/flashcard.service.ts) dùng lại [schema](../../backend/prisma/schema.prisma) và [FK, unique, index hiện có](../../backend/prisma/migrations/20261207_init/migration.sql). Không có bảng phiên ôn. Hai truy vấn đọc danh sách và đếm dùng RepeatableRead với một mốc asOf và cùng điều kiện owner của Deck và Topic. Đối chiếu trạng thái cũng dùng một snapshot. Truy vấn danh sách phân trang theo dueAt và id, có chỉ mục hiện hữu trên (deck_id, due_at).

Ghi dùng ReadCommitted, giữ khóa chia sẻ trên user/session trước khi khóa bộ bằng FOR UPDATE và đọc lại thẻ. Mọi lần sửa, xóa và đánh giá thẻ đi qua cùng khóa bộ. Sau khi chờ, giao dịch thấy lần ghi vừa commit và tìm biên nhận theo cặp duy nhất (flashcard_id, request_key) trước khi xét phiên bản. [Hàm tính lịch](../../backend/src/modules/flashcard/schedule.ts) cộng thời lượng tuyệt đối vào reviewedAt lấy dưới khóa. INSERT lịch sử và UPDATE lịch thẻ cùng thành công hoặc cùng rollback.

FlashcardReview bất biến. Lúc INSERT, gán updatedAt của review và thẻ cùng giá trị lớn hơn hoặc bằng reviewedAt và lớn hơn phiên bản cũ ít nhất 1 ms. Vì thế hai lượt AGAIN có thể trùng reviewedAt và nextDueAt nhưng chỉ biên nhận cuối có phiên bản hiện hành. Kiểm tra cả ID thẻ, ID review, rating, updatedAt và nextDueAt trước khi cho phép ôn sớm. PATCH sau đó làm mất quyền ôn sớm, giữ lịch đã ghi. Xem [hợp đồng phát lại](API_SPECIFICATION.md#ôn-tập-thẻ-ghi-nhớ).

### Hội thoại và tin nhắn

[#27](../../backend/src/modules/tutor/tutor.service.ts) dùng lại Conversation, Message và AiUsageLog, không migration. Chỉ tạo liên kết với đúng một nguồn READY cùng owner, không cho chuyển tài liệu. Kiểm phiên và khóa user/session trước document, kiểm đoạn #24 dưới khóa, rồi khóa hội thoại và đối chiếu lại FK. Trong giao dịch dispatch, #26 đã khóa user trước guard. Không giữ khóa khi gọi HTTP.

Khi đã có kết quả, dưới khóa hội thoại, lấy thời điểm lớn hơn tin mới nhất ít nhất 1 ms và không sớm hơn đồng hồ ứng dụng. Ghi USER tại mốc đó, ASSISTANT sau 1 ms và cập nhật hội thoại trong cùng giao dịch. Không suy thứ tự cặp từ UUID. [API](API_SPECIFICATION.md#gia-sư-ai) đọc từ mới nhất, đảo trang trước khi trả. Cursor phải thuộc cùng hội thoại.

ASSISTANT lưu mảng trích dẫn trong `citations_json`, mảng rỗng cho thiếu căn cứ. [Cleanup](../../backend/src/modules/library/document-cleanup.ts) thay nguồn bằng `[{"available":false}]` khi DELETING. Kiểm lại nguồn khi đọc và mở, kể cả khi storage lỗi. SET NULL giữ lịch sử, xóa hội thoại cascade Message và giữ tài liệu. Usage có vòng đời riêng.

ID tin USER được tạo tất định từ ID hội thoại và requestKey như [contract](API_SPECIFICATION.md#gia-sư-ai). Nếu câu hỏi khớp đúng gợi ý giải thích của đoạn đã kiểm tra, USER lưu lời yêu cầu và con trỏ `{excerpt:chunkId}` trong `citations_json`. Đoạn gốc được ghép lại khi đọc nếu còn quyền. Cleanup xóa cả con trỏ này. Câu hỏi tự nhập hoặc đã sửa và lời giải là nội dung lịch sử riêng của người học.

### Lập chỉ mục và truy xuất

[#25](https://github.com/anyl-mely/brainspace/issues/25) dùng lại `documents_processing_idx`, `processing_attempts`, `processing_started_at`, `vector(768)` và hai cột metadata. Không có migration, backfill hay hàng đợi chứa Bearer. Hai bước dùng chung một lượt. Mốc `DEV_DOCUMENT_PROCESSING_FROM` áp dụng cho nhận việc và phục hồi.

| PROCESSING | Lease NULL | Lease khác NULL |
|---|---|---|
| `extracted_text IS NULL` | Trích xuất thiếu lease, #24 phục hồi | Đang trích xuất, hạn 60 giây |
| `extracted_text IS NOT NULL` | Đã trích xuất, chờ chủ sở hữu xác nhận | Đang lập chỉ mục, hạn 180 giây từ lần gia hạn gần nhất |

[Indexer](../../backend/src/modules/library/document-indexer.ts) khóa Document theo owner, nhận đúng bản đang chờ bằng UPDATE có điều kiện và đọc 1–100 đoạn liên tiếp từ 0. Giữ tiêu đề tại lúc nhận việc và tập đoạn đã sắp xếp trong bộ nhớ. Sửa tiêu đề sau khi nhận việc không đổi nội dung gửi hoặc tự lập chỉ mục lại. Mỗi process có hai chỗ, kể cả lúc nhận việc. Mỗi tài liệu chạy tuần tự tối đa 25 batch.

Phiên bản được xác nhận là `updated_at` chính xác đến mili giây. Khóa dòng theo owner rồi đối chiếu trong UPDATE nhận việc. Sửa thông tin, retry, nhận và trả claim đều cập nhật phiên bản. Gia hạn chỉ thay `processing_started_at`. Nếu #26 báo `CONCURRENCY_LIMIT` ngay lần đặt chỗ đầu, trước khi vào guard dispatch, worker khóa và kiểm lại đúng lease còn hạn, owner, object key, trạng thái và attempt. Worker đặt lease về NULL và lưu dấu `INDEX_BUSY` trong `failure_reason` của PROCESSING. DTO chỉ công bố `indexingBusy=true`. Claim kế tiếp xóa dấu này. Giữ nguyên lượt, văn bản và các đoạn.

[Kiểm chứng nguồn](../../backend/src/modules/library/index-source.ts) chạy khi claim, trong guard từng batch, trước commit và ở ba lần kiểm tra retrieval. Giới hạn kích thước trước khi xử lý nội dung. Duyệt 1–100 đoạn theo thứ tự, kiểm MIME, chỉ số, trang, độ dài và nội dung từng lát UTF-16. TXT có một segment và trang NULL. PDF nhóm các segment liên tiếp, mỗi nhóm một trang, số trang tăng và có thể nhảy qua trang trắng. Lấy offset cuối lớn nhất của từng nhóm làm độ dài trang đã trim. Con trỏ chỉ bỏ hai LF đúng chỗ nối trang và phải dùng hết văn bản. Gọi lại `chunkDocument` để so tổng số và từng trường, gồm ID UUIDv8, ranh giới và phần chồng lấn.

Phép kiểm chứng này xác nhận tính nhất quán nội bộ. Nếu cả metadata lẫn ID bị thay đồng bộ, chuỗi văn bản ghép không thể tự chứng minh số trang trong PDF gốc. Không đọc lại private object, không thêm cột hay migration.

Trước mỗi batch, khóa dòng rồi kiểm ID, owner, object key, PROCESSING, văn bản khác NULL, lượt, lease cũ và hạn bằng `clock_timestamp()`. Chỉ khi tất cả khớp mới cấp mốc mới. 180 giây bao gồm cửa sổ chuẩn bị 120 giây, timeout 30 giây và thời gian giao dịch ngắn. [Kiểm tra phiên](../../backend/src/modules/library/library-db.ts) và nguồn tại dispatch, không giữ khóa trong khi chờ mạng. Lúc chốt, khóa phiên, Document và toàn bộ đoạn, đối chiếu lại cả ID, thứ tự, nội dung, segment, trang và offset. Ghi bằng `UPDATE … FROM (VALUES …)` có tham số, kiểm số hàng và kiểm lại quyền, lease trước khi chuyển READY trong cùng transaction.

Các lỗi còn lại khi claim vẫn hợp lệ, kể cả hết chỗ sau batch đầu, timeout và kết quả không chắc chắn, chuyển FAILED với `EMBEDDING_FAILED`, giữ nguyên text và chunk. [Worker](../../backend/src/modules/library/document-worker.ts) phục hồi tối đa 20 lease lập chỉ mục hết hạn mỗi vòng bằng `FOR UPDATE SKIP LOCKED`, kể cả khi AI tắt. Tiến trình khác có thể vẫn đang chạy nên restart không thu hồi lease còn hạn. Kết quả muộn không ghi đè lượt mới, DELETING hoặc READY. Không tự gửi lại. Chủ sở hữu cần [retry rồi xác nhận](API_SPECIFICATION.md#lập-chỉ-mục-ai).

[Retrieval](../../backend/src/modules/library/retrieval.service.ts) khóa lại tài liệu và kiểm toàn bộ index trước gọi AI, tại dispatch và sau khi nhận vector query. Nguồn sai hoặc thay đổi so với bản đã kiểm, thiếu vector, sai model/format hoặc tập rỗng đều chặn truy xuất. SQL tham số lọc owner, ID tài liệu, READY, vector và metadata trước `LIMIT`, xếp theo `1 - (embedding <=> query)` giảm dần, rồi `chunk_index, id` tăng dần. Exact search trên tối đa 100 đoạn không cần index ANN. Giữ khóa nguồn đến hết truy vấn và kiểm lại phiên trước khi trả. [Giới hạn context và bàn giao](../architecture/AI_SERVICE.md#embedding-và-retrieval).

### Delete, archive và idempotency

- User: khóa tài khoản và thu hồi phiên.
- Course: chỉ hard-delete bản nháp không có enrollment;
  course có enrollment phải được archive.
- Path: cascade items; giữ topic còn được tham chiếu.
- [Library Core](API_SPECIFICATION.md#knowledge-library-core) dùng lại [schema](../../backend/prisma/schema.prisma) và [FK hiện hữu](../../backend/prisma/migrations/20261207_init/migration.sql). Không cần DDL. `documents.status = DELETING` chặn truy cập ngay sau commit, xóa extracted text và thay citation có nguồn này bằng `[{"available":false}]`. Áp dụng cho hội thoại của owner gắn với tài liệu và dữ liệu citation chứa UUID tài liệu hoặc chunk của nó. Chính sách một nguồn mỗi hội thoại thay toàn bộ trường citation bị ảnh hưởng, giữ nội dung tin nhắn.
- [Dọn tệp](../../backend/src/modules/library/document-cleanup.ts) ngoài transaction rồi xóa Document theo ID, owner, key và DELETING. FK cascade xóa DocumentChunk và DocumentTag. SET NULL giữ Note, Quiz, FlashcardDeck, Conversation và tài nguyên con, gồm bài làm, thẻ và tin nhắn. Nếu thao tác thất bại, retry từ DELETING. Xóa Tag chỉ cascade DocumentTag. #25 kiểm owner và READY trước retrieval. #27 kiểm lại quyền trước ghi hoặc mở citation.
- Quiz: giữ attempt snapshot và kết quả đã nộp.
- Flashcard: xóa review theo chính sách MVP.
- Reorder: kiểm tra đủ ID, không trùng, đúng ownership;
  cập nhật thứ tự nguyên tử trong transaction.
- Enrollment và lesson progress: unique + upsert phù hợp.
- Quiz submit: transaction, chỉ chấm đúng một lần.
- Flashcard review: unique(flashcard_id, request_key).
- AI usage: request_key duy nhất theo user/operation.
- Không ghi điểm, progress hoặc ngày đến hạn tùy ý
  từ dữ liệu do client tự tính.

### Migration và seed

- PostgreSQL + pgvector; xác minh tại Issue #9.
- Bật extension vector bằng migration đã review
  hoặc cấu hình cloud provider được hỗ trợ.
- Prisma quản lý schema và migrations.
- Bổ sung SQL constraints khi Prisma schema không biểu diễn đủ.
- DB development, testing và deployment phải tách biệt.
- Tách quyền migration và application khi môi trường hỗ trợ.
- Seed có thể chạy lại, sử dụng dữ liệu tổng hợp.
- Không commit DATABASE_URL hoặc mật khẩu.
- Không reset shared database.
- Không chỉnh sửa migration đã áp dụng trên môi trường chung.

### Trạng thái

Thiết kế triển khai đã được đề xuất dựa trên kết quả spike.
Migration và constraints thực tế được kiểm chứng tại Issue #9.
Review của cả nhóm và nghiệm thu chính thức: pending.

## Instructor Application

[Prisma](../../backend/prisma/schema.prisma) và [migration thứ 11](../../backend/prisma/migrations/20261217_instructor_applications/migration.sql) bổ sung ba enum, hai bảng trong một transaction. Không đổi dữ liệu cũ. Trên Test dùng migrator, cấp CRUD hai bảng cho app và đối chiếu drift cùng quyền trước khi bật router.

- `instructor_applications` lưu FK applicant đến User, snapshot thông tin, version, trạng thái, consent IA-1, thời điểm nộp/rút/duyệt, UUID người duyệt lịch sử và lý do. FK duy nhất đến AdminAuditLog bắt buộc đúng khi APPROVED. CHECK ràng buộc trường, thời điểm duyệt và người duyệt khác người nộp. Chỉ mục `ia_one_open` unique từng phần theo applicant khi DRAFT hoặc PENDING. Chỉ mục lịch sử, hàng đợi và nháp quá hạn hỗ trợ đọc phân trang và dọn.
- DRAFT → PENDING → APPROVED hoặc REJECTED. DRAFT và PENDING có thể chuyển WITHDRAWN. Chỉ DRAFT cho sửa. [Service](../../backend/src/modules/instructor-application/service.ts) khóa User người nộp trước hồ sơ, kiểm lại phiên và version. [Account](../../backend/src/modules/account/account.service.ts) dùng chung transaction để đổi role, thu hồi phiên và ghi đúng một ROLE_CHANGED. Thất bại rollback cả quyết định. REJECT không ghi sự kiện đổi quyền. Login khóa chia sẻ User để tuần tự hóa việc cấp phiên với thay đổi quyền. Hạ quyền không làm mất lịch sử.
- `instructor_application_evidence` có FK hồ sơ RESTRICT, loại, MIME, kích thước, SHA-256, khóa kho duy nhất do server tạo, trạng thái và mốc dọn. Không lưu tên gốc. Không tạo Document, Topic, Chunk hoặc AIUsage. [Upload](../../backend/src/modules/instructor-application/evidence.ts) giữ chỗ UPLOADING trước khi ghi ngoài DB, tính cả tệp chờ ghi hoặc xóa trong hạn mức. Chỉ chuyển AVAILABLE khi lease 120 giây còn hiệu lực, phiên và bản nháp đúng phiên bản. Không xóa tệp AVAILABLE nếu mất phản hồi commit.
- [Dọn theo lô](../../backend/src/modules/instructor-application/cleanup.ts) chuyển DELETING trước xóa vật lý, thử lại khi lỗi và ghi DELETED sau xóa. Giữ bản ghi đối soát, bỏ SHA. Tệp có khả năng ghi muộn được kiểm tra xóa lại hằng ngày. Nháp bất động 30 ngày tự rút khi tác vụ chạy. Cấm đọc file sau 30 ngày từ quyết định hoặc rút dù chưa dọn. Không tự xóa PENDING hay hồ sơ quyết định. Dừng máy có thể giữ tệp hoặc chiếm hạn mức tới khi phục hồi. Cần chính sách lưu giữ và sao lưu được duyệt trước khi nhận hồ sơ thật.
