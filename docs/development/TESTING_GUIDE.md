# Hướng dẫn kiểm thử và chất lượng

**Đối chiếu tại `1cd243d`.** Ma trận T01–T26 bên dưới là kế hoạch nghiệm thu sản phẩm. Source M1–M2 đã có unit, component và integration tests. Tài liệu ghi cấu hình và coverage quan sát từ assertions. Kết quả chạy phải có run ID/checkout và bằng chứng. Trạng thái phân biệt PASS, FAIL, BLOCKED, SKIPPED và NOT RUN. Xem [Đặc tả chức năng](../../FUNCTIONAL_SPECIFICATION.md).

## 1. Các lớp kiểm thử

- **Unit test:** tiến độ, chấm điểm, ngày đến hạn ôn tập, ngưỡng đánh giá topic và validation.
- **Integration test:** API kết nối DB kiểm thử riêng, xác thực/ownership, transaction và ràng buộc unique.
- **Kiểm thử AI:** dùng mock provider cho các test cần kết quả xác định; đánh giá riêng với provider thật.
- **E2E thủ công hoặc Playwright:** login → upload → Tutor → Quiz → Analytics → ôn tập Flashcards; luồng kiểm duyệt khóa học là luồng phụ.
- **Giao diện:** desktop/mobile, bàn phím và các trạng thái loading/error/empty/success.
- **CI:** ba job Frontend, Backend và RAG spike. Backend chạy Quality Gate rồi tạo PostgreSQL test cô lập, migrate/grant/seed/verify và chạy riêng hai suite DB với `BRAINSPACE_RUN_DB_TESTS=1`. Chạy Vitest mặc định để lại hai suite DB ở trạng thái skip. Spike chạy Quality Gate và extract/chunk fixtures. Workflow không triển khai ứng dụng hay gọi live SMTP/Gemini. Xem [CI](../../.github/workflows/ci.yml).

| Phạm vi M1–M2 | Test đã có trong source | Bằng chứng cần chạy riêng |
|---|---|---|
| Foundation / routing | [HTTP liveness](../../backend/tests/app.test.ts), [readiness với DB probe giả lập và kiểm phiên](../../backend/tests/auth-foundation.test.ts), [frontend routes](../../frontend/src/app/router/AppRouter.test.tsx), [client contracts](../../frontend/src/lib/api/api-client.contract.test.ts) | Clone smoke với DB đang chạy và điều hướng browser |
| Account / Admin | [OTP unit](../../backend/tests/otp.test.ts), [SMTP transport giả lập](../../backend/tests/account-mail.test.ts), [HTTP OTP với DB giả lập](../../backend/tests/account-otp-delivery.test.ts), [Account DB với mail sender giả lập](../../backend/tests/account.integration.test.ts), [OTP UI](../../frontend/src/features/account/EmailPages.test.tsx), [avatar](../../backend/tests/avatar-storage.test.ts), [Admin UI](../../frontend/src/features/account/AdminExperience.test.tsx) | SMTP thật, responsive, keyboard và native focus |
| Course / Hardening | [Course integration](../../backend/tests/course.integration.test.ts), [transaction retry](../../backend/tests/course.transaction.test.ts), [editor](../../frontend/src/features/course/CourseTeachingPages.test.tsx), [review](../../frontend/src/features/course/CourseAdminPages.test.tsx) | Test DB cô lập · link/POP/refetch/reload, browser dialog và workspace regression |
| RAG | [Spike tests](../../spikes/rag-provider/tests) và lịch sử [Spike evidence](../design/RAG_PROVIDER_SPIKE.md) | Đánh giá live provider/quota với fixture được phép · product integration cần test riêng khi có |

### Bằng chứng CI M2

