# M3 Discovery và đánh giá sẵn sàng

**Pending Decision.** Phạm vi M3, thời lượng và Acceptance Criteria chờ người quản lý dự án phê duyệt. [Lộ trình cơ sở](../project-management/PROJECT_ROADMAP.md) từng nhóm công việc M3 dưới chủ đề AI. [Module Status](../development/MODULE_STATUS.md) phản ánh tiến độ implementation tại `1cd243d`.

## Verified Facts

- M1 có SPA/REST, PostgreSQL/Prisma, session verification và CI để tiếp tục làm discovery. M2 cung cấp Account/Profile/Admin và Course lifecycle, curriculum, enrollment/progress cùng các mẫu ownership, audit, pagination và transaction. CI đã có run thành công trên PR head và merge commit. [Kiến trúc](../architecture/SYSTEM_OVERVIEW.md) · [API](../design/API_SPECIFICATION.md) · [Bằng chứng CI](../development/TESTING_GUIDE.md#bằng-chứng-ci-m2).
- Learning Path, Library/Notes, AI Tutor, Quiz/Flashcards và Learner Analytics có placeholder. Knowledge Graph, Gamification/Community và Reminder có định hướng sản phẩm. Schema đã có nền cho nhiều module dự kiến. Migrate/seed của M1 và các migration M2 đã có trong repo, nhưng cấu hình DB/extension ngoài local/CI cần kiểm chứng. [Route tree](../../frontend/src/app/router/app-routes.tsx), [schema](../../backend/prisma/schema.prisma), [migrations](../../backend/prisma/migrations).
- M2 có code OTP và DB integration với mail sender giả lập. Kết quả CI xác nhận bài kiểm thử tại checkpoint. Browser và SMTP thực tế còn cần bằng chứng nghiệm thu riêng. [Account DB tests](../../backend/tests/account.integration.test.ts) · [M2-A acceptance](../development/M2_A_ACCEPTANCE.md)
- RAG spike thử PDF/TXT extraction, chunking, embeddings, cosine retrieval và kiểm source/trích đoạn citation trên fixture. Tài liệu spike ghi một live smoke của luồng RAG trên fixture. CI chạy các checks và extract/chunk fixture. Main API chưa nối pipeline, storage tài liệu, processing jobs hay kiểm quyền khi truy xuất tài liệu. Provider, quota, chi phí và chính sách dữ liệu cho sản phẩm vẫn cần quyết định. [Spike source](../../spikes/rag-provider) · [Smoke lịch sử](../design/RAG_PROVIDER_SPIKE.md#46-rag-generation-and-citation-validation) · [CI](../../.github/workflows/ci.yml)
- Course Enrollment có tiến độ theo khóa học, Admin Dashboard có các bộ đếm quản trị. Learner Analytics vẫn có màn hình giữ chỗ và chưa có API tổng hợp theo người học. [Course Enrollment service](../../backend/src/modules/course/course-enrollment.service.ts) · [Admin Dashboard](../../frontend/src/features/account/AdminPages.tsx) · [Module Status](../development/MODULE_STATUS.md)

## Dependencies và thứ tự đề xuất

Các nhóm dưới đây là ứng viên sắp xếp discovery. Mỗi nhóm chỉ trở thành hạng mục triển khai sau khi được duyệt.

| Thứ tự tham khảo | Nhóm công việc | Prerequisites kỹ thuật / DB / API / infra | Đầu ra để người quản lý xem xét |
|---|---|---|---|
| 1 | Chốt mục tiêu và kiểm chứng baseline | Review CI và hồ sơ local M2. Xác nhận yêu cầu dữ liệu, role, owner, quyền riêng tư và [Technical Debt](../quality/TECHNICAL_DEBT.md) theo môi trường mục tiêu | Chọn luồng nhỏ cần bàn giao và mức độ xác minh cần thiết |
| 2 | Library/Notes nền tảng nếu chọn AI theo tài liệu. Learning Path thủ công là nhánh có thể khảo sát song song | Kiểm Document/Note/Tag hoặc Path/Topic schema/FK/index và quyền owner · contract list/create/read/delete/retry · private durable storage, giới hạn MIME/size và retention với Library | Thiết kế CRUD và test chéo owner. Chốt lifecycle UPLOADED → PROCESSING → READY/FAILED và semantics xóa trước ingestion |
| 3 | Ingestion/retrieval và một vertical slice Tutor nếu được chọn | Xác định người sở hữu tài liệu, dùng storage private, xử lý/retry idempotent và chốt dimension/version embeddings. Kiểm owner trước gọi provider. Xác định timeout, quota, API errors và kiểm citation | Demo từ fixture được phép, hợp đồng chat/usage, dữ liệu lỗi/thiếu nguồn và test deletion/cross-owner |
| 4 | Learning Path generation hoặc Quiz/Flashcards theo lựa chọn sản phẩm | Path/Topic hoặc Quiz/Flashcard CRUD, structured outputs, validate/chốt draft · Quiz attempts cần snapshot/idempotency, Flashcard cần timezone/schedule policy. Chỉ phụ thuộc Library/provider nếu yêu cầu AI từ tài liệu | Tách quyết định generate và practice · giữ nghiệp vụ chấm điểm/lịch ôn ở server |
| 5 | Learner Analytics và các module phụ thuộc dữ liệu | Chọn dữ liệu Course hiện có và nguồn Path/Quiz/Review sau khi các luồng tương ứng được triển khai. Định nghĩa time range, sample threshold và Analytics API theo người học. Graph cần định nghĩa nguồn và quan hệ. Gamification/Community và Reminder cần scope và policy riêng | Metrics/recommendations dựa trên dữ liệu có thật. Các module liên quan được xem xét theo roadmap được duyệt |

## Rủi ro và điều kiện chuyển sang triển khai

| Rủi ro | Chuẩn bị đề xuất |
|---|---|
| File riêng, deleted sources hoặc tài liệu khác owner có thể làm sai scope retrieval | Áp owner/deletion filter cả DB và pipeline trước khi tạo context · kiểm test hai owner, retry và delete · chốt quyền đọc/tải và lưu citations |
| Provider biến động, timeout, quota hoặc trả output/citation sai | Chọn provider sau khi review điều khoản và thử fixture được phép. Kiểm structured output, citations, timeout, quota và đường lỗi. Đo latency/chi phí trước cam kết |
| Tác vụ ingestion song song hoặc lỗi giữa DB/storage | Chọn execution model, idempotency/retry và cleanup theo state. Review migration/index với test DB và dữ liệu fixture trước khi dựa vào schema có sẵn |
| Deployment ảnh hưởng session/SMTP/storage | Xác nhận topology HTTPS/same-site, cấu hình private storage/SMTP và quan sát thử nghiệm. Bổ sung các điều kiện release theo môi trường do quản lý chọn |
| Scope rẽ sang nhiều module đồng thời | Bắt đầu từ một luồng có đầu vào, ownership, trạng thái lỗi và dữ liệu kiểm thử rõ. Dùng traceability từ yêu cầu đến route, schema, tests và review |

## Assumptions cần kiểm chứng

- Nếu M3 chọn AI Tutor hỏi tài liệu, Library/READY và retrieval owner-scoped đi trước. Nếu chọn Learning Path thủ công, có thể khảo sát độc lập với RAG.
- Models đã có giảm chi phí bắt đầu discovery. Mỗi tính năng vẫn cần kiểm lại unique/FK, migration an toàn, query plans và hành vi với dữ liệu hiện có.

## Pending Decisions

1. Chọn luồng M3 ưu tiên, người chịu trách nhiệm review, thời lượng và tiêu chí nghiệm thu chính thức.
2. Xác nhận file types, kích thước, retention, nhà cung cấp storage/AI, chính sách truyền dữ liệu và quota/budget. Chốt processing cùng request hay background jobs.
3. Xác nhận yêu cầu deployment/staging và các điều kiện trước M3 hoặc trước release. Thu bằng chứng nghiệm thu browser và SMTP M2 còn thiếu.
4. Chốt mức ưu tiên của autosave/versioning/observability và có mở Library/Notes, Path hoặc Tutor trong cùng milestone hay chia thành các mốc riêng.

**Kết luận readiness.** Kiến trúc và tài liệu đủ để mở discovery và review hạng mục. Implementation M3 còn chờ phạm vi đã duyệt và prerequisites của luồng được chọn.