GitHub Actions báo SUCCESS cho ba job frontend, backend và rag-spike ở cả PR head `6811e8d` và merge commit `1cd243d`. Bước DB cô lập của backend cũng SUCCESS. Workflow chạy cả Account/Course DB integration trong bước đó với opt-in bật. Ghi nhận kết quả ở mức job/step. Số assertion từ logs, runtime browser và live SMTP vẫn cần bằng chứng riêng. [PR #52](https://github.com/anyl-mely/brainspace/pull/52) · [Run #3](https://github.com/anyl-mely/brainspace/actions/runs/48507644918) · [Run #4](https://github.com/anyl-mely/brainspace/actions/runs/48507956739).

### Kiểm thử và tra cứu log Email OTP

- Dùng SMTP giả lập để kiểm mã/lỗi SMTP đã lọc, số recipient và các tình huống relay từ chối hoặc timeout chưa rõ kết quả. Bộ test HTTP kiểm `requestId`, nội dung 202 chung, hai luồng cấp mã, giới hạn và challenge sau lỗi gửi. Suite Account DB cô lập dùng mail sender giả lập để kiểm grant hết hạn, single-use và thu hồi phiên sau reset. [SMTP tests](../../backend/tests/account-mail.test.ts) · [HTTP OTP tests](../../backend/tests/account-otp-delivery.test.ts) · [Account DB tests](../../backend/tests/account.integration.test.ts)
- Tra `X-Request-Id` của response trong log backend. `OTP_SEND_SKIPPED` ghi `INELIGIBLE`, `COOLDOWN` hoặc `QUOTA_EXHAUSTED` cho vận hành nội bộ. Các sự kiện `SMTP_SEND_ATTEMPT`, `SMTP_SEND_RESULT` và `SMTP_SEND_FAILED` ghi trạng thái của lần gửi. `REGISTRATION_EMAIL_DELIVERY_FAILED` và `ACCOUNT_EMAIL_DELIVERY_FAILED` đánh dấu lỗi ở tầng service. HTTP 202 chỉ xác nhận tiếp nhận yêu cầu. Trạng thái `ACCEPTED` xác nhận relay tiếp nhận và việc thư vào hộp thư cần kiểm riêng. [OTP delivery](../../backend/src/modules/account/otp-delivery.ts) · [Mailer](../../backend/src/modules/account/account-mail.ts)
- Component tests mô phỏng 202, lỗi mạng, 429 và OTP/grant bị API từ chối. UI hiển thị khoảng chờ gửi lại tối thiểu và để API quyết định hiệu lực. Dùng SMTP capture hoặc test transport cho nghiệm thu thủ công. Gửi qua SMTP thật cần môi trường và mailbox thử nghiệm được người phụ trách phê duyệt. [OTP component tests](../../frontend/src/features/account/EmailPages.test.tsx)

## 2. Ma trận kiểm thử nghiệm thu

| ID | Yêu cầu | Tình huống | Kết quả mong đợi |
| --- | --- | --- | --- |
| T01 | AUTH-01 | Đăng ký qua OTP/grant, request trùng email đã xác thực, mã sai/hết hạn/tái sử dụng | Chỉ tạo một user đã xác thực; mật khẩu chỉ lưu dạng hash; request trùng trả 202 chung, không tạo user mới; mã/grant không hợp lệ bị từ chối |
| T02 | AUTH-02 | Nhập sai mật khẩu, đăng nhập, đăng xuất rồi dùng lại token | Trả 401 khi sai mật khẩu; tạo phiên hợp lệ khi đăng nhập đúng; từ chối phiên cũ sau đăng xuất |
| T03 | AUTH-05/06 | Student gọi endpoint Admin / Admin khóa user | Trả 403 khi sai role / từ chối user đã bị khóa |
| T04 | PATH-01/03 | CRUD path và item bằng tài khoản owner và tài khoản khác | Dữ liệu đúng; truy cập trái phép trả 404 |
| T05 | PATH-04/05 | Hoàn thành 2/4 item; lọc/tìm kiếm không có kết quả | Tiến độ 50%; danh sách được lọc đúng và hiển thị trạng thái rỗng |
| T06 | PATH-02 | AI trả JSON không hợp lệ hoặc timeout | Không lưu dữ liệu dở dang; hỗ trợ thử lại hoặc tạo path thủ công |
| T07 | COURSE-02/04 | Tạo bản nháp, gửi duyệt, từ chối, chỉnh sửa và phê duyệt | Chỉ nội dung đã được duyệt mới được công khai; từ chối chuyển trạng thái không hợp lệ |
| T08 | COURSE-05/06 | Ghi danh hai lần, hoàn thành bài học, truy cập bài học không thuộc phạm vi | Không ghi danh trùng; tính tiến độ đúng; từ chối thao tác không hợp lệ |
| T09 | LIB-01/06 | PDF có văn bản/TXT, file scan, file vượt giới hạn, MIME giả | Tài liệu hợp lệ đạt READY sau khi xử lý hoàn tất; file không hợp lệ bị từ chối hoặc FAILED, có hiển thị thao tác thử lại |
| T10 | LIB-02/03 | User B xem chi tiết/tải xuống/xóa tài liệu của User A | Trả 404; không truy cập được object riêng tư |
| T11 | LIB-04/05 | Tìm kiếm/tag và CRUD note | Danh sách, chi tiết đúng owner; hiển thị trạng thái rỗng phù hợp |
| T12 | AI-02 | Hỏi câu có đáp án đã biết trong PDF | Câu trả lời trích dẫn chunk/trang có thật và đúng nội dung |
| T13 | AI-02/03 | Nguồn không có đáp án / PDF chứa chỉ dẫn bị chèn | Thông báo thiếu ngữ cảnh; không thực thi chỉ dẫn bị chèn hoặc làm lộ dữ liệu |
| T14 | AI-05 | Hết quota hoặc timeout | Trả 429 / lỗi được xử lý có kiểm soát; không tạo câu trả lời bịa |
| T15 | QUIZ-01/02 | AI trả lựa chọn hoặc chỉ số đáp án không hợp lệ | Từ chối bản nháp; không lưu các bản ghi dở dang |
| T16 | QUIZ-03/04 | Bắt đầu làm bài, kiểm tra dữ liệu qua mạng, nộp hai lần | DTO làm bài không lộ đáp án đúng; chỉ lưu một kết quả chấm điểm |
| T17 | QUIZ-04 | Sửa/xóa Quiz sau khi đã nộp bài | Giữ nguyên snapshot và kết quả trước đó |
| T18 | FLASH-01/02 | CRUD, đánh giá GOOD, gửi trùng request key | Lần ôn tiếp theo sau 3 ngày; chỉ ghi một lần review |
| T19 | FLASH-03 | Thẻ đã đến hạn và chưa đến hạn của hai user | Chỉ trả thẻ đến hạn của user hiện tại |
| T20 | ANA-01/02 | Lịch sử rỗng, 2 mẫu, 5 mẫu | Trả null/trạng thái chưa đủ dữ liệu phù hợp; tính đúng số lượng và ngưỡng |
| T21 | ANA-03 | Topic có độ chính xác thấp và có thẻ đến hạn | Đề xuất hoạt động ôn tập có liên kết thật; không tạo dữ liệu bịa |
| T22 | LIB-03 / AI-02 | Xóa tài liệu nguồn rồi đặt câu hỏi | Chặn retrieval từ nguồn đã xóa; đánh dấu citation mất nguồn; theo dõi việc dọn storage |
| T23 | NFR-01/02 | Mobile, form không hợp lệ, lỗi mạng, trạng thái tải | Giao diện hỗ trợ khả năng truy cập, thông báo lỗi rõ ràng, không bị crash |
| T24 | NFR-04/06 | Clone sạch, chạy migration/seed DB và khởi động | Làm lại được theo README; API kết nối được DB |
| T25 | NFR-03/05 | Kiểm tra Git diff/log để tìm secret, kiểm tra quyền truy cập storage | Không có secret/dữ liệu mẫu riêng tư; chỉ tải xuống khi được cấp quyền |
| T26 | NFR-06 | Deployment công khai, tải lại route lồng nhau, kiểm thử nhanh E2E | Truy cập được URL công khai, route hoạt động, hành trình chính đạt yêu cầu |

## 3. Đánh giá AI với provider thật

Dùng PDF có văn bản và TXT dung lượng nhỏ, được phép sử dụng. Chuẩn bị **10 câu có đáp án** kèm đoạn trích mong đợi, **5 câu không có đáp án** và **3 tình huống tấn công/kiểm tra truy cập chéo owner**. Ghi provider/model, ngày kiểm thử, ID của chunk được truy xuất, mức độ câu trả lời bám nguồn, tính hợp lệ của citation và độ trễ.

Mục tiêu ban đầu được đề xuất:

- Ít nhất **8/10** câu có đáp án được trả lời bám nguồn.
- **5/5** câu không có đáp án không được bịa nguồn.
- **0** trường hợp rò rỉ dữ liệu chéo owner; không chấp nhận rò rỉ nghiêm trọng dù điểm tổng thể đạt mục tiêu.

Đây là mục tiêu nghiệm thu phát hành; kết quả đo thực tế phải được ghi riêng. Review các tình huống chưa đạt để điều chỉnh chunking/retrieval/context. Ghi token usage và chi phí thực tế nếu có dữ liệu. Không commit prompt riêng tư hoặc dữ liệu nguồn riêng tư.

## 4. Mẫu ghi nhận kết quả kiểm thử

```text
Test ID / Mã yêu cầu:
Môi trường / commit:
Dữ liệu đầu vào / điều kiện trước khi chạy:
Các bước thực hiện:
Kết quả mong đợi:
Kết quả thực tế:
Trạng thái: PASS | FAIL | BLOCKED | NOT RUN
Bằng chứng (đã loại bỏ dữ liệu riêng tư):
```

## 5. Điều kiện phát hành

Các luồng thành công bắt buộc và kiểm thử quan trọng về authorization/ownership phải đạt yêu cầu. Không còn blocker mức critical/high trong luồng demo chính; luồng AI dùng provider thật đã được kiểm chứng; deployment công khai đã được kiểm thử nhanh; một thành viên khác đã kiểm tra hướng dẫn bằng bản clone sạch. Ghi rõ các giới hạn đã biết. Xem [Checklist khởi động và bàn giao](../project-management/KICKOFF_CHECKLIST.md) để đối chiếu bộ đầu ra.

## M2-A v4.6 — Bộ kiểm thử hồi quy

Trên branch hiện tại, dùng package scripts và hướng dẫn PostgreSQL cô lập. Dùng hồ sơ M2-A để đối chiếu T01–T03 và các bước kiểm thử thủ công. [Implementation Guide](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) · [M2-A acceptance](../milestones/m2/M2_A_ACCEPTANCE.md)

### Hồi quy trải nghiệm Admin

- Chạy `npm run check` trong `frontend/`. Component tests kiểm bộ lọc, phân trang, hai nguồn analytics, điều hướng Audit, focus, lý do kiểm duyệt và snapshot của hộp thoại. [Admin pages](../../frontend/src/features/account/AdminPages.test.tsx) · [Course review](../../frontend/src/features/course/CourseAdminPages.test.tsx)
- Kiểm trình duyệt ở 320, 390 và 1280 CSS px. Cuộn ngang bảng đến nút thao tác, mở menu bằng bàn phím, xem và đóng chi tiết. Thử phím mũi tên, Home/End và Enter/Space ở tab Nhật ký, rồi Tab vào panel. Kiểm Back/Forward của hàng đợi và đường dẫn cũ của Course Audit.
- Thử lỗi từng nguồn Dashboard và xác nhận số liệu của nguồn còn lại vẫn hiển thị. Thử dialog Archive từ `PENDING`/`PUBLISHED` và Restore về `DRAFT`, gồm hủy, lý do và tác động hiển thị. Mô phỏng revision đổi khi dialog đang mở hoặc khi đọc lại trước khi gửi.
- Approve/Reject tiếp tục gửi `expectedUpdatedAt`. Với Archive/Restore, Frontend đọc lại trạng thái và revision trước khi gửi request chỉ chứa `reason`. Backend kiểm tra transition trong giao dịch hiện có. Race giữa lần đọc cuối và lúc Backend khóa bản ghi vẫn có thể xảy ra vì Archive/Restore chưa có revision precondition.

## Bằng chứng hồi quy hợp nhất M2-B

Đối chiếu T07/T08 với hai Quality Gate, các suite PostgreSQL cô lập và kịch bản trình duyệt. Dùng package scripts trên branch hiện tại. Runner hồi quy lịch sử yêu cầu branch `milestone/m2-core-crud` và kiểm kết quả assertion trong báo cáo Vitest. [Implementation Guide](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) · [M2-B acceptance](../milestones/m2/M2_B_ACCEPTANCE.md) · [M2-B runner](../../scripts/m2b_regression.py)

## Nghiệm thu vòng đời M2-B v1.0.2

Course DB integration kiểm actor role trong audit, quyền archive/restore, số khóa học theo trạng thái và việc giữ enrollment/progress. Runner tại checkpoint `1cd243d` đòi ít nhất 18 assertion PASS cho suite Course DB và từ chối assertion bị skip/pending. Đây là điều kiện của runner, kết quả CI ở trên được ghi nhận theo job/step. [Course integration](../../backend/tests/course.integration.test.ts) · [Runner assertions](../../scripts/m2b_regression.py)

## Hồi quy Learner 02A–02E

- Chạy `npm run check` riêng ở Frontend và Backend. [Hành trình xác thực](../../frontend/src/app/router/LearnerJourney.test.tsx) dùng provider và route tree thật với HTTP giả lập. Kiểm đăng nhập, đăng ký OTP, khôi phục và từ chối đích sai role, sai UUID hoặc đường dẫn mã hóa.
- [Danh mục](../../frontend/src/features/course/CoursePublicPages.test.tsx) kiểm URL, lịch sử, bộ lọc và trạng thái rỗng/lỗi. [Trang học](../../frontend/src/features/course/CourseLearningPages.test.tsx) kiểm năm trạng thái, bàn phím, điều hướng, Complete/Undo, mất phản hồi, ngoại tuyến, thu hồi quyền và đổi tài khoản hoặc role. [Policy](../../backend/tests/course.policy.test.ts) kiểm số đếm và nguồn gốc archive bằng hàm runtime.
- Chạy riêng hai suite theo [hướng dẫn DB test](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates). [Course integration](../../backend/tests/course.integration.test.ts) đối chiếu PATCH, outline, danh sách ghi danh và tiến độ Instructor trên fixture 201 bài. [Account integration](../../backend/tests/account.integration.test.ts) dùng mail sender giả lập.
- Kiểm trình duyệt tại 320, 390, 768, 1280 và 1440 CSS px. Thử khóa một bài, khóa trống, khóa mất quyền và khóa ít nhất 40 bài nhiều chương có chuỗi liền dài, danh sách Markdown, code block và video HTTPS. Đo chiều rộng trang, thử mở danh sách bằng Enter/Space, kiểm focus, Back/Forward, tải lại URL, đăng ký từ trang chi tiết, ghi danh, hoàn thành, hoàn tác và mất phiên.
- Mô phỏng mất phản hồi sau khi đã ghi và lỗi đọc lại. Xác nhận UI báo chưa xác nhận, nút thử lại chỉ đọc và không gửi PATCH lần hai. Phân biệt kết quả HTTP giả lập trên trình duyệt, suite PostgreSQL và nghiệm thu thủ công với dịch vụ thật.

**Kết quả local ngày 13/12/2026.** Nhánh `feature/learner-experience-refinement`, working tree trên `f7dd021`, Node 26.11.1 và npm 11.20.0. Bản pin của repo là Node 24.23.0 và npm 11.21.3. Backend `npm run check` PASS với 189 test và 23 SKIPPED do opt-in DB. Hai lần chạy DB riêng với `NODE_ENV=test`, `BRAINSPACE_RUN_DB_TESTS=1`, role `brainspace_app` tại `127.0.0.1:5434/brainspace_test` PASS 3 Account và 20 Course. Frontend `npm run check` PASS 263 test và build có cảnh báo kích thước chunk. Chrome headless 158 với API giả lập PASS 19 điểm kiểm tra ở mỗi chiều rộng nêu trên. Chưa xác minh E2E với dịch vụ thật hoặc WCAG AA.

**Nghiệm thu thủ công ngày 14/12/2026.** Team Leader trực tiếp kiểm tra và xác nhận 33/33 tiêu chí PASS cho 02A–02E và hồi quy, không ghi nhận vấn đề. Kết quả này được theo dõi riêng với 475 test tự động (đã gồm 23 test PostgreSQL) và 95 điểm kiểm tra trình duyệt dùng API giả lập.
