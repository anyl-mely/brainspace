# Hướng dẫn kiểm thử và chất lượng

Mốc mã công khai `cce1870` bao gồm bộ kiểm thử tích hợp [#37](E2E_TEST_REPORT.md) trên nền `6ae22bb`. Xem [cách chạy từ clone sạch](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates). Mỗi kết quả bên dưới chỉ áp dụng cho phiên bản và môi trường đã ghi. Ma trận T01–T26 là kế hoạch nghiệm thu của [đặc tả](../../FUNCTIONAL_SPECIFICATION.md). Phân biệt PASS, FAIL, BLOCKED, SKIPPED và NOT RUN.

## 1. Các lớp kiểm thử

- **Unit test:** tiến độ, chấm điểm, ngày đến hạn ôn tập, ngưỡng đánh giá topic và validation.
- **Integration test:** API kết nối DB kiểm thử riêng, xác thực/ownership, transaction và ràng buộc unique.
- **Kiểm thử AI:** dùng mock provider cho các test cần kết quả xác định; đánh giá riêng với provider thật.
- **E2E thủ công hoặc Playwright:** [E01–E07](#hành-trình-tích-hợp-e01e07) bao gồm hành trình học và đăng ký giảng viên, duyệt khóa học, ghi danh, tiến độ.
- **INT-02 · #38:** [Bằng chứng hiện có và các ca kiểm tra tính toàn vẹn dữ liệu](SECURITY_DATA_INTEGRITY_REPORT.md). Phân biệt kết quả CI của nhánh nền với kết quả chạy bản vá.
- **Giao diện:** desktop/mobile, bàn phím và các trạng thái loading/error/empty/success.
- **CI** có ba job Frontend, Backend và RAG spike. Backend chạy Quality Gate rồi tạo PostgreSQL test cô lập, migrate/grant/seed/verify và chạy riêng 13 suite Account, Instructor Application, Course, Learning Path, Library, Document Processing, Embedding, Tutor, Flashcard, Quiz, Analytics, AI và Notes với `BRAINSPACE_RUN_DB_TESTS=1`. Vitest mặc định bỏ qua các suite DB này. Spike chạy Quality Gate và extract/chunk fixtures. Workflow không triển khai ứng dụng hay gọi live SMTP/Gemini. Xem [CI](../../.github/workflows/ci.yml).

| Phạm vi kiểm tra | Test đã có trong source | Bằng chứng cần chạy riêng |
|---|---|---|
| Foundation / routing | [HTTP liveness](../../backend/tests/app.test.ts), [readiness với DB probe giả lập và kiểm phiên](../../backend/tests/auth-foundation.test.ts), [frontend routes](../../frontend/src/app/router/AppRouter.test.tsx), [client contracts](../../frontend/src/lib/api/api-client.contract.test.ts) | Clone smoke với DB đang chạy và điều hướng browser |
| Account / Admin | [OTP unit](../../backend/tests/otp.test.ts), [SMTP transport giả lập](../../backend/tests/account-mail.test.ts), [HTTP OTP với DB giả lập](../../backend/tests/account-otp-delivery.test.ts), [Account DB với mail sender giả lập](../../backend/tests/account.integration.test.ts), [OTP UI](../../frontend/src/features/account/EmailPages.test.tsx), [avatar](../../backend/tests/avatar-storage.test.ts), [Admin UI](../../frontend/src/features/account/AdminExperience.test.tsx) | SMTP thật, responsive, keyboard và native focus |
| Course / Hardening | [Course integration](../../backend/tests/course.integration.test.ts), [transaction retry](../../backend/tests/course.transaction.test.ts), [editor](../../frontend/src/features/course/CourseTeachingPages.test.tsx), [review](../../frontend/src/features/course/CourseAdminPages.test.tsx) | Test DB cô lập · link/POP/refetch/reload, browser dialog và workspace regression |
| Learning Path Core | [Validation và tiến độ](../../backend/tests/learning-path.test.ts), [API với PostgreSQL](../../backend/tests/learning-path.integration.test.ts), [form và cache](../../frontend/src/features/learning-path/LearningPath.test.tsx) | [T04, T05, T23](#learning-path-core) · [Chrome](../../frontend/tests/learning-path.browser.mjs) với Vite và Express |
| Knowledge Library Core | [Upload và validation](../../backend/tests/library.test.ts), [API với PostgreSQL](../../backend/tests/library.integration.test.ts), [UI và cache](../../frontend/src/features/library/Library.test.tsx) | [T09, T10, T11, T22, T23](#knowledge-library-core) · [Chrome](../../frontend/tests/library.browser.mjs) |
| Embedding và retrieval | [Định dạng, byte và float32](../../backend/tests/embedding.test.ts), [PostgreSQL và Shared AI Service](../../backend/tests/embedding.integration.test.ts) | [T12, T13 và T22 phần retrieval](#embedding-và-retrieval) · [Chrome](../../frontend/tests/library.browser.mjs) |
| Document Processing Core | [PDF, TXT và chunking](../../backend/tests/document-processing.test.ts), [worker và retry](../../backend/tests/document-processing.integration.test.ts) | [T09, T10, T22, T23](#document-processing-core) · [Chrome](../../frontend/tests/library.browser.mjs) |
| Smart Notes Core | [Backend unit](../../backend/tests/notes.test.ts), [API với PostgreSQL](../../backend/tests/notes.integration.test.ts), [Frontend](../../frontend/src/features/notes/Notes.test.tsx) | [LIB-05 và BR-06](#smart-notes-core) · [Chrome](../../frontend/tests/notes.browser.mjs) |
| Shared AI Service | [Unit và SDK với mock HTTP](../../backend/tests/ai.test.ts), [PostgreSQL](../../backend/tests/ai.integration.test.ts) | [AI-03](#shared-ai-service) · xác minh tier và smoke provider thật riêng |
| RAG | [Spike tests](../../spikes/rag-provider/tests) và lịch sử [Spike evidence](../design/RAG_PROVIDER_SPIKE.md) | Đánh giá live provider/quota với fixture được phép · xem thêm các suite Embedding và Tutor trong ứng dụng |

**Phạm vi CI.** Ca đánh chỉ mục dài trong [embedding.integration.test.ts](../../backend/tests/embedding.integration.test.ts) còn cần `BRAINSPACE_LONG_INDEX_TEST=1` trên DB test riêng. [Runner trình duyệt](../../frontend/tests/e2e-journeys.browser.mjs) chạy độc lập với ba job. Khi ghi bằng chứng E02, kiểm tra cả tham số bộ lọc trong URL [chi tiết tài liệu](../../frontend/src/features/library/library-data.ts). Ghi riêng lane OFF và MOCK, điểm dừng và các bước chưa chạy.

**Kiểm tra lại ngày 23/12/2026, Windows, mã `cce1870`.** Hai lượt `--smoke` trên DB test mới (OFF, MOCK) dừng ở E02 sau khi lọc theo tiêu đề và thẻ. Runner chờ khớp tuyệt đối `href` ở dòng 450, trong khi [LibraryList](../../frontend/src/features/library/LibraryList.tsx) dùng liên kết có thể kèm query. Cần đối chiếu DOM thực tế khi tái hiện. Các bước nghiệp vụ tiếp theo chưa chạy trong hai lượt này. E07 báo không còn dữ liệu thử. Giữ nguyên [kết quả lịch sử](E2E_TEST_REPORT.md).

### Hồi quy E02 sau khi lọc tài liệu

**Ngày 23/12/2026 · [PR #83](https://github.com/anyl-mely/brainspace/pull/83) · [commit `66e8a3b`](https://github.com/anyl-mely/brainspace/commit/66e8a3bc2f31280d446a7d7c719353db8f2736b4).** Kết quả dưới đây thuộc nhánh `test/41-library-filter-regression`. Khi đối chiếu, `main` và nhánh tài liệu #82 vẫn dùng runner tại `cce1870`. Bản sửa chỉ thay test và chưa merge vào `main`.

Ở bản nền, liên kết cũ có thể khớp trước khi danh sách lọc tải xong. Khi API trả 200 với đúng một tài liệu và giao diện đã cập nhật, [liên kết chi tiết](../../frontend/src/features/library/library-data.ts) giữ `search` và `tagId`. Selector cũ chỉ chấp nhận đường dẫn không có query nên hết 8 giây chờ. Bản sửa đợi đúng GET đã lọc, kiểm tra phản hồi, ID, tiêu đề, thẻ và liên kết hiển thị. Thứ tự hai tham số có thể thay đổi. Timeout vẫn là 8 giây.

| Chrome trên Windows, PostgreSQL 17 + pgvector cô lập | `--smoke` | `--matrix` | Dọn dữ liệu E07 |
|---|---|---|---|
| OFF · tắt AI | PASS E01–E07 | PASS E01–E07 | `remaining=0` cả hai lượt |
| MOCK · giả lập provider | PASS E01–E07 | PASS E01–E07 | `remaining=0` cả hai lượt |

Để tái hiện, dùng đúng commit trên và [hướng dẫn E01–E07](#hành-trình-tích-hợp-e01e07). Chạy thêm `run_journey OFF --matrix` trong cùng subshell với ba lệnh mẫu. Ma trận gồm 320, 390, 768, 1280 và 1440 px. Cả 13 ca đối chứng ngoài repo cho kết quả mong đợi, gồm sai ID, sai bộ lọc, dữ liệu cũ và đảo thứ tự query.

**Giới hạn.** Bốn lượt đều ghi nhận `external=0`, `pageerror=0` và cảnh báo `HydrateFallback`. Năm suite DB liên quan đạt 102 test, SKIPPED một ca lập chỉ mục dài. Chưa chạy toàn bộ T01–T26 của [#41](https://github.com/anyl-mely/brainspace/issues/41), chưa kiểm thử production, Gemini hoặc email thật. CI chạy riêng với E2E trên Chrome.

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
| T18 | FLASH-01/02 | [CRUD và tạo thẻ](#thẻ-ghi-nhớ), [đánh giá GOOD và gửi trùng khóa](#ôn-tập-thẻ-ghi-nhớ) | Giữ thẻ khi mất nguồn, đúng một review và lịch sau 72 giờ. |
| T19 | FLASH-03 | [Thẻ đến hạn và tương lai của hai người học](#ôn-tập-thẻ-ghi-nhớ) | Chỉ trả thẻ đến hạn của chủ sở hữu, gồm đúng mốc asOf, tổng khớp Dashboard. |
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

## Hồi quy chuyển bài học giữa các chương

1. Dùng Node 24.23.0 và npm 11.21.3. Chạy `npm run check` trong từng thư mục `backend/` và `frontend/`. Đối chiếu [validation, quyền và chỉ số](../../backend/tests/lesson-move.test.ts), [retry](../../backend/tests/course.transaction.test.ts) và [editor với API giả lập](../../frontend/src/features/course/MoveLessonDialog.test.tsx).
2. Với DB test đã có M2, xác minh cả hai URL, `current_database()` và `current_user` theo [hướng dẫn test](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates). Chỉ dùng `127.0.0.1:5434/brainspace_test`, role `brainspace_migrator` cho migration và `brainspace_app` cho ứng dụng. Khi đã có quyền và chỉ còn [migration mới](../../backend/prisma/migrations/20261214_course_content_events/migration.sql) chưa áp dụng, thử DDL trong `BEGIN` rồi `ROLLBACK`. Kiểm tra bảng và enum đều vắng mặt trước khi chạy `npm run db:deploy` và `npm run db:grant-local -- --course-content-events-only`. Chế độ này chỉ cấp SELECT và INSERT trên bảng mới. Không gỡ bảng đã lưu lịch sử khi quay lại bản ứng dụng cũ.
3. Trong `backend/`, bật `NODE_ENV=test` và `BRAINSPACE_RUN_DB_TESTS=1`. Chạy lần lượt `npm run test -- tests/account.integration.test.ts` và `npm run test -- tests/course.integration.test.ts`. [Các ca Move](../../backend/tests/lesson-move.integration.ts) dùng cùng kiểm tra DB với suite Course. Đối chiếu ID, chapter, số lượng, thứ tự, tài nguyên, enrollment, progress và audit sau thao tác. Gây lỗi sau pha tạm và vi phạm CHECK khi ghi sự kiện. Thử đồng thời với Move, Reorder, Delete Lesson, Delete Chapter, Submit và Reopen.
4. Sau test, kiểm tra `prisma migrate status`, `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`, quyền, index và CHECK trong PostgreSQL. So sánh dữ liệu ban đầu với dữ liệu sau khi dọn fixture. Các sự kiện chuyển bài thành công được giữ lại theo UUID lịch sử, kể cả khi đã dọn khóa học thử.
5. Trong trình duyệt, kiểm tra menu, phím mũi tên, Enter, Escape và focus. Thử bản nháp chưa lưu, chương đích trống/đầy, chèn đầu/giữa/cuối, lỗi mạng và thay đổi thứ tự ở tab khác. Xác nhận không gửi lại PATCH tự động, cảnh báo điều hướng khi đang ghi, tải lại sau 409 và chỉ báo thành công sau khi kiểm tra cả hai chương. Thử lại Edit, Delete và Reorder.

**Bằng chứng local trước khi sửa F5-01 và F6-01 ngày 14/12/2026.** Working tree `feature/course-lesson-movement` trên `b4a2650`, đúng bản Node/npm đã pin. Backend PASS 226 test, 41 SKIPPED ở bước mặc định. PostgreSQL 17.12 chạy riêng PASS 3 Account và 38 Course, gồm 18 ca Move. Frontend PASS 277 test, cảnh báo chunk lớn hơn 500 kB. Chrome headless 158 với API giả lập PASS tại 320, 390, 768, 1280 và 1440 CSS px. Kiểm tra thao tác Instructor, Admin xem bài trong chương đích và Learner mở lại URL bài đã hoàn thành. Admin và Learner không có thao tác chuyển bài. Luồng Chrome 1280 px với Express và PostgreSQL test thật PASS khi đăng nhập, thêm bài ở đích trong lúc mở hộp thoại, nhận 409, tải lại và xác nhận 204. Kiểm tra focus, URL, tài nguyên, tiến độ và sự kiện sau khi dọn fixture.

**Nghiệm thu cuối ngày 14/12/2026.** Sau khi sửa F5-01 và F6-01, `npm run check` ở Frontend đạt 281/281 test. [Kiểm thử hộp thoại trên Chrome](../../frontend/tests/move-lesson.browser.mjs) đạt 5/5 tại 320×568, 390×844, 768×1024, 1280×720 và 1440×900. Hai nút hành động vẫn hiển thị khi cuộn nội dung. Sau HTTP 409, 500 hoặc tải lại thất bại, focus về nút **Tải lại chương trình**. Khi tải lại thành công và cần chọn lại vị trí, focus về **Chương đích**. Team Leader và Technical Advisor đã nghiệm thu các nhóm A–F. Thao tác chuyển có kiểm soát trả HTTP 204 với `X-Request-Id` khớp đúng một sự kiện `LESSON_MOVED`.

Để chạy lại bài kiểm tra trình duyệt từ `frontend/`, dùng Chrome cài sẵn và lệnh `node tests/move-lesson.browser.mjs /path/to/playwright-core/index.mjs` với đường dẫn tới bản Playwright Core cục bộ. Script dùng API giả lập và chạy riêng ngoài CI.

## Learner Dashboard Core

Phạm vi gồm T08, T23 và phần dữ liệu Course của T20 trong [#34](https://github.com/anyl-mely/brainspace/issues/34). Chưa nghiệm thu Path, Quiz, Flashcard hoặc phân tích theo chủ đề.

1. Chạy `npm run check` trong `backend/` và `frontend/`. [Kiểm thử màn hình](../../frontend/src/features/course/LearnerHome.test.tsx) dùng route tree và AuthProvider thật với HTTP giả lập. Đối chiếu tài khoản mới, liên kết Instructor, các trạng thái khóa, lọc ngay tại biên 7/30 ngày, lỗi khi đọc lại, đổi tài khoản qua refresh và Enter mở URL bài học.
2. Xác minh [PostgreSQL test](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) và role `brainspace_app` tại `127.0.0.1:5434/brainspace_test`. Trong `backend/`, nạp cấu hình test và bật `NODE_ENV=test`, `BRAINSPACE_RUN_DB_TESTS=1`. Chạy lần lượt `npm run test -- tests/account.integration.test.ts` và `npm run test -- tests/course.integration.test.ts`. Nhóm `learner overview` trong [suite Course](../../backend/tests/course.integration.test.ts) kiểm 400/401/403, hai người cùng một khóa, thứ tự chương/bài, hoàn tác, hai khóa đang học, tiến độ sai khóa, nguồn gốc archive và tổng hợp qua 22 ghi danh.
3. Sau khi build Backend, chạy [kiểm thử Chrome](../../frontend/tests/learner-dashboard.browser.mjs) riêng từ `frontend/` với hai biến opt-in ở bước 2 và Chrome cài sẵn. Dùng `node --env-file=../backend/.env.test-db tests/learner-dashboard.browser.mjs /path/to/playwright-core/index.mjs` với đường dẫn Playwright Core cục bộ. Script kiểm tra URL, database và role trước khi ghi, mở Express trên loopback, tạo fixture riêng và dọn theo ID sau khi chạy. Chỉ mô phỏng độ trễ và HTTP 403 trong ca thử lại. Có thể đặt `DASHBOARD_SCREENSHOTS` trỏ đến thư mục ngoài repo để lưu ảnh fixture.
4. Khi kiểm tra thủ công, đăng nhập STUDENT hoặc vào không gian học tập của INSTRUCTOR. Mở `/app`, dùng Tab và Enter vào bài gợi ý, hoàn thành bài, quay lại và đối chiếu tiến độ với `/app/enrollments`. Thử hoàn tác và xác nhận hoạt động tương ứng biến mất. Chỉ đánh dấu bài hoặc ghi danh trên dữ liệu test. Khi quyền bị thu hồi, kiểm tra cả URL cũ và màn hình tổng quan.

**Kết quả local ngày 15/12/2026.** Working tree `feature/learner-dashboard-core` trên `976c489`, Node 24.23.0, npm 11.21.3, PostgreSQL 17.12 và Chrome headless 158.0.8127.108.

| Kiểm tra | Kết quả |
|---|---|
| Backend `npm run check` | PASS 226 test, 45 SKIPPED do DB opt-in. Prisma validate, format, lint, typecheck và build đạt. |
| PostgreSQL test chạy riêng | PASS 3 Account và 42 Course, gồm 4 ca Dashboard. Với 22 ghi danh, khóa đang học nằm ngoài trang đầu vẫn được chọn. Tiến độ gắn sai khóa không được tính. |
| Frontend `npm run check` | PASS 288 test, gồm 7 ca Dashboard. Format, lint, typecheck và build đạt. Vite cảnh báo chunk JS 620,67 kB sau minify. |
| Chrome với Express và PostgreSQL test | PASS 7 kịch bản con. Ở 320×568, 390×844, 768×1024, 1280×720 và 1440×900, trang không tràn ngang, Tab có viền focus, Enter mở đúng bài còn thiếu giữa hai bài đã xong, Back trở về Dashboard. Lọc 7/30 ngày cho 3/5 hoạt động. Hai ca còn lại kiểm hoàn thành, loading, lỗi 403 giả lập, thử lại khi khóa đã tạm ẩn và người dùng mới ghi danh trên mobile. |

Đối chiếu chỉ đọc trước và sau đợt kiểm thử tự động ở Development cho cùng số lượng 3 Course, 23 Chapter, 92 Lesson, 5 Enrollment và 1 LessonProgress. Các thao tác ghi thử chỉ diễn ra trên DB test. Phạm vi trình duyệt giới hạn ở Chrome headless với các kích thước nêu trên. Chưa đánh giá WCAG toàn diện.

### Kiểm tra kết nối khi Vite và Express chạy khác cổng

Bài kiểm thử Chrome ở trên phục vụ Frontend và API cùng origin. Khi dùng [hai terminal Git Bash](../../frontend/README.md#khởi-động-local-bằng-git-bash), kiểm tra riêng `localhost` và `127.0.0.1`. Trên từng host, xác nhận preflight đăng nhập trả 204 và `Access-Control-Allow-Origin` đúng origin của trang. Với tài khoản test, đăng nhập rồi tải lại `/app`. Kiểm tra POST refresh và GET overview đều trả 200. Không chuyển hostname giữa phiên.

**Kiểm tra bổ sung ngày 15/12/2026.** Trước khi sửa, origin `http://127.0.0.1:5173` nhận 403 khi preflight. Sau khi sửa cấu hình local, cả hai origin nhận 204 trên API cổng 3000 và origin ngoài danh sách vẫn nhận 403. Trên Chrome với Vite và Express tách cổng, dùng PostgreSQL test, cả hai hostname đều PASS đăng nhập, mở Dashboard, F5 khôi phục phiên và vào bài gợi ý. Frontend `npm run check` PASS 293 test, gồm 5 [ca chọn hostname](../../frontend/src/lib/api/api-client.test.ts) mới. Không tạo phiên trên Development trong lần kiểm tra này.

**Nghiệm thu và đối chiếu trước PR.** Team Leader xác nhận 6/6 tiêu chí Dashboard Core PASS. Khi rà soát phát hành, giao dịch `READ ONLY` trên Development ghi nhận 3 Course, 23 Chapter, 92 Lesson, 5 Enrollment và 0 LessonProgress. Báo cáo Foundation ghi 3 LessonProgress, các lần đo trong đợt triển khai Dashboard ghi 1. Nguyên nhân chênh lệch **INCONCLUSIVE**. [Luồng hoàn tác hiện có](../../backend/src/modules/course/course-enrollment.service.ts) xóa dấu hoàn thành, nhưng không có lịch sử đủ để xác nhận thao tác nào đã xảy ra. [Truy vấn Dashboard](../../backend/src/modules/course/learning-overview.ts) chỉ đọc. Không có bằng chứng thay đổi này gây mất dữ liệu. Không ghi hoặc khôi phục dữ liệu Development trong đợt rà soát.

## Learning Path Core

Đối chiếu [#19 · CORE-07](https://github.com/anyl-mely/brainspace/issues/19) và [#20 · CORE-08](https://github.com/anyl-mely/brainspace/issues/20) trên `feature/learning-path-core`, working tree từ `e945a31` (PR #59), ngày 15/12/2026. Phạm vi PATH-01/03/04/05, BR-02/09/10/12. Bằng chứng lịch sử này chưa bao gồm [PATH-02 và T06](#ai-learning-path).

### Chạy lại trên PostgreSQL test đã cấu hình

Từ thư mục gốc trong Git Bash, dùng Node 24.23.0, npm 11.21.3 và PostgreSQL test đã sẵn sàng. Xác nhận `backend/.env.test-db` dùng `brainspace_app` tại `127.0.0.1:5434/brainspace_test`. Suite và script trình duyệt đối chiếu cả URL, `current_database()` và `current_user` trước khi tạo fixture. Chạy mỗi nhóm độc lập, không cần migration hay seed cho tính năng này.

```bash
(cd backend && npm run check)
(cd frontend && npm run check)
(
  set -e
  cd backend
  set -a
  source .env.test-db
  set +a
  export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
  npm run test -- tests/account.integration.test.ts
  npm run test -- tests/course.integration.test.ts
  npm run test -- tests/learning-path.integration.test.ts
)
```

Sau khi build Backend, đóng máy chủ local trên cổng 3000 và 5173. [Script Chrome](../../frontend/tests/learning-path.browser.mjs) tự mở Vite và Express trên loopback. Dùng Chrome cài sẵn, thay đường dẫn mẫu bằng file `index.mjs` của Playwright Core cục bộ. Có thể đặt `PATH_SCREENSHOTS` trỏ tới thư mục ngoài repo. Script dùng tài khoản thử riêng, dọn fixture theo ID và đóng cả hai máy chủ.

```bash
cd frontend && NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1 node --env-file=../backend/.env.test-db tests/learning-path.browser.mjs /path/to/playwright-core/index.mjs
```

Để nghiệm thu thủ công, trải nghiệm sản phẩm hoặc demo, mở [hai terminal Git Bash](../../frontend/README.md#khởi-động-local-bằng-git-bash) với `backend/.env.local-db` trên Development. Dùng một hostname xuyên suốt phiên. Đăng nhập, vào **Lộ trình của tôi** và kiểm theo bảng dưới đây. Chỉ dùng `backend/.env.test-db` trên PostgreSQL cô lập cho các bài kiểm thử tự động cần DB, gồm integration và trình duyệt tự động.

### Kết quả local

| Mã | Thao tác và kỳ vọng | Kết quả |
|---|---|---|
| T04 · #19 | Tạo, xem, sửa, xóa lộ trình bằng STUDENT hoặc INSTRUCTOR. Kiểm tra biên đầu vào, phiên và quyền | PASS. Sai input 400, thiếu phiên 401, ADMIN 403 và khác owner 404. Xóa trả 204 rỗng. |
| T04 · #20 | Thêm và sửa nhiệm vụ theo ID hoặc nhãn. Dùng nhiều request tạo cùng chủ đề. Đảo thứ tự đồng thời với thêm, xóa và cập nhật | PASS. Ba nhãn tương đương cho một ID, một lần tạo 201 và hai lần dùng lại 200. Chủ đề ngoài quyền 404. ID trùng 400, sai tập 409. Dữ liệu và thứ tự duy nhất sau khi ghi đồng thời. |
| T05 · #19 | Tìm chuỗi literal, lọc trạng thái và trình độ, thử trang trống và 22 bản ghi cùng thời điểm | PASS. Phân trang 20 + 2 đúng thứ tự ID giảm dần. Giữ tiêu chí khi quay lại danh sách. |
| T05 · #20 | So sánh danh sách và chi tiết, đổi trạng thái, sắp xếp, F5, hoàn tác và xóa | PASS. 0/0 và 0/4 đạt 0%, 2/4 đạt 50%, 4/4 đạt 100%. Sau hoàn tác và xóa còn 2/3 trong API. Trình duyệt xóa một trong hai nhiệm vụ đã xong từ 2/4 và còn 1/3. |
| T23 | Kiểm tra màn hình nhỏ, form sai, hủy điều hướng, xác nhận xóa, thao tác bàn phím, trạng thái tải và thử lại | PASS. [Component với HTTP giả lập](../../frontend/src/features/learning-path/LearningPath.test.tsx) và Chrome với API thật. Tại 320 px, mô phỏng mất kết nối khi đọc danh sách, bỏ chặn rồi **Thử lại** thành công. Focus vẫn ở nút chuyển sau Enter. |

- Backend `npm run check` PASS 243 test, 51 SKIPPED do DB opt-in. Chạy riêng PostgreSQL 17.12 PASS 3 Account, 42 Course và 6 Learning Path. Frontend `npm run check` PASS 302 test, gồm 9 ca Learning Path. Vite cảnh báo chunk JS 642,00 kB sau minify.
- Chrome headless 158.0.8127.108 PASS 5/5 kích thước với Vite cổng 5173 và Express cổng 3000. Kiểm tra `127.0.0.1` tại 320×568, 768×1024 và 1440×900, `localhost` tại 390×844 và 1280×720. INSTRUCTOR dùng không gian học tập ở 768 px. Bốn kích thước còn lại dùng STUDENT. Không tràn ngang khi đo form tạo, form nhiệm vụ, chi tiết và danh sách. Chưa kiểm thử trình duyệt khác hoặc WCAG toàn diện.
- Khởi động riêng bằng Git Bash với `.env.test-db` và `src/server.ts`. Cả hai hostname trả 200 cho `/app/paths` và `/api/v1/ready`, preflight `/api/v1/learning-paths` trả 204 đúng origin, GET thiếu Bearer trả 401. Sau kiểm thử, cả hai cổng đã được giải phóng.
- Đối chiếu chỉ đọc Development trước và sau đợt kiểm thử tự động ghi nhận cùng số lượng 3 Course, 23 Chapter, 92 Lesson, 5 Enrollment, 0 LessonProgress, 1 LearningPath, 1 Topic và 7 tài khoản. Giá trị đối chiếu tập ID, role, status của người dùng không đổi. Chênh lệch LessonProgress lịch sử vẫn **INCONCLUSIVE**. Không ghi hay khôi phục Development.
- [Hồi quy Dashboard](../../frontend/tests/learner-dashboard.browser.mjs) PASS 7/7 kịch bản con trên Chrome với PostgreSQL test, gồm điều hướng bằng phím và cập nhật tiến độ khóa học sau khi thêm lối tắt.
- [CI](../../.github/workflows/ci.yml) chạy riêng suite Learning Path sau Account và Course. Đối chiếu số test thực thi trong log của job Backend trên từng PR.

**Nghiệm thu thủ công trên Development.** Team Leader xác nhận 7/7 tiêu chí PASS, không ghi nhận vấn đề. Thay đổi dữ liệu do người dùng thao tác khi nghiệm thu có thể làm số lượng bản ghi khác mốc kiểm thử tự động. Kết quả nghiệm thu và các lần chạy trên trình duyệt được ghi riêng với tổng 596 test PASS qua các lượt Backend, Frontend và ba suite PostgreSQL.

## AI Learning Path

[#28](https://github.com/anyl-mely/brainspace/issues/28) · `feature/ai-learning-path` từ `2e65268`. [Hợp đồng PATH-02](../design/API_SPECIFICATION.md#ai-learning-path) · [Giao diện](../design/UI_DESIGN.md#ai-learning-path) · [Shared AI](../architecture/AI_SERVICE.md#ai-learning-path).

| Phạm vi | Kiểm tra |
|---|---|
| AC1 · LP02 · BR-02 | [Unit](../../backend/tests/path-ai.test.ts) và [PostgreSQL](../../backend/tests/path-ai.integration.ts) kiểm biên ngày, phút, byte, consent, một lần gửi, schema, ngân sách và usage. Hủy không dispatch. ReactJS BEGINNER 30 × 120 cho 60 giờ. Số Path, Item và Topic mới đều bằng 0. |
| AC2 · LP03/04 · BR-09/10 | Sửa, sắp xếp, thêm, xóa, kiểm ngân sách. Lưu với AI OFF, kiểm quyền, Topic NFKC và rollback khi lỗi giữa lô. Hai phiên cùng khóa, GET 404 trước commit và replay không ghi đè. Đối chiếu chi tiết, danh sách và Analytics từ 0 lên 50%. |
| AC3 · LP01/05/06 · T06/T14 | OFF vẫn dùng Core. 400/401/403/404/409/413/415, 429, JSON, schema, 503 và timeout. [Frontend](../../frontend/src/features/learning-path/LearningPath.test.tsx) giữ khóa khi POST chưa rõ kết quả và GET lỗi hoặc trả 404. Chờ response và trạng thái giao diện của từng lỗi 400/409/429/401 trước khi kiểm tra sau remount. |

Dùng Node 24.23.0, npm 11.21.3, cả hai package chạy `npm run check`. Chỉ dùng `backend/.env.test-db` đã xác minh, `NODE_ENV=test`, `BRAINSPACE_RUN_DB_TESTS=1`, `brainspace_app` trên `127.0.0.1:5434/brainspace_test`, không có API key, mọi cờ AI và xác nhận free tier bằng 0. Chạy `npm run test -- tests/learning-path.integration.test.ts` trong Backend với các biến Test đã nạp. [Suite hiện hành](../../backend/tests/learning-path.integration.test.ts) gọi các ca #28 trong job DB. Toàn bộ DB chạy tuần tự với `BRAINSPACE_LONG_INDEX_TEST=1`. Không cộng trùng suite opt-in.

[Runner Chrome](../../frontend/tests/path-ai.browser.mjs) dùng Vite, Express và PostgreSQL Test. Sau khi build Backend, từ Git Bash tại thư mục bàn giao chạy `bash review.sh OFF --smoke` và `bash review.sh MOCK --matrix`. Thay bằng `--manual` để tự thao tác trong hai hồ sơ tạm. Runner yêu cầu Chrome, Node đúng phiên bản và đường dẫn Playwright Core `index.mjs`. Có thể đặt `NODE24_BIN` và `PLAYWRIGHT_CORE`. Cổng 15511 thủ công hoặc 15512 tự động, API dùng cổng động. Đóng cửa sổ A hoặc Ctrl+C để dọn tài khoản giả. Tiền tố mục tiêu `[JSON]`, `[SCHEMA]`, `[SUM]`, `[TIMEOUT]`, `[OFFLINE]`, `[RATE]` chỉ có ý nghĩa với MOCK của runner.

Kết quả local ngày 17/12/2026 trên Windows, PostgreSQL 17.12 và Chrome 159.0.8154.60. Backend 453 PASS, 360 SKIPPED theo mặc định và 360/360 PASS khi bật Test DB. Frontend 492/492 PASS, 3 lượt toàn bộ và 20 lượt hồi quy 243/243 mỗi lượt. OFF và MOCK đều qua smoke và ma trận 320×568, 390×844, 768×1024, 1280×720, 1440×900. Chưa chạy Gemini thật. Nghiệm thu thủ công LP01–LP06, review và CI từ xa còn chờ.

## Knowledge Library Core

**Ngày 15/12/2026** · Nhánh `feature/knowledge-library-smart-notes` từ `origin/main` tại `0a279ed`. Phạm vi [#21](https://github.com/anyl-mely/brainspace/issues/21) và [#22](https://github.com/anyl-mely/brainspace/issues/22). [#23](https://github.com/anyl-mely/brainspace/issues/23) tách riêng. Fixture Note chỉ kiểm tra BR-06. Không chạy AI, tạo vector hoặc kiểm thử Notes CRUD.

### Chạy lại Library

Dùng phiên bản Node/npm theo repository, Chrome và Playwright Core cục bộ. Từ thư mục gốc trong Git Bash, xác minh `backend/.env.test-db` trỏ tới `brainspace_app@127.0.0.1:5434/brainspace_test` đã sẵn sàng. Các suite đối chiếu URL, database và role. Dùng storage tạm riêng, dọn fixture theo ID sau khi chạy. Runner hiện dùng Vite trên loopback 15324 và Express trên cổng tự cấp. Thay đường dẫn mẫu bằng file `index.mjs` thực tế. Đặt `LIBRARY_SCREENSHOTS` tới thư mục ngoài repo nếu cần ảnh.

```bash
(cd backend && npm run check)
(cd frontend && npm run check)
(
  set -e
  cd backend
  set -a
  source .env.test-db
  set +a
  export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
  for suite in account course learning-path library; do
    npm run test -- "tests/$suite.integration.test.ts"
  done
)
(
  cd frontend
  NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1 node --env-file=../backend/.env.test-db tests/library.browser.mjs /path/to/playwright-core/index.mjs
)
```

### Đối chiếu tiêu chí và kết quả local

| AC | Thử nghiệm và kết quả |
|---|---|
| #21 AC1 · T09 | PASS phần upload. TXT UTF-8 đúng 10 MiB được nhận, vượt 1 byte trả 413. Loại tệp rỗng, chỉ khoảng trắng, sai encoding, giả MIME, sai chữ ký, PDF hỏng và multipart sai. Fixture cây trang 100/101, thêm [PDF có văn bản](../../spikes/rag-provider/fixtures/documents/react-fundamentals.pdf). Phát hiện scan và READY thuộc #24–25, NOT RUN. |
| #21 AC2 · T09/T23 | PASS. Upload thật trả 201 UPLOADED. Kiểm tra metadata không lộ key, private storage tạm, UI thông báo riêng tư, trạng thái đang tải và giữ file khi lỗi. Tải lại PDF/TXT so byte với bản gốc. |
| #21 AC3 · T10 | PASS. Thiếu phiên 401, ADMIN 403, chặn lượt upload thứ ba 429. Mô phỏng lỗi storage, metadata rollback và commit chưa rõ. Không xóa object có thể đã commit. |
| #22 AC1 · T10 | PASS. STUDENT và INSTRUCTOR, khác owner 404 cho xem, sửa, tải và xóa. Kiểm tra extracted text fixture ở chi tiết, grant sai, hết hạn, sau khi xóa và xóa trong khi đọc. |
| #22 AC2 · T11/T23 | PASS phần Library. Search literal, thẻ/loại/trạng thái, 22 bản ghi trùng giờ chia trang 20 + 2 theo ID giảm. Tạo thẻ đồng thời NFKC trả một 201 và hai 409. Đổi tên, gán, gỡ, xóa thẻ giữ tài liệu. Kiểm tra cache đổi tài khoản và quay lại đúng bộ lọc. |
| #22 AC3 · T22 | PASS phần BR-06. DELETING chặn xem/sửa/tải trước cleanup. Lỗi storage dùng lại hàm quét, lỗi DB sau khi xóa file dùng lại DELETE. Xác minh mất object/chunk, citation mất nguồn, giữ Note, Quiz và attempt, Deck và card, Conversation và nội dung Message. Hỏi Tutor sau xóa NOT RUN. #25 cần lọc owner/READY trước retrieval, #27 cần chặn citation không hợp lệ khi đọc và ghi. |

- Node 26.11.1, npm 11.20.0 trên Windows, khác pin 24.23.0 và 11.21.3. Backend PASS 249, SKIPPED 58 DB theo mặc định. PostgreSQL 17.12 chạy opt-in riêng PASS 3 Account, 42 Course, 6 Learning Path và 7 Library. Lần thử DB đầu bị chặn khi Docker Desktop dừng. Sau khi khởi động đúng container có sẵn, kiểm tra lại định danh rồi chạy thành công. Không migrate hoặc seed.
- Frontend PASS 308, gồm 6 test Library. Vite cảnh báo chunk JS 667,74 kB sau minify. Kiểm tra [advisory PDF.js](https://github.com/advisories/GHSA-wgrm-67xf-hhpq) và [Busboy](https://github.com/fastify/busboy/security/advisories), pin `pdfjs-dist@6.5.438` và `@fastify/busboy@3.2.7`. Backend `npm audit --omit=dev` báo 0 lỗ hổng trong lần chạy này.
- T23 với Chrome headless 158.0.8127.108, Vite 5173, Express 3000 và storage tạm PASS 5/5. Kiểm tra ở 320×568, 390×844, 768×1024, 1280×720 và 1440×900. INSTRUCTOR ở 768 px, các kích thước khác dùng STUDENT. Kiểm kéo thả TXT, picker PDF, điều hướng bàn phím, cảnh báo chưa lưu, xác nhận xóa, không tràn ngang, lỗi đọc danh sách và thử lại ở 320 px. Đã sửa kiểm tra MIME khi TXT có charset và chạy lại so byte. Lưu 20 ảnh danh sách, upload, chi tiết và thẻ ngoài Git. Chưa đánh giá WCAG đầy đủ.
- Hồi quy [Dashboard](../../frontend/tests/learner-dashboard.browser.mjs) PASS 7/7 sau khi giữ thứ tự Tab từ Khóa học của tôi. [Learning Path](../../frontend/tests/learning-path.browser.mjs) PASS 5/5. Smoke `src/server.ts` với DB test cho cả localhost và 127.0.0.1 trả ready 200, preflight 204, GET Documents/Tags thiếu phiên 401, origin ngoài allowlist 403. Cổng 3000 và 5173 đã giải phóng.
- Trước nghiệm thu thủ công, đối chiếu READ ONLY Development ở đầu và cuối đợt kiểm thử tự động cho kết quả trùng khớp với 3 Course, 23 Chapter, 92 Lesson, 5 Enrollment, 0 LessonProgress, 7 User, 2 LearningPath, 2 LearningPathItem, 2 Topic. Document, DocumentChunk, DocumentTag, Tag và Note đều 0. Thư mục uploads vẫn có một tệp 13.942 byte. Đây là so sánh số lượng và dung lượng. Không ghi Development.
- Tổng cộng 615 PASS qua các lượt Backend, Frontend và bốn suite PostgreSQL. Kết quả trình duyệt, nghiệm thu thủ công và kiểm tra bổ sung được ghi riêng.
- Kiểm tra bổ sung trước khi tạo PR trên DB test và storage tạm PASS. Grant có hiệu lực 60 giây. Dùng phiên khác cùng tài khoản hoặc đổi tài liệu trả 404. Thu hồi phiên trong lúc đọc tệp và thử lại đều trả 401. Hai yêu cầu DELETE chồng nhau trả 204, chặn đọc và sửa khi DELETING, giữ tài liệu còn lại.
- Team Leader xác nhận [nghiệm thu thủ công trên Development](../../IMPLEMENTATION_GUIDE.md#nghiệm-thu-knowledge-library-core) 7/7 PASS, không ghi nhận vấn đề. Dữ liệu sau nghiệm thu có thể khác mốc trước đó.
- [CI](../../.github/workflows/ci.yml) chạy suite Library sau Learning Path. Kiểm tra log job Backend trên từng PR để xác nhận cả bốn suite thực sự chạy trên PostgreSQL.

## Document Processing Core

[#24](https://github.com/anyl-mely/brainspace/issues/24) · LIB-06 · Windows, Node 24.23.0, npm 11.21.3, PostgreSQL 17.12. Ngày 15/12/2026 trên working tree `feature/document-processing-core`, base `bfe6968`. [API và mã lỗi](../design/API_SPECIFICATION.md#document-processing-core) · [DB và ranh giới #25](../design/DATABASE_DESIGN.md#document-processing-core).

Dùng Git Bash từ gốc repo. Xác minh URL và danh tính DB trước khi chạy. Chỉ dùng `backend/.env.test-db` với `127.0.0.1:5434/brainspace_test`. Migration dùng `brainspace_migrator`, suite và Chrome dùng `brainspace_app`. Chỉ chạy deploy khi được phép và đã kiểm tra migration còn thiếu. Các lệnh dưới giả định [migration #24](../../backend/prisma/migrations/20261215_document_processing/migration.sql) đã có. Bảy suite PostgreSQL chạy riêng và được bỏ qua trong lượt mặc định. Runner Chrome dùng storage tạm, worker giới hạn theo owner fixture, cổng 15324 và cổng API tự cấp. Không yêu cầu khóa AI.

```bash
(cd backend && npm run check && npm audit)
(cd frontend && npm run check && npm audit)
(
  set -e
  cd backend
  node --env-file=.env.test-db node_modules/prisma/build/index.js migrate status
  node --env-file=.env.test-db node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
  export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
  for suite in account course learning-path library document-processing ai notes; do
    node --env-file=.env.test-db node_modules/vitest/vitest.mjs run "tests/$suite.integration.test.ts" --reporter=verbose
  done
)
(cd frontend && NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1 node --env-file=../backend/.env.test-db tests/library.browser.mjs /path/to/playwright-core/index.mjs)
```

| Phạm vi | Kết quả local |
|---|---|
| Migration test | PASS 10/10. Đối chiếu checksum, CHECK không âm, index và `prisma migrate diff` không có sai lệch. Không cần chạy lại migration. |
| Backend | PASS 327, SKIPPED 102 test DB trong lượt mặc định. [9 test #24](../../backend/tests/document-processing.test.ts) kiểm UTF-8, scan, trang trống, PDF hỏng và fixture yêu cầu mật khẩu, giới hạn file/trang/text/chunk/byte, overlap, UTF-16 và ID UUIDv8. |
| PostgreSQL · T09/T10/T22 | PASS 7/7 [Library](../../backend/tests/library.integration.test.ts) và 12/12 [Document Processing](../../backend/tests/document-processing.integration.test.ts). Hai worker tranh một dòng, bỏ qua khóa, xử lý tài liệu khác, timeout khi đọc, sửa metadata, khởi động lại worker, mốc loại trừ tài liệu cũ, recovery 21 lease qua ba lượt 20/1/0, kết quả đến muộn, dừng nhận việc, xóa giữa lúc đọc, DELETING, giữ tài nguyên liên kết và không có chunk mồ côi. Kiểm 401/403/404/409, retry đồng thời, giới hạn lượt và giữ file gốc. |
| Hồi quy PostgreSQL | PASS 102/102 gồm Account 3, Course 42, Learning Path 6, Library 7, Document Processing 12, AI 24, Notes 8. Các ca Library và Document Processing ở trên đã nằm trong tổng này. |
| Embedding giả | PASS trong suite DB. Adapter chỉ trong test trả lỗi, thiếu vector hoặc đủ vector 768 chiều. Hai trường hợp đầu FAILED, retry giữ nguyên chunk. Chỉ bộ đủ mới lưu vector giả và chuyển READY. Không có nhánh READY trong worker thật. |
| Frontend | PASS 327, gồm [9 test Library](../../frontend/src/features/library/Library.test.tsx). Kiểm nhãn, dừng polling, lỗi scan, nút bận, hết lượt, không tự gửi lại, cache và render text. Vite cảnh báo JS 680,82 kB sau minify. |
| Chrome · T23 | PASS 5/5 với Chrome headless 158.0.8127.108, Vite, Express, PostgreSQL và trích xuất PDF/TXT thật. 320×568, 390×844, 768×1024, 1280×720, 1440×900. Sau upload, giữ tạm bước đọc để quan sát PROCESSING rồi mô phỏng lỗi storage và ngắt mạng ở POST retry đầu. Tải xuống khi FAILED và đối chiếu từng byte với tệp gốc. Dùng Enter thử lại, xác nhận 202, nội dung sau reload, không đọc chi tiết thêm trong 3,3 giây chờ lập chỉ mục và không tràn ngang. |
| Dependency | PASS `npm audit` ở Backend và Frontend, mỗi bên báo 0 lỗ hổng. Dùng lại PDF.js. |
| Nghiệm thu Development | Team Leader xác nhận 8/8 PASS. Lần migration được phê duyệt trước đó đã đạt 10/10, dữ liệu gốc của 31 bảng nghiệp vụ và private storage khớp SHA-256 tại thời điểm đối chiếu. Backup đọc được, chưa thử restore. Không chạy hồi quy trên Development. |
| Ngoài lượt chạy local | NOT RUN Gemini live smoke, đo token bằng provider hoặc tokenizer, embedding thật, retrieval, trình duyệt khác và đánh giá WCAG toàn diện. Xem kết quả CI theo SHA của PR. |

## Embedding và retrieval

[#25](https://github.com/anyl-mely/brainspace/issues/25) · Dev A phụ trách nội bộ. Ngày 15/12/2026, working tree `feature/embedding-retrieval-core` từ `origin/main` tại `51cdb1f` sau PR #64. Windows, Node 24.23.0, npm 11.21.3, PostgreSQL 17.12, pgvector 0.8.7. Đã đối chiếu URL, `current_database()`, `current_user`, extension và cột lease trước khi chạy. Không thay đổi schema hoặc chạy migration. Chỉ ghi fixture trên Test, dọn theo ID. Giữ nguyên Development.

### Danh mục thay đổi #25

Sau F-01–F-03 có 33 tệp so với `51cdb1f`, gồm 27 tệp đã sửa và 6 tệp mới. Thêm validator dùng chung, giữ nguyên thuật toán sinh ID và schema.

| Thư mục | Tệp và trách nhiệm |
|---|---|
| `backend/src/modules/library/` | Mới [index-source.ts](../../backend/src/modules/library/index-source.ts) kiểm chứng nguồn #24, [document-indexer.ts](../../backend/src/modules/library/document-indexer.ts), [embedding.ts](../../backend/src/modules/library/embedding.ts), [retrieval.service.ts](../../backend/src/modules/library/retrieval.service.ts). Cập nhật `chunk-document.ts`, `document-worker.ts`, `library-db.ts`, `library.routes.ts`, `library.schemas.ts`, `library.service.ts` cho giới hạn, phục hồi, khóa và API. |
| `backend/` | `.env.example`, `src/server.ts`, `src/modules/ai/index.ts`, `ai.service.ts`, `ai-usage.service.ts` cho cấu hình, vòng đời worker và kiểm quyền tại dispatch. Mới `tests/embedding.test.ts` và `tests/embedding.integration.test.ts`. |
| `frontend/` | `src/features/library/DocumentView.tsx`, `LibraryList.tsx`, `LibraryShared.tsx`, `library-data.ts`, `Library.test.tsx` cho xác nhận, trạng thái, cache và kiểm thử. Mở rộng `tests/library.browser.mjs`. |
| CI và tài liệu | `.github/workflows/ci.yml`, README gốc, Backend, Frontend, `docs/architecture/AI_SERVICE.md`, `docs/design/{API_SPECIFICATION,DATABASE_DESIGN,UI_DESIGN}.md`, `docs/development/{MODULE_STATUS,TESTING_GUIDE}.md`. |

### Chạy lại bằng Git Bash

Từ gốc repo với dependencies đã cài, Chrome và Playwright Core 1.66.0 cục bộ. Đặt `PLAYWRIGHT_CORE` bằng đường dẫn tới `playwright-core/index.mjs`. Dùng DB test đã có schema #24 và #26. Chạy trong shell mới, không nạp URL Development. Giữ hai cờ AI mặc định bằng 0, không cần key.

```bash
set -euo pipefail
git status -sb
git rev-parse HEAD origin/main
unset DATABASE_URL MIGRATION_DATABASE_URL BRAINSPACE_RUN_DB_TESTS
export AI_DOCUMENT_INDEXING_ENABLED=0 AI_GEMINI_FREE_TIER_CONFIRMED=0 AI_API_KEY=''
export BRAINSPACE_LONG_INDEX_TEST=0
node -v
npm -v
(cd backend && npm run check && npm audit)
(cd frontend && VITE_API_BASE_URL=http://localhost:3000/api/v1 npm run check && npm audit)
(
  export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
  cd backend
  node --env-file=.env.test-db --input-type=module <<'NODE'
import assert from 'node:assert/strict'
import pg from 'pg'
const u = new URL(process.env.DATABASE_URL)
assert.ok(['postgres:', 'postgresql:'].includes(u.protocol))
assert.deepEqual([u.host,u.username,u.pathname,u.search,u.hash],
  ['127.0.0.1:5434','brainspace_app','/brainspace_test','',''])
const client = new pg.Client({connectionString:u.href})
await client.connect()
try {
  const {rows} = await client.query("SELECT current_database() AS db, current_user AS role, extversion FROM pg_extension WHERE extname='vector'")
  assert.equal(rows[0]?.db,'brainspace_test')
  assert.equal(rows[0]?.role,'brainspace_app')
  assert.ok(rows[0]?.extversion)
  console.log(rows[0])
} finally { await client.end() }
NODE
  node --env-file=.env.test-db node_modules/vitest/vitest.mjs run --no-file-parallelism tests/*.integration.test.ts
  cd ../frontend
  node --env-file=../backend/.env.test-db tests/library.browser.mjs "${PLAYWRIGHT_CORE:?Thiếu đường dẫn Playwright Core}"
)
git diff --check
```

[Runner Chrome](../../frontend/tests/library.browser.mjs) khởi động Vite trên loopback 15324 và Express cổng tự cấp, dùng storage tạm, xác thực thật và provider giả qua #26. Có thể đặt `LIBRARY_SCREENSHOTS` ngoài repo. Tự động kiểm cả hai cấu hình. Khi AI tắt, đọc và tải tệp vẫn hoạt động. Khi bật mock, hủy xác nhận không phát request AI, chấp nhận trả 202, hiện đang lập chỉ mục và chỉ hiện READY sau GET. Hai viewport còn thử provider lỗi, retry rồi xác nhận lại. Không bật mock ở server Development. Cả năm viewport đều nhấn đúp xác nhận, giữ batch đầu, tải lại giữa job, kiểm chỉ có một POST và đủ số lần gọi theo số chunk. Đợi runner kết thúc để đóng Chrome, Vite, Express, xóa storage tạm và dọn bản ghi theo ID fixture. Không chạy server Development cho các bước này.

Ca dài chỉ chạy khi bật riêng `BRAINSPACE_LONG_INDEX_TEST=1`. Sau khi xác minh kết nối như trên, có thể chạy ngay sau 13 suite trong cùng subshell, trước khi chuyển từ `backend` sang `frontend`.

```bash
BRAINSPACE_LONG_INDEX_TEST=1 node --env-file=.env.test-db node_modules/vitest/vitest.mjs run \
  tests/embedding.integration.test.ts -t 'renews 25 PostgreSQL'
```

### Kết quả local

Kết quả trước R-01 gồm **806 test PASS** (330 Backend, 331 Frontend và 145 DB, kể cả ca dài chạy riêng). Chrome 5/5 viewport tính riêng.

| Phạm vi | Kỳ vọng và kết quả |
|---|---|
| Backend và Frontend | PASS `npm run check` cả hai. Backend 330 PASS, 145 DB SKIPPED ở lượt mặc định. Frontend 331 PASS gồm 13 Library. Vite cảnh báo JS 683,87 kB sau minify vượt 500 kB. `npm audit` từng ứng dụng báo 0 lỗ hổng. |
| [PostgreSQL](../../backend/tests/embedding.integration.test.ts) | PASS 144, SKIPPED 1 ca dài khi chạy 8 suite DB, gồm Account 3, Course 42, Learning Path 6, Library 7, Document Processing 12, Embedding 42, AI 24, Notes 8. [CI](../../.github/workflows/ci.yml) đã thêm suite Embedding. Ca dài chạy riêng PASS. GitHub Actions trên PR mới NOT RUN. |
| Lập chỉ mục | PASS 401/403/404, thiếu xác nhận, bản cũ, AI tắt, mốc thời gian, 202 khi provider đang chờ, hai client tranh claim, hai chỗ và 429, 100 đoạn/25 batch, từ chối 101, UUIDv4, cập nhật lease, thu hồi phiên, thay đoạn, thiếu vector, lỗi giữa chừng, float32, đủ ba lượt, dừng worker và phục hồi lease. Mô phỏng restart bằng lease hết hạn và worker thứ hai. |
| T12 · retrieval | PASS với [PDF tổng hợp](../../spikes/rag-provider/fixtures/documents/react-fundamentals.pdf), trích xuất thật, vector giả và cosine SQL thật. Lấy được đoạn useEffect trang 3 cùng ID và offset khớp văn bản. TXT cho page null. Kiểm tie, giới hạn 1–5, mặc định 3, JSON tối đa 12.288 byte. |
| T13 · retrieval | PASS trên vector kiểm soát. Fixture phù hợp từ 0,75, nhiễu 0,65 và đối hướng. Ngưỡng 0,70 trả no-context cho fixture yếu. Văn bản chứa chỉ dẫn được trả nguyên dưới dạng dữ liệu. Chưa kiểm chống prompt injection ở generation. |
| T22 · BR-06 | PASS chặn khác owner, index thiếu hoặc sai metadata, DELETING, xóa trước dispatch và trong lúc gọi provider. Chặn kết quả muộn, xóa các đoạn và giữ Note. Suite Library kiểm thêm mất liên kết, citation và tài nguyên liên quan. |
| Chrome 158.0.8127.108 | PASS 5/5 ở 320×568, 390×844, 768×1024, 1280×720, 1440×900. Không tràn ngang, không có lỗi JavaScript quan sát được. Bao gồm CRUD, quyền riêng tư, tải lại trạng thái và polling. |
| Giới hạn | Gemini live smoke và đánh giá semantic NOT RUN, BLOCKED chờ Team Leader duyệt tier và dữ liệu. Không bật billing. Tutor E2E, generation, chất lượng câu trả lời và citation đầu cuối NOT RUN. |

### Hồi quy sau review F-01, F-02, F-03

Các ca được lưu trong [integration #25](../../backend/tests/embedding.integration.test.ts) và [Library](../../frontend/src/features/library/Library.test.tsx). Lần chạy tập trung trước sửa có 15 ca Backend và 2 ca UI thất bại. Ca mất đoạn giữa đã bị chặn ở bản cũ. Kết quả sau sửa bên dưới dùng PostgreSQL thật và provider giả.

| Ca | Trước sửa | Kết quả sau sửa |
|---|---|---|
| F-01 | B nhận 202 rồi FAILED khi A giữ đủ hai chỗ của user | A trả 429 khi đầy cục bộ. B nhận 202 ba lần, mỗi lần GET báo `indexingBusy=true`, PROCESSING, lease NULL, attempt 1, không phát sinh log hoặc dispatch cho tài liệu thứ ba. Có chỗ và xác nhận mới thì READY ở lượt 1. Hết chỗ từ batch hai, timeout và lỗi provider giữ FAILED. |
| F-02 | PDF thiếu trang từng READY. Metadata trang 99, segment 88, offset 4000–9000 của chuỗi dài 9 và mất đoạn cuối từng trả context | Claim trả 409 `INDEX_SOURCE_INVALID`, không lưu vector. Nguồn READY không hợp lệ trả 409 `INDEX_NOT_READY` trước khi gửi câu hỏi, kể cả lỗi ngoài top-K. Kiểm ID, nội dung cùng độ dài, segment cuối, thay đổi giữa các batch và trước khi trả kết quả. Kiểm PDF trang 1 và 3, dòng trống, tiếng Việt, emoji, overlap, TXT, 100 đoạn và giới hạn JSON bằng dữ liệu sinh từ #24. |
| F-03 | Gửi lại body thiếu phiên bản sau retry và sửa tiêu đề từng nhận 202 | Thiếu hoặc sai timestamp trả 400, bản cũ 409. GET và xác nhận đúng phiên bản mới trả 202. Nếu dữ liệu thay trong khi mở hộp thoại, phải xác nhận lại. |
| Lease | Ca dài tách khỏi CI | Đã chạy riêng trong 193,53 giây kể cả thiết lập suite. 100 đoạn, 25 batch giữ 7,6 giây mỗi batch, 25 lease khác nhau, client thứ hai không thu hồi nhầm. Đủ 100 vector và 25 usage SUCCESS, READY ở lượt đầu. |
| Dispatch | Khoảng trống giữa PostgreSQL và HTTP | Revoke hoặc DELETING trước dispatch cho 0 lần gửi, usage FAILED và `dispatchedAt=null`. DELETING giữa commit và transport cho phép một batch đã được duyệt tới mock, không ghi vector hoặc gửi batch tiếp. |

### Nghiệm thu thủ công trước R-01

Ngày 16/12/2026, Team Leader xác nhận **28/28 PASS** trên `brainspace_test` với PostgreSQL và pgvector thật. Phiên OFF tắt AI. Phiên MOCK dùng provider giả qua Shared AI Service #26.

| Nhóm | Kết quả | Bằng chứng |
|---|---|---|
| MA-01–09 · OFF | 9/9 PASS | TXT có 1 chunk, 0 vector và không gọi `/index`. Xóa trả 204, dọn cả bản gốc và chunk. |
| MA-10–21 · MOCK | 12/12 PASS | Hủy xác nhận không gửi dữ liệu. Nhấn đúp và F5 chỉ tạo 1 POST `/index` trả 202, 1 job, 2 batch. PDF READY với 6/6 vector ở lượt 1. Danh sách và chi tiết đồng bộ. Xóa trả 204 và dọn thành công. |
| MA-22–28 · MOCK | 7/7 PASS | TXT ở FAILED giữ 1 chunk, 0 vector, vẫn tải và mở được bản gốc. Retry chuyển sang chờ ở lượt 2, không tự gửi. Xác nhận mới đưa tài liệu về READY với 1/1 vector, giữ nguyên kết quả và số lượt sau F5. |

Tổng phiên MOCK có 3 POST `/index`, 3 job được nhận và 4 batch. Cả hai phiên đã dọn dữ liệu thử, storage và cache tạm, đồng thời đóng server.

### Kiểm chứng tự động sau khi sửa R-01

Trước khi sửa, hai ca nhận việc với chunk chỉ có khoảng trắng hoặc chứa 4.096 byte thô đều trả 400 `VALIDATION_ERROR` dù người dùng đã xác nhận đúng phiên bản. Sau khi [kiểm toàn bộ nguồn](../../backend/src/modules/library/index-source.ts) trước khi định dạng đầu vào, cả 10 ca tập trung đều PASS (trước sửa có 8 PASS và 2 FAIL).

- [Integration](../../backend/tests/embedding.integration.test.ts) kiểm 409 `INDEX_SOURCE_INVALID` khi nhận việc. Tài liệu và chunk không đổi, lease vẫn NULL, giữ nguyên lượt, không có vector, lượt dùng AI mới hoặc lần gửi tới provider. Fixture READY riêng trả 409 `INDEX_NOT_READY` trước khi gửi câu hỏi. Nguồn hợp lệ nhưng ít liên quan trả `no-context`.
- Body thiếu xác nhận, thiếu timestamp hoặc sai định dạng vẫn trả 400 `VALIDATION_ERROR`. Phiên bản cũ trả 409 `INDEX_NOT_AVAILABLE`. [Library](../../frontend/src/features/library/Library.test.tsx) báo văn bản và đoạn trích không khớp khi nhận `INDEX_SOURCE_INVALID` và giữ thao tác tải bản gốc.
- #24 giới hạn 420 code point, tối đa 1.680 byte UTF-8 mỗi chunk. Đoạn lưu sẵn có 4.096 byte là nguồn hỏng. [Unit test formatter](../../backend/tests/embedding.test.ts) kiểm riêng chuỗi sau khi thêm tiền tố, chấp nhận 4.096 byte và từ chối 4.097 byte.

Ngày 16/12/2026, hồi quy local sau R-01 đạt **812 test PASS**. Các ca chạy tập trung đã nằm trong tổng này.

| Phạm vi | Kết quả sau R-01 |
|---|---|
| Backend · `npm run check` | 331 PASS, 149 ca DB bỏ qua ở bước mặc định. |
| Frontend · `npm run check` | 332 PASS, gồm 14 ca Library. Vite cảnh báo bundle JS 683,87 kB sau minify. |
| PostgreSQL 17.12 và pgvector 0.8.7 | 148 PASS trên 8 suite, gồm Account 3, Course 42, Learning Path 6, Library 7, Document Processing 12, Embedding 46, AI 24 và Notes 8. Chỉ ca dài bị bỏ qua. |
| Lease · `BRAINSPACE_LONG_INDEX_TEST=1` | Chạy riêng 1 PASS trong 194,14 giây. 100 chunk, 25 batch, 25 lease khác nhau, đủ 100 vector và READY ở lượt 1. |

Sau khi dọn fixture, số bản ghi trên các bảng ứng dụng trở về mốc ban đầu, ngoại trừ 11 sự kiện chuyển bài được giữ theo thiết kế của suite Course. Lượt này không chạy lại Chrome hoặc 28 ca nghiệm thu thủ công.

AI tắt mặc định. Server Development không có chế độ mock. Ca dài chỉ dùng fixture Test. Gemini live chưa chạy, ngưỡng cosine 0,70 mới kiểm với mock. T12/T13/T22 chỉ được kiểm trong phạm vi retrieval. Tutor E2E chưa chạy.

Xem [API](../design/API_SPECIFICATION.md#lập-chỉ-mục-ai), [transaction và recovery](../design/DATABASE_DESIGN.md#lập-chỉ-mục-và-truy-xuất), [hợp đồng #26 và bàn giao #27/#29/#30](../architecture/AI_SERVICE.md#embedding-và-retrieval) và [UI](../design/UI_DESIGN.md#knowledge-library-core).

## Gia sư AI

[Issue #27](https://github.com/anyl-mely/brainspace/issues/27) · [API](../design/API_SPECIFICATION.md#gia-sư-ai) · [Trình duyệt](../../frontend/tests/tutor.browser.mjs) · [Kiểm tra nguồn và quota](../architecture/AI_SERVICE.md#gia-sư-ai). Từ `018b6b8` sau PR #65 trên `feature/ai-tutor-core`, Windows, Node 24.23.0, npm 11.21.3, pgvector 0.8.7. Không migration. Chỉ ghi fixture riêng trên Test sau khi kiểm tra URL và truy vấn danh tính DB, role, extension. Không dùng khóa thật.

### Chạy lại #27 trong Git Bash

Dùng dependencies đã cài, schema Test sẵn có và Chrome local. Đặt `PLAYWRIGHT_CORE` trỏ tới `index.mjs` cục bộ. Từ gốc repo, làm theo [bước xác minh URL, database và role của #25](#chạy-lại-bằng-git-bash) trước các suite DB. CI chạy riêng [suite Tutor](../../backend/tests/tutor.integration.test.ts) như Embedding. Vitest bỏ qua các suite này trong lượt mặc định.

```bash
set -euo pipefail
unset DATABASE_URL MIGRATION_DATABASE_URL BRAINSPACE_RUN_DB_TESTS
export AI_TUTOR_ENABLED=0 AI_DOCUMENT_INDEXING_ENABLED=0 AI_GEMINI_FREE_TIER_CONFIRMED=0 AI_API_KEY=''
(cd backend && npm run check && npm audit)
(cd frontend && VITE_API_BASE_URL=http://localhost:3000/api/v1 npm run check && npm audit)
export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
(cd backend && node --env-file=.env.test-db node_modules/vitest/vitest.mjs run --no-file-parallelism .integration.test.ts)
cd frontend
node --env-file=../backend/.env.test-db tests/tutor.browser.mjs "${PLAYWRIGHT_CORE:?Thiếu Playwright Core}"
```

Thêm đối số cuối `OFF` hoặc `MOCK` để mở phiên nghiệm thu tương tác. Có thể thêm `--smoke` sau tên chế độ để kiểm tra khởi động headless. Runner khóa vào Test, tự đăng nhập tài khoản tạm, tải PDF React của repo, trích xuất và lập chỉ mục bằng provider giả qua #26. Vite dùng `127.0.0.1:15427`, API dùng cổng loopback tự cấp. OFF chỉ tắt Tutor, vẫn cho tạo hội thoại và đọc. MOCK trả lời theo fixture, câu hỏi chứa “ngoài phạm vi” cho no-context. Đặt tiêu đề, tạo hội thoại, hỏi “useEffect dùng để làm gì?”, mở trang 3 và tải lại. Đóng cửa sổ thử nghiệm hoặc nhấn Ctrl+C trong phiên chờ để runner dừng và dọn tài khoản, usage, tài liệu, hội thoại và storage riêng. Tùy chọn `TUTOR_SCREENSHOTS` trỏ tới thư mục ảnh ngoài repo cho lượt tự động.

### Bằng chứng local #27 trước review

Ngày 16/12/2026, `npm run check` PASS cả Backend (333 PASS, 176 SKIPPED vì opt-in DB) và Frontend (339 PASS, Vite cảnh báo chunk trên 500 kB). `npm audit` không báo lỗ hổng ở cả hai. Trên `brainspace_app@127.0.0.1:5434/brainspace_test`, chín suite DB PASS 175 ca, SKIPPED một ca dài. Trong đó 27 ca Tutor. Ca gia hạn 25 lease chạy riêng với `BRAINSPACE_LONG_INDEX_TEST=1` PASS sau hơn 180 giây. Các lần chạy lại sau sửa không cộng dồn.

Chrome 159 với Vite, Express, auth thật, PostgreSQL Test và provider giả qua #26 PASS 5/5 ở 320×568, 390×844, 768×1024, 1280×720 và 1440×900. Ca 390×844 còn đổi tài khoản và thử truy cập hội thoại cũ. Smoke khởi động riêng OFF và MOCK trong Git Bash PASS. Gemini live, đánh giá ngữ nghĩa thực và GitHub Actions NOT RUN. Nghiệm thu thủ công của Team Leader PENDING.

| Phạm vi | Kết quả |
|---|---|
| AC-01 | [Kiểm tra cờ và DTO](../../backend/tests/tutor.test.ts), [HTTP và PostgreSQL](../../backend/tests/tutor.integration.test.ts) kiểm STUDENT/INSTRUCTOR, ADMIN, sai owner, thu hồi phiên, READY, AI tắt, metadata, đổi tên, tìm kiếm, phân trang với cursor, thứ tự hai tab và cascade. |
| T12 | PDF tổng hợp đi từ upload qua #24 và #25 đến câu hỏi useEffect. Quote khớp đoạn lưu thật ở trang 3, mở lại qua API và Chrome sau reload. TXT có Unicode, emoji và page null. Mẫu giải thích, ví dụ và tóm tắt có giới hạn phạm vi. |
| T13 | Kiểm payload, chỉ dẫn chèn dưới dạng dữ liệu, no-context bỏ qua generation, insufficient sau dispatch, ID ngoài context, quote cuối sai, thừa hoặc thiếu trường, URL nội bộ. [UI](../../frontend/src/features/tutor/Tutor.test.tsx) hiển thị chuỗi HTML như văn bản. |
| T14 | Hai instance cùng key chỉ gọi một lượt, cả khi thiếu context. Kiểm hai chỗ đồng thời, 20 generation mỗi ngày UTC, tranh lượt cuối ở [#26](../../backend/tests/ai.integration.test.ts), timeout, 502/503, số dispatch và tin lưu. Chrome kiểm hủy, nhấn đúp, thử lại chủ động và ngắt phản hồi sau commit. UI không phát lại POST khi 401. |
| T22 | Kiểm trước và sau hai dispatch, thay đổi chunk, thu hồi phiên, xóa hội thoại, cleanup lỗi khi DELETING, xóa con trỏ giải thích, SET NULL. Chrome kiểm mất nguồn từ tab khác, F5, ẩn quote và khóa gửi. |

### Hồi quy F-01 và F-02

Ngày 16/12/2026, chạy lại theo nhóm lệnh Git Bash ở trên tại `018b6b8` với thay đổi #27 trong working tree. Dùng provider giả qua #26. Giữ nguyên API, schema, hạn mức và cấu hình AI mặc định.

- **F-01**. [Kiểm thử giao diện](../../frontend/src/features/tutor/Tutor.test.tsx) giữ lượt gửi khi mất kết nối hoặc nhận `CONFLICT`. Kiểm tra thêm phản hồi sai định dạng, lỗi 500, lần đọc đầu lỗi rồi lịch sử trống, câu hỏi trùng nội dung và biên nhận trên trang cũ. Chỉ đúng ID tin USER mới xác nhận lượt chưa rõ kết quả. Kiểm tra hủy và xác nhận bỏ theo dõi, gửi lại chủ động sau lỗi xác định, quay lại hội thoại trước khi có 201, đổi người dùng và mất nguồn.
- [Chrome](../../frontend/tests/tutor.browser.mjs) giữ generation trước khi ghi tin nhắn, ngắt phản hồi phía trình duyệt, kiểm tra lịch sử và thử gửi nhiều lần rồi tải lại trang. Khi nhả yêu cầu, lịch sử tăng đúng một cặp tin. Có một `EMBED` và một `GENERATE_STRUCTURED` đã dispatch cùng khóa. Vẫn kiểm riêng mất phản hồi sau commit, hủy xác nhận và nhấn đúp.
- **F-02**. [Kiểm thử schema](../../backend/tests/tutor.test.ts) chặn nhãn nguồn và số trang tự viết trong lời giải tiếng Việt hoặc tiếng Anh. [Kiểm thử PostgreSQL](../../backend/tests/tutor.integration.test.ts) dùng đúng S1 và quote PDF trang 3. Cả bốn lời giải có nguồn hoặc trang giả trả 502 `AI_INVALID_RESPONSE`, generation có `dispatchedAt` và trạng thái `FAILED`, không ghi tin nhắn. Lời giải chứa React 19, 2 bước và `items[0]` lưu đúng trang 3. Bộ lọc chỉ kiểm dấu hiệu trích dẫn tường minh, không xác minh được tính đúng đắn về ngữ nghĩa.

| Nhóm | Kết quả chạy lại |
|---|---|
| `npm run check` | Backend 354 PASS, 177 SKIPPED do DB opt-in. Frontend 347 PASS. Build thành công, Vite cảnh báo chunk trên 500 kB. |
| PostgreSQL Test | 9 suite, 176 PASS gồm 28 ca Tutor. Một ca dài SKIPPED trong lượt thường, chạy riêng với `BRAINSPACE_LONG_INDEX_TEST=1` PASS trong khoảng 193 giây. |
| Chrome 159 | PASS 5/5 ở 320×568, 390×844, 768×1024, 1280×720 và 1440×900. `review.sh OFF --smoke` và `review.sh MOCK --smoke` đều PASS ở 1280×720. |
| `npm audit` | Cả hai gói báo 0 lỗ hổng. |

Không cộng dồn các lần chạy lại. Gemini live và kiểm tra ngữ nghĩa với model thật NOT RUN theo phạm vi Test. GitHub Actions NOT RUN. Nghiệm thu thủ công của Team Leader PENDING.

## Shared AI Service

[Issue #26](https://github.com/anyl-mely/brainspace/issues/26) · AI-03 trong kế hoạch M3. Đọc [contract và chính sách quyền riêng tư](../architecture/AI_SERVICE.md) trước khi tích hợp. Các bài kiểm thử dùng provider giả hoặc SDK Gemini với HTTP giả, key fixture và nội dung tổng hợp. Không cần API key thật.

Chạy từ `backend/` bằng Node 24.23.0 và npm 11.21.3 với dependencies đã cài. Dùng Git Bash cho nhóm lệnh sau. File local `.env.test-db` phải trỏ đến DB test đã sẵn sàng. Không dùng cấu hình Development.

```bash
npm run check
npm run test -- tests/ai.test.ts
NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1 node --env-file=.env.test-db node_modules/vitest/vitest.mjs run tests/ai.integration.test.ts
npm audit
```

[Suite DB](../../backend/tests/ai.integration.test.ts) kiểm URL và kiểm tra `current_database()`, `current_user` trên hai Prisma client trước khi tạo fixture. Chỉ chấp nhận `brainspace_app@127.0.0.1:5434/brainspace_test`. Dọn usage và user theo ID của lần chạy, session được xóa theo FK. [CI](../../.github/workflows/ci.yml) chạy riêng `BRAINSPACE_RUN_DB_TESTS=1 npm run test -- tests/ai.integration.test.ts` sau Library với biến môi trường test đã nạp. Xem log job Backend để đối chiếu số test đã chạy.

| Tiêu chí | Cách nghiệm thu và kết quả mong đợi |
|---|---|
| AC1 · adapter và quota | [Unit](../../backend/tests/ai.test.ts) kiểm payload SDK, model, định dạng, số vector, dimension, giới hạn input và token. PostgreSQL cho 20 lượt hỗn hợp, chặn lượt 21. Hai pool tranh lượt cuối, một lệnh giữ PENDING khi provider chưa trả lời, lệnh kia bị 429. Kiểm riêng user, operation, UTC, concurrency và requestKey. |
| AC2 · T14 | Kiểm 429, timeout 504, lỗi provider, 401/403, token có hoặc thiếu, FAILED khi hỏng output, hết hạn PENDING và từ chối kết quả muộn. Không retry, không lộ dữ liệu qua log hoặc lỗi. |
| AC3 · T06 và T15 ở tầng dùng chung | Schema strict, JSON hỏng, trường lạ hoặc sai giới hạn phải bị loại. Kiểm factory cùng SDK, HTTP giả và DB thật. T06 và T15 ở tầng nghiệp vụ Learning Path và Quiz nằm ngoài #26. Smoke provider thật và review privacy cho sản phẩm còn chờ. |

### Quota Policy v1.0 và migration

Trước khi chạy suite, xác nhận [migration bổ sung](../../backend/prisma/migrations/20261215_ai_usage_dispatch/migration.sql) đã áp dụng trên `brainspace_test`. Tách role migrator khỏi app. Dùng `brainspace_migrator` tại `127.0.0.1:5434/brainspace_test` để kiểm schema. Đối chiếu URL, `current_database()`, `current_user` và danh sách migration trước mọi thao tác ghi. Với Git Bash và `.env.test-db` đã xác minh, kiểm trạng thái và drift bằng các lệnh sau.

```bash
node --env-file=.env.test-db node_modules/prisma/build/index.js migrate status
node --env-file=.env.test-db node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema=prisma/schema.prisma --exit-code
```

Khi kiểm đường nâng cấp trên DB test cô lập có 8 migration cũ, tạo ba fixture usage PENDING, FAILED, SUCCESS dưới user thử nghiệm riêng. Lưu các trường ban đầu trong bộ nhớ. Chỉ chạy `prisma migrate deploy` sau khi xác nhận duy nhất migration AI-03 còn chờ và có quyền trên DB đó. Kiểm lại từng trường cũ, `dispatched_at IS NULL` cho cả ba, index theo user, operation, dispatchedAt và drift bằng 0. Dọn fixture đúng ID. Không chạy lại migration trên DB đã cập nhật. CI dựng DB mới từ đầu trước khi chạy các suite.

| Trường hợp | Kiểm chứng trong [suite PostgreSQL](../../backend/tests/ai.integration.test.ts) |
|---|---|
| 1–2 · Trước dispatch | Hai reservation cùng chờ lượt cuối. Lỗi input, config, chuẩn bị nội bộ, thu hồi phiên và hết hạn trước gửi không tạo dispatch. Hàng đã đặt chỗ được giải phóng với timestamp NULL. |
| 3–6 · Sau dispatch | Thành công, timeout, provider error và output sai đều ghi một timestamp. Không hoàn lượt khi FAILED, không retry và không ghi thành công giả. |
| 7–9 · UTC và quota | Dùng hai phía mốc 00:00 UTC, gồm bản ghi tạo hôm trước và gửi hôm sau. Hai pool cùng qua bước đặt chỗ rồi tranh lượt 20. Chỉ một transport được gọi. Kiểm HTTP 429 và `AI_QUOTA_EXCEEDED` qua Express trong test. |
| 10–11 · Concurrency và embedding | Hai request giữ hai chỗ, chặn request thứ ba. Embedding ghi usage riêng. Generation vẫn đủ 20 lượt và người dùng khác có quota độc lập. |
| 12–15 · Recovery và idempotency | Giả lập thời gian quá hạn bằng timestamp fixture. Chạy hai worker recovery cho cả hai loại PENDING, kiểm chỉ một worker cập nhật và giữ nguyên timestamp. Kiểm trùng key, trùng dispatch và completion đồng thời với recovery. Chỉ một trạng thái cuối được ghi. |

[Chính sách đã duyệt](../architecture/AI_SERVICE.md#quota-policy-v10) tính từ lúc Backend bàn giao yêu cầu cho transport. Timestamp không xác nhận provider đã xử lý thành công. Kiểm 120 giây từ lúc giữ chỗ trước dispatch và từ lúc dispatch đối với request đã gửi. Timeout provider là 30 giây. Unit test dùng đồng hồ giả, một số test DB inject timeout ngắn cho mock.

### Kết quả local của AI-03

Windows, 15/12/2026, working tree `feature/shared-ai-service-core` trên `bef2406`, Node 24.23.0, npm 11.21.3, PostgreSQL 17.12. Trước Policy v1.0, suite AI có 43 unit và 8 integration. So với mốc đó, tăng 7 unit và 16 integration.

- PASS kiểm tra drift trước và sau migration trên `brainspace_test`. Tám migration cũ khớp checksum. Chỉ áp dụng `20261215_ai_usage_dispatch`, giữ nguyên cả ba fixture lịch sử, dọn fixture theo ID. Prisma báo 9 migration đã đồng bộ. Không migrate Development.
- PASS `npm run check` Backend gồm Prisma validate, format, lint, typecheck, 299 test và build. Trong đó có 50 unit AI. 82 test PostgreSQL SKIPPED theo mặc định.
- PASS opt-in trên PostgreSQL với 24 AI, 3 Account, 42 Course, 6 Learning Path và 7 Library. Tổng cộng 381 test Backend riêng biệt, gồm 74 test AI và 307 test ngoài AI. Có thể chạy lại 5 suite theo thứ tự bằng `NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1 node --env-file=.env.test-db node_modules/vitest/vitest.mjs run --no-file-parallelism tests/*.integration.test.ts`.
- PASS `npm audit` Backend với 0 lỗ hổng được báo ở thời điểm chạy. SDK kéo theo `node-domexception` đã deprecated.
- GitHub Actions trên branch, Frontend và Gemini live NOT RUN. Không đổi UI hoặc REST contract. Không dùng API key thật, không kích hoạt billing. Smoke lịch sử của spike #8 không chứng minh kết quả cho #26.

**Nghiệm thu bổ sung sau phê duyệt.** Dev B review [provider interface](../../backend/src/modules/ai/ai-provider.ts) và quy ước định dạng. Sau khi xác minh tier và quyền xử lý dữ liệu, dùng môi trường smoke cô lập đã được phép, key ngoài Git và fixture tổng hợp. Kiểm ba hàm qua factory với phiên thử nghiệm, đối chiếu model/version, độ trễ, schema, dimension 768, token nếu có và trạng thái usage. Chỉ ghi bằng chứng đã khử thông tin riêng. Không dùng tài liệu người dùng hoặc ghi usage vào Development.

### Đối chiếu Gemini trên Development

Ngày 16/12/2026, `fix/gemini-live-generation` từ `3f6306f`, giờ UTC+7. Dùng hội thoại và PDF React tổng hợp đã lập chỉ mục. Đã đối chiếu tệp với fixture trong repo, không lập chỉ mục lại. Chỉ đối chiếu DB ở chế độ đọc. Mỗi lượt bên dưới có một query EMBED thành công cùng khóa với generation và generation đã dispatch.

| Giờ dispatch | Phản hồi UI | Generation | Tin USER khớp biên nhận |
|---|---|---|---|
| 11:43:13 | 503 theo báo cáo ban đầu | FAILED, không có tokenCount, khoảng 0,51 giây | 0 |
| 12:01:42 | 502 AI_INVALID_RESPONSE khi tái hiện một lần qua UI | FAILED, tổng 584 token, khoảng 2,90 giây | 0 |
| 12:04:22 | Team Leader xác nhận thành công trên UI | SUCCESS, tổng 561 token, khoảng 2,05 giây | 1 |
| 12:09:25 | Lần đầu hỏi về State và useState, UI báo lỗi | FAILED, tổng 599 token, khoảng 4,28 giây | 0 |
| 12:09:41 | Team Leader chủ động bấm Thử lại | SUCCESS, tổng 570 token, khoảng 4,09 giây | 1 |
| 13:21:24 | Lượt hỏi gộp thành công | SUCCESS, tổng 788 token, khoảng 5,19 giây | 1 |
| 13:22:01 | UI báo dịch vụ tạm thời không xử lý được yêu cầu | FAILED, không có tokenCount, khoảng 0,50 giây | 0 |
| 13:39:35 | API trả 201 | SUCCESS, tổng 611 token, khoảng 1,23 giây | 1 |
| 13:39:53 | API trả 502 `AI_INVALID_RESPONSE` | FAILED, tổng 452 token, khoảng 4,92 giây | 0 |

Đối chiếu các lượt trong bảng bằng khóa dùng chung giữa hai operation và biên nhận UUIDv8. Lượt useEffect thành công có một cặp tin và hai nguồn trang 3. Lượt State thành công có một cặp tin và hai nguồn trang 2. Ở mỗi lượt, hai quote khớp nguyên văn với hai chunk riêng của PDF. Lượt lỗi không lưu câu hỏi, nên việc ghép lần đầu với lần thử lại dựa vào thời điểm và báo cáo UI.

Tiến trình khởi động lúc 12:00:53, không tự nạp lại. Bốn lượt từ 12:01 đến 12:09 dùng cùng chỉ dẫn, schema, SDK và model. Không có sự kiện `gemini_upstream_failure` trong các lượt này. [Shared AI Service](../../backend/src/modules/ai/ai.service.ts) chỉ gán tổng token sau khi SDK trả kết quả. Hai lượt FAILED có token trong khoảng này đã bị loại khi kiểm tra đầu ra, tương ứng nhánh 502. Khi ấy chưa có log phân biệt candidate, metadata, JSON, schema và quy tắc citation. Chưa đủ bằng chứng kết luận sai quote hoặc một điều kiện cụ thể.

Lượt 503 ban đầu xảy ra trước khi có chẩn đoán upstream. Lượt 13:22 đã chạy bản có chẩn đoán nhưng không còn log của tiến trình đó. Cả hai lượt đều thiếu bằng chứng về mã HTTP và lý do từ Google. Lượt thành công xác nhận khả năng xử lý schema hiện có. Không quy kết thành công cho việc sửa schema, thay model hoặc bật billing.

**Lượt 13:39 đã xác minh.** Bộ ghi tạm ngoài repo ghép từng POST với trạng thái HTTP upstream và sự kiện Backend. Cả hai lượt đều nhận HTTP 200 từ Gemini cho EMBED và GENERATE. Lượt thứ hai ghi `ai_response_rejected` lúc 13:39:57.918 với `stage=ZOD`, `code=custom`, `check=QUOTE`. Ít nhất một quote không xuất hiện nguyên văn trong đoạn ứng với `sourceId` theo [quy tắc Tutor](../../backend/src/modules/tutor/answer.ts). Backend từ chối toàn bộ phản hồi, không lưu cặp tin nhắn. Generation đã dispatch vẫn tính vào hạn mức. Log không chứa nội dung để xác định ký tự nào khác biệt. Kết quả này chỉ áp dụng cho lượt đã ghi nhận.

[Giao diện](../../frontend/src/features/tutor/TutorChat.tsx) phân biệt phản hồi không xác minh được, dịch vụ không sẵn sàng và timeout. Lỗi xác định giữ nháp, giải thích thử lại có thể tính thêm hạn mức. [Kiểm thử](../../frontend/src/features/tutor/Tutor.test.tsx) xác minh 401, 429, 502, 503, 504 đều không tự gửi lại. Lượt chưa rõ kết quả tiếp tục đối chiếu biên nhận.

Kiểm thử tự động dùng HTTP giả với [SDK đã ghim](../../backend/tests/ai.test.ts) và [Tutor trên PostgreSQL Test](../../backend/tests/tutor.integration.test.ts). Đã đối chiếu body HTTP của fixture 1, 2 và 3 nguồn khớp từng byte với bản gốc. `npm run check` Backend đạt 368 PASS, 178 SKIPPED theo opt-in. 9 suite PostgreSQL đạt 177 PASS, gồm 29 Tutor, 24 AI và 46 Embedding. Ca dài gia hạn lease SKIPPED trong lượt thường, chạy riêng PASS trong khoảng 195 giây. Xem [ý nghĩa của log](../architecture/AI_SERVICE.md#chẩn-đoán-lỗi-gemini).

`npm run check` Frontend đạt 350 PASS, Vite cảnh báo chunk trên 500 kB. [Chrome 159](../../frontend/tests/tutor.browser.mjs) với provider giả đạt 5/5 kích thước. Smoke OFF và MOCK đều PASS. GitHub Actions NOT RUN.

**Kiểm tra lại sau lượt 13:39.** Node 24.23.0, Vitest `run --maxWorkers=3` đạt 368 PASS và 178 SKIPPED ở Backend, 350 PASS ở Frontend. Chạy riêng `tests/ai.integration.test.ts` và `tests/tutor.integration.test.ts` với `--no-file-parallelism` trên PostgreSQL Test có pgvector 0.8.7 đạt 53 PASS. Ca PDF dùng HTTP giả xác nhận quote sai trả 502, ghi `QUOTE`, usage FAILED, không lưu tin nhắn. Quote đúng trả 201 và trích dẫn trang 3. Chạy lại `OFF --smoke` và `MOCK --smoke` đều PASS ở 1280×720. Không chạy lại ma trận 5 kích thước hoặc gửi thêm yêu cầu Gemini.

## Thẻ ghi nhớ

[#30](https://github.com/anyl-mely/brainspace/issues/30) · AI-07 · [API](../design/API_SPECIFICATION.md#thẻ-ghi-nhớ) · [Bản nháp và giới hạn](../architecture/AI_SERVICE.md#tạo-thẻ-ghi-nhớ). Ngày 16/12/2026, Windows, nhánh `feature/flashcard-core` trên `4459886`, Node 24.23.0, npm 11.21.3, PostgreSQL Test với pgvector 0.8.7. Không migration, seed hoặc reset. Chỉ ghi và dọn fixture Test riêng theo ID.

| Tiêu chí | Kết quả thực tế |
|---|---|
| AC1 · CRUD, BR-10, BR-12 | PASS. [Unit](../../backend/tests/flashcard.test.ts) và [PostgreSQL](../../backend/tests/flashcard.integration.test.ts) kiểm bộ trống, thêm thẻ thứ 51, tìm kiếm, phân trang, quyền hai owner, ADMIN, thu hồi phiên, trùng khóa trên hai instance, dùng chung Topic với #20 và rollback chủ đề khi thẻ cuối sai quyền. Sửa giữ dueAt và review, xóa theo FK. |
| AC2 · BR-08 | PASS với mock. 1 và 50 thẻ qua 1 và 10 lượt. Chưa có bộ, thẻ hay chủ đề trước confirm. Thiếu consent, sai snapshot, trùng mặt trước giữa hai nhóm, sai nguồn, thiếu thẻ, quota, timeout, hủy và lỗi giữa chừng không trả thành công một phần. Không tự gửi lại. |
| AC3 · UI, BR-06 | PASS. [Frontend](../../frontend/src/features/flashcard/Flashcard.test.tsx) kiểm hủy trước gửi, sửa nháp, mất phản hồi, khóa thao tác, giữ nháp khi lưu lỗi, ẩn nguồn cũ. [Chrome](../../frontend/tests/flashcard.browser.mjs) kiểm tạo, sửa, xóa, tải lại, xóa tài liệu từ tab khác vẫn giữ thẻ và đổi tài khoản ở 390 px. |
| T18 | FLASH-01 PASS. Xem [kết quả bổ sung #33](#ôn-tập-thẻ-ghi-nhớ) cho FLASH-02/03. Dữ liệu phân tích theo Topic PENDING #34. |

**Chạy lại** từ gốc repo trong Git Bash với dependencies đã cài và `PLAYWRIGHT_CORE` trỏ đến `index.mjs` của Playwright Core. Làm theo [bước kiểm tra DB Test](#chạy-lại-bằng-git-bash) trước khi bật opt-in. [CI](../../.github/workflows/ci.yml) chạy suite Flashcards riêng. Hai Prisma client trong suite và browser runner đều xác minh URL, database, role và extension trước khi ghi.

```bash
set -eu
unset DATABASE_URL MIGRATION_DATABASE_URL BRAINSPACE_RUN_DB_TESTS
export AI_TUTOR_ENABLED=0 AI_DOCUMENT_INDEXING_ENABLED=0 AI_FLASHCARD_GENERATION_ENABLED=0
export AI_GEMINI_FREE_TIER_CONFIRMED=0 AI_API_KEY='' GEMINI_API_KEY='' GOOGLE_API_KEY=''
(cd backend && npm run check && npm audit)
(cd frontend && VITE_API_BASE_URL=http://localhost:3000/api/v1 npm run check && npm audit)
export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
(cd backend && node --env-file=.env.test-db node_modules/vitest/vitest.mjs run --no-file-parallelism .integration.test.ts)
(cd backend && BRAINSPACE_LONG_INDEX_TEST=1 node --env-file=.env.test-db node_modules/vitest/vitest.mjs run tests/embedding.integration.test.ts -t 'renews 25 PostgreSQL leases')
cd frontend
for mode in OFF MOCK; do
  node --env-file=../backend/.env.test-db tests/flashcard.browser.mjs "${PLAYWRIGHT_CORE:?Thiếu Playwright Core}" "$mode" --smoke
done
node --env-file=../backend/.env.test-db tests/flashcard.browser.mjs "$PLAYWRIGHT_CORE" MOCK --matrix
```

Bỏ `--smoke` để mở phiên nghiệm thu tương tác OFF hoặc MOCK tại `127.0.0.1:15430`. Các lượt tự động `--smoke` và `--matrix` dùng cổng riêng `15431` và cần chạy lần lượt. API dùng cổng loopback tự cấp. Runner tạo tài khoản tạm, tải PDF React tổng hợp và lập chỉ mục bằng provider giả qua Shared AI. OFF tắt generation. MOCK trả thẻ mẫu để kiểm tra thao tác. Đóng cửa sổ Chrome hoặc nhấn Ctrl+C trong lúc chờ để dọn fixture.

- Backend `npm run check` PASS 383, SKIPPED 207 theo opt-in. Chạy 10 suite PostgreSQL trên `brainspace_app@127.0.0.1:5434/brainspace_test` đạt 206 PASS, 1 SKIPPED. Ca dài gia hạn 25 lease chạy riêng PASS trong 193,30 giây. Frontend `npm run check` PASS 358, build cảnh báo chunk trên 500 kB. Tổng 948 test Vitest riêng biệt, gồm 15 unit Backend, 29 integration và 8 Frontend dành cho #30. Hai lệnh `npm audit` không báo lỗ hổng.
- Chrome 159.0.8154.59 PASS 5/5 ở 320×568, 390×844, 768×1024, 1280×720 và 1440×900. OFF và MOCK smoke PASS ở 1280×720. Gemini live và GitHub Actions NOT RUN. Chưa đánh giá độ chính xác ngữ nghĩa của model thật. Nghiệm thu thủ công và review độc lập PENDING.

**Hồi quy F-01 sau review #30 (16/12/2026)**

- Trước sửa, 6 ca mới trong [Flashcard.test.tsx](../../frontend/src/features/flashcard/Flashcard.test.tsx) tái hiện mất khóa sau GET rỗng và POST bị từ chối. Sau sửa, cả 15 ca Flashcard PASS, gồm 429 cho cả tạo bộ và thêm thẻ, 400, 404, hai lỗi 409 liên quan đến nguồn và lỗi GET 503. Kiểm tra thêm trường hợp tải lại, bị từ chối liên tiếp và gửi lại thành công với cùng khóa.
- [Chrome MOCK](../../frontend/tests/flashcard.browser.mjs) PASS 5/5 kích thước. Ở 390×844, runner giữ POST đầu, mô phỏng mất phản hồi và trả 429 cho lần gửi lại sau GET rỗng. Sau khi tải lại trang, runner chuyển POST đầu tới API Test rồi đối chiếu bằng GET. Hai lần gửi từ UI dùng cùng khóa. PostgreSQL Test tăng đúng một bộ và một thẻ trong hai kịch bản tương ứng.
- `npm run check` PASS ở Frontend (365 test, cảnh báo chunk trên 500 kB) và Backend (383 PASS, 207 SKIPPED theo opt-in). Chạy riêng [suite PostgreSQL Flashcard](../../backend/tests/flashcard.integration.test.ts) đạt 29/29. Smoke OFF và MOCK PASS. Không gọi Gemini thật.

### Giao diện chi tiết bộ thẻ sau F-01

Ngày 16/12/2026, cùng môi trường Windows và PostgreSQL Test nêu trên. Frontend `npm run check` PASS 368/368, gồm 18 ca [Flashcard](../../frontend/src/features/flashcard/Flashcard.test.tsx). Build còn cảnh báo chunk trên 500 kB. Chạy riêng hai suite Flashcard Backend đạt 44/44 (15 unit, 29 integration). [Chrome](../../frontend/tests/flashcard.browser.mjs) OFF và MOCK `--smoke` PASS. MOCK `--matrix` PASS 5/5.

| Phạm vi | Bằng chứng kiểm thử |
|---|---|
| Cả 5 kích thước | Mặc định chỉ có câu hỏi, đáp án vắng khỏi DOM và ảnh chụp cây trợ năng. Lật hai chiều, độc lập từng thẻ, Enter, Space, focus, tải lại, mở đúng tài liệu, mất nguồn từ tab khác. Kiểm tra CRUD, hai trường trong bản nháp và trình sửa, hủy và xác nhận xóa. |
| 320×568 và 390×844 | Chạm vào nội dung để lật thẻ. Tại 320 px, bật giảm chuyển động và kiểm tra nội dung Unicode, emoji ở giới hạn 500/2.000 đơn vị UTF-16, chủ đề dài 150, không tràn ngang. Tại 390 px, chạy lại F-01 cho cả bộ và thẻ, sau đó đổi tài khoản và kiểm tra quyền. |
| 768×1024 | Tạo bộ thủ công 21 thẻ, lật thẻ đầu, chuyển trang, lật thẻ 21 rồi quay lại. Trang đầu hiện lại câu hỏi. |
| 1280×720 và 1440×900 | Kiểm tra bằng chuột và bàn phím, bố cục hai cột, nhóm thao tác và liên kết nguồn. |

Đặt `FLASHCARD_SCREENSHOTS` thành thư mục có sẵn khi chạy `--matrix` để lưu ảnh toàn trang và ảnh theo kích thước cửa sổ. Ảnh sử dụng nội dung React tổng hợp đã chỉnh trong trình xem trước. Kiểm thử trợ năng tự động chưa bao gồm trải nghiệm thực tế với trình đọc màn hình.

## Ôn tập thẻ ghi nhớ

[#33](https://github.com/anyl-mely/brainspace/issues/33) · [Hợp đồng](../design/API_SPECIFICATION.md#ôn-tập-thẻ-ghi-nhớ) · [Lịch và khóa](../design/DATABASE_DESIGN.md#lịch-ôn-cố-định). Ngày 16/12/2026, Windows, nhánh `feature/flashcard-review` từ `68fdbe9`, Node 24.23.0, npm 11.21.3, Chrome 159.0.8154.59, PostgreSQL Test 17.12 và pgvector 0.8.7. Chỉ dùng `brainspace_app@127.0.0.1:5434/brainspace_test`. Không migration, seed, reset hoặc gọi Gemini thật.

| Kiểm tra | Kết quả local |
|---|---|
| Backend và Frontend | Hai lệnh `npm run check` PASS. Backend 387 PASS, 218 SKIPPED do opt-in DB. Frontend 386 PASS, còn cảnh báo Vite về chunk trên 500 kB. |
| PostgreSQL | 10 suite, 218 PASS, 0 SKIPPED khi bật cả ca dài gia hạn 25 lease. [Flashcard](../../backend/tests/flashcard.integration.test.ts) gồm 29 ca #30 và 11 ca #33, đã nằm trong lượt DB và trong [job CI](../../.github/workflows/ci.yml). Tổng 991 ca Vitest riêng biệt, không cộng lượt chạy lại. |
| T18 | [Unit](../../backend/tests/flashcard.test.ts) kiểm bốn thời lượng UTC. DB kiểm ghi nguyên tử, rollback khi cập nhật lịch lỗi, quyền, replay cùng khóa ở hai instance, cạnh tranh khác khóa, phiên bản tăng khi đồng hồ đứng yên, AGAIN nhiều lần, sửa giữ lịch, xóa cascade. |
| T19 | DB kiểm cả hai role học, người khác, ADMIN, phiên bị thu hồi, Topic sai owner, đúng mốc đến hạn, tương lai, thứ tự khi trùng giờ và tổng ngoài trang. [Frontend](../../frontend/src/features/flashcard/Review.test.tsx) kiểm lô 21 thẻ, phiên một thẻ, khôi phục, lỗi và đổi tài khoản. [Dashboard](../../frontend/src/features/course/LearnerHome.test.tsx) vẫn dùng được khi API due lỗi. |
| Chrome | [#33](../../frontend/tests/flashcard-review.browser.mjs) PASS 5/5 kích thước tại 320×568, 390×844, 768×1024, 1280×720 và 1440×900. Kiểm thao tác chạm, bàn phím, giảm chuyển động, cây trợ năng, tràn ngang, mất nguồn, đếm thực, lịch và lịch sử trong DB. Tại 390 px giữ POST Good của lượt lặp, ngắt phản hồi, trả 429 cho lần thử lại, mở danh sách rỗng, reload, cho POST đầu ghi 201 rồi gửi lại chính payload đó và nhận 200. Chỉ có một Good. Tại 1280 px kiểm sửa, xóa khi mất phản hồi và thu hồi phiên. |
| Hồi quy | [#30](../../frontend/tests/flashcard.browser.mjs) OFF và MOCK smoke PASS, MOCK matrix PASS 5/5 gồm F-01 và kiểm số thẻ trên tab Dashboard khi thêm/xóa. [Dashboard](../../frontend/tests/learner-dashboard.browser.mjs) PASS 7/7 ca con. Chưa nghiệm thu thủ công, kiểm trình đọc màn hình thực tế hoặc đánh giá AI live. Phân tích theo Topic thuộc #34. |

### Chạy lại và nghiệm thu R01–R06

Chạy từ gốc repo trong Git Bash với dependencies đã cài, DB Test sẵn sàng và `PLAYWRIGHT_CORE` trỏ đến `index.mjs` cục bộ. Xác minh URL, DB và role theo [bước kiểm tra DB Test](#chạy-lại-bằng-git-bash) trước khi bật opt-in. Dùng các lệnh trong [phần #30](#thẻ-ghi-nhớ) nếu cần chạy lại cả hai chế độ AI giả lập và CRUD. Đặt `FLASHCARD_REVIEW_SCREENSHOTS` thành đường dẫn tuyệt đối tới thư mục ảnh có sẵn ngoài repo khi chạy matrix.

```bash
set -eu
unset DATABASE_URL MIGRATION_DATABASE_URL BRAINSPACE_RUN_DB_TESTS NODE_ENV
export AI_TUTOR_ENABLED=0 AI_DOCUMENT_INDEXING_ENABLED=0 AI_FLASHCARD_GENERATION_ENABLED=0
export AI_GEMINI_FREE_TIER_CONFIRMED=0 AI_API_KEY='' GEMINI_API_KEY='' GOOGLE_API_KEY=''
(cd backend && npm run check)
(cd frontend && VITE_API_BASE_URL=http://localhost:3000/api/v1 npm run check)
export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
(cd backend && BRAINSPACE_LONG_INDEX_TEST=1 node --env-file=.env.test-db node_modules/vitest/vitest.mjs run --no-file-parallelism .integration.test.ts)
cd frontend
node --env-file=../backend/.env.test-db tests/learner-dashboard.browser.mjs "${PLAYWRIGHT_CORE:?Thiếu Playwright Core}"
node --env-file=../backend/.env.test-db tests/flashcard-review.browser.mjs "$PLAYWRIGHT_CORE" --matrix
node --env-file=../backend/.env.test-db tests/flashcard-review.browser.mjs "$PLAYWRIGHT_CORE" --manual
```

[Fixture dùng chung](../../frontend/tests/flashcard-fixture.mjs) kiểm URL và danh tính DB trước khi ghi. Runner #33 tự tạo và đăng nhập tài khoản Test riêng, tạo bốn thẻ rồi xóa tài liệu nguồn. Matrix dùng đồng hồ cố định riêng cho module thẻ và cổng 15432. Manual dùng giờ thực, Chrome riêng trên 127.0.0.1:15443 và cổng API tự cấp. Console đọc lịch UTC và số phút từ DB sau mỗi lượt thành công. Dùng `--smoke` thay cho `--manual` để kiểm khởi động và dọn tự động. Đóng cửa sổ Chrome hoặc nhấn Ctrl+C trong phiên manual để dọn fixture theo ID.

1. **R01** Kiểm Dashboard và danh sách đều có 3 thẻ đến hạn, bộ React có 4 thẻ. Thẻ ngày mai vắng khỏi phiên.
2. **R02** Mở Ôn tập. Kiểm mặt trước, dùng Enter hoặc Space để lật. Bốn mức chỉ xuất hiện khi xem đáp án.
3. **R03** Chọn Học lại ở thẻ đầu. Kiểm lịch 10 phút, tiến độ 0/3 và thẻ thứ hai xuất hiện. Sau R04, lật lại thẻ đầu và chọn Tốt, kiểm 4.320 phút.
4. **R04** Chọn Khó rồi Dễ cho hai thẻ tiếp theo, kiểm 1.440 và 10.080 phút. Sau khi hoàn tất thẻ đầu, kiểm 3/3 và 0 thẻ đến hạn.
5. **R05** Mở phiên fixture mới. Nhấp đúp Học lại rồi reload, còn 2 thẻ đến hạn. Dùng matrix cho ca mất phản hồi, 429, đổi tài khoản và thu hồi phiên.
6. **R06** Kiểm màn hình hẹp và rộng, quay lại quản lý, thêm và xóa thẻ, đối chiếu Dashboard. Không cần đợi nhiều ngày để xác minh lịch.

## Quiz Core

[#29](../design/API_SPECIFICATION.md#quiz-core) · AI-06, QUIZ-01/02, BR-06/07/10/12, T15. [Unit backend](../../backend/tests/quiz.test.ts), [PostgreSQL](../../backend/tests/quiz.integration.test.ts), [Vitest frontend](../../frontend/src/features/quiz/Quiz.test.tsx) và [Chrome](../../frontend/tests/quiz.browser.mjs) kiểm riêng CRUD, quyền, nguồn, consent và đối soát F-01. [CI](../../.github/workflows/ci.yml) thêm suite Quiz theo cùng opt-in với Flashcards.

Từ gốc repo trong Git Bash, dùng Node 24.23.0 và npm 11.21.3. Cần PostgreSQL Test đã có schema, pgvector và `backend/.env.test-db` cho `brainspace_app@127.0.0.1:5434/brainspace_test`. Đặt `PLAYWRIGHT_CORE` trỏ tới `index.mjs` của Playwright Core bên ngoài repo. Runner kiểm URL, DB, role và pgvector trước khi tạo tài khoản ngẫu nhiên và lập chỉ mục PDF/TXT tổng hợp qua mock. Chỉ dọn dữ liệu theo ID fixture. Đóng cửa sổ Chrome hoặc nhấn Ctrl+C để kết thúc phiên thủ công.

```bash
unset DATABASE_URL MIGRATION_DATABASE_URL BRAINSPACE_RUN_DB_TESTS NODE_ENV
export AI_API_KEY='' GEMINI_API_KEY='' GOOGLE_API_KEY='' AI_GEMINI_FREE_TIER_CONFIRMED=0
export AI_DOCUMENT_INDEXING_ENABLED=0 AI_TUTOR_ENABLED=0 AI_FLASHCARD_GENERATION_ENABLED=0 AI_QUIZ_GENERATION_ENABLED=0
(cd backend && npm run check && npm audit)
(cd frontend && VITE_API_BASE_URL=http://localhost:3000/api/v1 npm run check && npm audit)
export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
(cd backend && BRAINSPACE_LONG_INDEX_TEST=1 node --env-file=.env.test-db node_modules/vitest/vitest.mjs run --no-file-parallelism .integration.test.ts)
cd frontend
quiz_review() {
  node --env-file=../backend/.env.test-db tests/quiz.browser.mjs "${PLAYWRIGHT_CORE:?Thiếu Playwright Core}" "$@"
}
quiz_review OFF --smoke
quiz_review MOCK --matrix
for fault in malformed timeout quota stale; do
  quiz_review MOCK "--$fault" --smoke
done
```

Bỏ `--smoke` để mở Chrome tương tác ở OFF hoặc các ca lỗi MOCK. Dùng `quiz_review MOCK` cho luồng tạo thành công. UI chạy trên loopback 15429, các ca tự động và mô phỏng lỗi dùng 15439, API dùng cổng loopback động. Đặt `QUIZ_SCREENSHOTS` trỏ tới thư mục đã tạo ngoài Git để chụp ảnh. Không cần bật Gemini.

| Nhóm | Điều cần đối chiếu |
|---|---|
| Q01 | OFF vẫn tạo được bài thủ công. Xem, sửa, lọc, xóa và kiểm tra trả focus khi hủy xóa. |
| Q02 | Từ chối 0/21 câu, lựa chọn trùng sau chuẩn hóa, đáp án sai kiểu, chủ đề khác chủ sở hữu. Ép vi phạm CHECK ở hàng thứ hai trong Test và kiểm rollback. |
| Q03 | Hủy không gửi. Xác nhận 5 câu dùng 3 lượt, 20 câu dùng 10 lượt. So nguồn từ server, sửa và lưu bằng khóa khác. |
| Q04 | Lỗi schema, timeout, quota, mất nguồn, đổi snapshot và hết phiên không tạo dữ liệu dở. Xóa nguồn giữ Quiz. |
| Q05 | F-01 giữ POST đầu, GET rỗng, gửi lại cùng khóa gặp 429, reload rồi cho POST đầu commit. Kiểm đúng một bài, năm câu trên PostgreSQL và tài khoản khác không đọc được. Test thêm GET lỗi, 400/409, mất phản hồi sau commit, PATCH cạnh tranh và snapshot lịch sử. |
| Q06 | Kiểm 320×568, 390×844, 768×1024, 1280×720, 1440×900, radio bằng bàn phím, focus, nguồn, nội dung xuống dòng, lời giải chỉ xuất hiện khi mở. |

Ngày 16/12/2026 trên Windows, nhánh `feature/quiz-core` từ `6425f40`, PostgreSQL 17.12 và Chrome 159.0.8154.59. Hai lượt `npm run check` PASS. Backend 413 PASS, 260 SKIPPED theo opt-in. Chạy riêng 11 suite DB đạt 260 PASS gồm ca gia hạn 25 lease trong 192,879 giây. Frontend 408 PASS. Tổng 1.081 ca Vitest riêng biệt, gồm 26 unit backend, 42 PostgreSQL và 22 frontend cho #29. Hai lượt audit báo 0 lỗ hổng. Build frontend cảnh báo gói chính 756,15 kB sau minify.

Một lượt kiểm tra bổ sung gặp lỗi chờ xác nhận ở `Review.test.tsx:205` (#33, gửi lại sau 401). Chạy riêng suite ôn thẻ ba lần đều PASS 16/16 và chạy lại toàn bộ frontend PASS 408/408. Chưa xác định nguyên nhân. Không cộng các lần chạy lại vào tổng.

Chrome PASS cho OFF, MOCK năm viewport, bốn ca lỗi riêng và hồi quy #27, #30, #33, LearnerHome. Không migration, seed, reset hay ghi Development DB. Gemini thật, billing và GitHub Actions NOT RUN. Chất lượng ngữ nghĩa của model thật và nghiệm thu thủ công của Team Leader còn chờ. #31, #32 và Learning Analytics ngoài phạm vi.

## Smart Notes Core

[#23](https://github.com/anyl-mely/brainspace/issues/23) · [API](../design/API_SPECIFICATION.md#smart-notes-core) · [Giao diện](../design/UI_DESIGN.md#06--ghi-chú-cá-nhân) · [Schema](../../backend/prisma/schema.prisma). Dùng Node 24.23.0, npm 11.21.3. Chạy `npm run check` và `npm audit` trong cả `backend/` và `frontend/`. Trên Windows, [quy tắc LF](../../.gitattributes) cho `notes.browser.mjs` khớp Prettier.

### Chạy riêng Notes

1. Trong `backend/`, chạy `npm run test -- tests/notes.test.ts`. Trong `frontend/`, chạy `npm run test -- src/features/notes/Notes.test.tsx src/components/layout/WorkspaceNavigation.test.tsx`.
2. Kiểm tra cấu hình test cục bộ và role `brainspace_app` trên `127.0.0.1:5434/brainspace_test`. DB test cần schema hiện hành và quyền ứng dụng. #23 dùng bảng và FK hiện có. Không cần migration, seed hay reset. Dùng một phiên PowerShell riêng cho test, bắt đầu trong `backend/`.

```powershell
$env:NODE_ENV = 'test'
$env:BRAINSPACE_RUN_DB_TESTS = '1'
node --env-file=.env.test-db node_modules/vitest/vitest.mjs run tests/notes.integration.test.ts
```

3. Sau khi build Backend, trong `frontend/` với cùng hai cờ test, chạy `node --env-file=../backend/.env.test-db tests/notes.browser.mjs <đường-dẫn-đến-playwright-core/index.mjs>`. Có thể bỏ đối số cuối khi đã resolve được Playwright Core. Runner dùng Chrome cài sẵn, khởi động Vite và Express cục bộ, kiểm DB và role trước khi tạo fixture. Mặc định dùng cổng 5173 cho Vite và 3000 cho Express. Nếu đang chạy Development, đặt `$env:NOTES_UI_PORT = '15173'` và `$env:NOTES_API_PORT = '13000'` trên hai cổng trống trước khi chạy. Nó dọn tài khoản, ghi chú và tài liệu theo ID thử nghiệm. Đặt `NOTES_SCREENSHOTS` trỏ tới thư mục tạm ngoài Git nếu cần ảnh.

### Phạm vi và kết quả local

Windows 15/12/2026, `feature/smart-notes-core` từ `a742362`, PostgreSQL 17.12 và Chrome 158.0.8127.108. Kết quả tại working tree trước khi stage.

| Kiểm tra | Kết quả và phạm vi |
|---|---|
| Backend check | PASS 317, gồm 18 unit Notes về Zod, Unicode, byte UTF-8, PATCH, phân trang, owner và lỗi DB. 90 test DB SKIPPED theo mặc định. |
| PostgreSQL opt-in | PASS 8 Notes riêng với phiên thật, hai vai trò học tập, guest, ADMIN, phiên thu hồi, khác owner, phân trang, thời điểm cập nhật, liên kết, gỡ, DELETING, xóa hai chiều và tranh chấp. PASS hồi quy 3 Account, 42 Course, 6 Learning Path, 7 Library, 24 AI với transport giả. |
| Frontend check | PASS 324, gồm 16 Notes. Kiểm danh sách, lỗi và thử lại, chuyển trang, liên kết, PATCH từng trường, giữ bản nháp, xác nhận xóa, chặn điều hướng, cache theo tài khoản và vai trò. Build cảnh báo chunk trên 500 kB. |
| Chrome tự động | PASS 5/5 tại 320 × 568, 390 × 844, 768 × 1024, 1280 × 720 và 1440 × 900. Kiểm luồng đăng nhập, CRUD, liên kết và gỡ nguồn, Tab, Enter, Escape, focus hộp thoại và tràn ngang. Script, thuộc tính sự kiện và JavaScript URL không tạo nội dung thực thi trong preview. |
| Dependency | PASS `npm audit` cả hai package, 0 lỗ hổng được báo tại thời điểm chạy. |
| Nghiệm thu thủ công | Team Leader xác nhận 7/7 tiêu chí PASS cho Smart Notes Core. |
| GitHub Actions | Xem kết quả BrainSpace CI theo commit trong mục Checks của PR dành cho Issue #23. |

**Các bước kiểm tra lại.** Với dữ liệu thử, mở hai phiên khác tài khoản. Kiểm tra liên kết chỉ liệt kê tài liệu riêng, truy cập trực tiếp ghi chú khác chủ bị chặn. Thử lưu khi mạng lỗi, xem lại Markdown và thoát khi chưa lưu. Xóa tài liệu từ Library rồi mở lại ghi chú để đối chiếu tiêu đề, nội dung và trạng thái không liên kết. Khi xóa ghi chú đã liên kết, kiểm tra tài liệu vẫn mở được.

## Quiz Attempts

T16 · QUIZ-03 · BR-07 · [API](../design/API_SPECIFICATION.md#quiz-attempts) · [Dữ liệu](../design/DATABASE_DESIGN.md#quiz-attempts) · [UI](../design/UI_DESIGN.md#quiz-attempts).

| AC | Kiểm chứng | Kết quả yêu cầu |
|---|---|---|
| AC1 | AT-01–03 và AT-08–11 trong [Supertest và PostgreSQL](../../backend/tests/quiz.integration.test.ts) | Snapshot nguyên phiên bản kể cả khi sửa hoặc xóa, kiểm tra quyền và trạng thái phiên, không lộ đáp án trên mạng |
| AC2 | AT-04–07 và AT-12 cùng [unit](../../backend/tests/attempt.test.ts) | Ghi đủ câu kể cả bỏ trống, độ chính xác Float, rollback sau ghi đáp án, hai kết nối tranh chấp vẫn cùng biên nhận |
| AC3 | [Vitest](../../frontend/src/features/quiz/Attempt.test.tsx) và [Chrome](../../frontend/tests/attempt.browser.mjs) | Khóa thao tác lặp, khôi phục theo cùng mã, kiểm tra body trước nộp, bàn phím và 5 kích thước màn hình |
| AT-13 | T15, #27, #30, #33 và dashboard | Giữ nguyên các luồng cũ, dùng provider giả khi kiểm thử AI |

Chạy `npm run check` trong mỗi package với Node 24.23.0, npm 11.21.3 và VITE_API_BASE_URL như CI. Suite DB dùng lại guard T15. Các lệnh Git Bash sau yêu cầu DB Test đã chuẩn bị trên 127.0.0.1:5434, user brainspace_app, database brainspace_test, pgvector, build Backend hiện hành, Chrome và đường dẫn tuyệt đối tới playwright-core/index.mjs qua PLAYWRIGHT_CORE. Chạy từ gốc repo.

```bash
unset DATABASE_URL MIGRATION_DATABASE_URL JWT_SECRET
export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
export AI_API_KEY='' GEMINI_API_KEY='' GOOGLE_API_KEY='' AI_GEMINI_FREE_TIER_CONFIRMED=0
export AI_TUTOR_ENABLED=0 AI_DOCUMENT_INDEXING_ENABLED=0 AI_FLASHCARD_GENERATION_ENABLED=0 AI_QUIZ_GENERATION_ENABLED=0
(cd backend && node --env-file=.env.test-db node_modules/vitest/vitest.mjs run tests/quiz.integration.test.ts)
(cd frontend && node --env-file=../backend/.env.test-db tests/attempt.browser.mjs "$PLAYWRIGHT_CORE" --matrix)
```

`--smoke` chạy 1280×720, `--matrix` thêm 320×568, 390×844, 768×1024, 1440×900. Cổng tự động 15462, `--manual` dùng 15461, API loopback động. Đặt ATTEMPT_SCREENSHOTS trỏ tới thư mục ngoài Git nếu cần ảnh fixture. Đóng Chrome để dọn đúng tài khoản Test. Không dùng credential thật. T17 giao diện kết quả chi tiết và lịch sử thuộc #32.

Hồi quy bằng `npm run test -- src/features/quiz src/features/flashcard --reporter=verbose` trong frontend, 20 tiến trình riêng. Chạy toàn bộ `npm run test` ít nhất 3 lượt với worker mặc định. Kiểm soát digest và phản hồi chậm bằng promise. Đợi mount, xác thực, đăng ký listener, dispatch và trạng thái UI tương ứng từng phản hồi. Không dùng thông báo cũ để suy ra mutation mới đã hoàn tất.

## Quiz Results

T16/T17 · QUIZ-04 · [Contract](../design/API_SPECIFICATION.md#quiz-results) · [DB](../design/DATABASE_DESIGN.md#quiz-results) · [UI](../design/UI_DESIGN.md#quiz-results). #31 đã được nghiệm thu và merge qua [PR #73](https://github.com/anyl-mely/brainspace/pull/73) tại `c2fa44f`. [CI main của #31](https://github.com/anyl-mely/brainspace/actions/runs/49910413972) là bằng chứng cho base.

| Nhóm | Kiểm chứng | Kỳ vọng |
|---|---|---|
| AC1 · QR-01–04 | [Supertest](../../backend/tests/quiz.integration.test.ts) và [unit](../../backend/tests/attempt.test.ts) | Đọc đúng chủ, quyền và phiên. Trang có cùng mốc dữ liệu với tổng dù có lượt vừa nộp, thứ tự ổn định nếu trùng giờ. Chi tiết gồm cả câu không trả lời. |
| AC2 · QR-05–08 | PostgreSQL Test, 1–20 câu, kết quả lỗi, sửa câu và chủ đề, xóa tài liệu và Quiz | Chỉ lấy sai và trống, bảo toàn thứ tự, Topic, nội dung, điểm, câu trả lời và thời gian cũ. Nguồn đúng hết hoặc chưa nộp không sinh lượt. |
| AC2 · QR-09–11 | Hai ứng dụng và hai kết nối, chèn thao tác giữa đọc và khóa, lỗi sau insert, nộp đồng thời | Một khóa chỉ tạo một lượt. Chờ khóa và đọc lại nguồn. Rollback nguyên tử, lần nộp thành công đầu tiên quyết định kết quả. |
| AC3 · QR-12 | [Vitest](../../frontend/src/features/quiz/Attempt.test.tsx), [Chrome](../../frontend/tests/quiz-results.browser.mjs) và hồi quy #29, #30, #31, #33 | Kiểm tra DTO mạng, URL, phân trang, xác thực, hủy, chạm đúp, mất phản hồi, đổi tài khoản, storage bị chặn và khôi phục cùng khóa. |

Dùng môi trường, guard và lệnh hồi quy ở [T16](#quiz-attempts). Chạy từ gốc repo với Node 24, Chrome, PLAYWRIGHT_CORE và backend đã build. Không bật AI.

```bash
(cd frontend && node --env-file=../backend/.env.test-db tests/attempt.browser.mjs "$PLAYWRIGHT_CORE" --smoke --results)
(cd frontend && node --env-file=../backend/.env.test-db tests/attempt.browser.mjs "$PLAYWRIGHT_CORE" --matrix --results)
```

Chế độ `--manual --results` dùng cổng 15471, tự động dùng 15472. API loopback lấy cổng trống. R01–R06 dùng tài khoản Test riêng, chọn A, A, C và bỏ trống câu cuối để được 50%. Mở lịch sử, quay lại chi tiết, sửa rồi xóa nguồn, luyện câu 2 và 4 với B, D để đạt 100%. Đóng Chrome để dọn fixture. Ở 390 px runner bỏ phản hồi sau commit và đối soát GET. Ở 1280 px gửi lại cùng mã và kiểm tra chủ khác, phiên bị thu hồi.

Bằng chứng tự động tại nhánh #32 gồm 20 lượt độc lập của 81 test Quiz và Flashcard, ba lượt đầy đủ 433 test Frontend, smoke 1280×720 và matrix năm viewport. Từng lượt đều đạt. Bộ DB opt-in được chạy riêng với ca dài. Sau nghiệm thu, #32 đã merge qua [PR #74](https://github.com/anyl-mely/brainspace/pull/74) tại `5766874`.

## Learning Analytics

T20 · [#34](https://github.com/anyl-mely/brainspace/issues/34) · [API](../design/API_SPECIFICATION.md#learning-analytics) · [Nguồn dữ liệu](../design/DATABASE_DESIGN.md#learning-analytics) · [UI](../design/UI_DESIGN.md#learning-analytics). Phạm vi thực thi của T20 ở đây là ANA-01/04. Các ví dụ về ngưỡng và phân nhóm Topic trong bảng baseline thuộc #35. Đề xuất ôn tập thuộc #36.

| Nhóm | Phạm vi kiểm thử |
|---|---|
| BE-01–06 | [Unit](../../backend/tests/analytics.test.ts) và [PostgreSQL](../../backend/tests/analytics.integration.test.ts) kiểm empty, zero, null, các mẫu số, archive, timestamp trùng, lesson sai khóa, Topic khác chủ, xóa Quiz và lượt luyện thực, snapshot hỏng, thẻ trước, bằng và sau hạn. |
| BE-07–12 | Hai biên thời gian và sai lệch 1 ms, thời điểm tương lai, top 20, thứ tự khi trùng giờ, xóa và hoàn tác, giả mạo chủ sở hữu, phiên thiếu hoặc thu hồi, quyền lưu trong DB. Cho kết nối thứ hai ghi sau truy vấn tiến độ rồi kiểm feed vẫn phản ánh cùng snapshot. Dùng fixture 500 lộ trình và 121 lượt nộp để đo ba truy vấn. |
| FE-01–06 | [Vitest](../../frontend/src/features/analytics/Analytics.test.tsx) kiểm menu, deep link, thứ tự phản hồi bị đảo, chuyển tài khoản, dữ liệu không hợp lệ, lỗi HTTP, thời gian, link và bàn phím. [Chrome](../../frontend/tests/analytics.browser.mjs) kiểm với Express và DB Test thật. |
| BE-13 và FE-07 | Hồi quy LearnerHome, Course, Auth, Path, Quiz, Flashcard, Tutor. Giữ kiểm tra F-01 và đối soát sau khi mất phản hồi. |

Dùng Node 24.23.0, npm 11.21.3, Chrome và PLAYWRIGHT_CORE như [T16](#quiz-attempts). Cần backend đã build với #34 và DB Test có pgvector tại `127.0.0.1:5434/brainspace_test`, role `brainspace_app`. Chạy từ gốc repo bằng Git Bash.

```bash
unset DATABASE_URL MIGRATION_DATABASE_URL JWT_SECRET
export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
export AI_API_KEY='' GEMINI_API_KEY='' GOOGLE_API_KEY='' AI_GEMINI_FREE_TIER_CONFIRMED=0
export AI_DOCUMENT_INDEXING_ENABLED=0 AI_TUTOR_ENABLED=0 AI_FLASHCARD_GENERATION_ENABLED=0 AI_QUIZ_GENERATION_ENABLED=0
(cd backend && node --env-file=.env.test-db node_modules/vitest/vitest.mjs run tests/analytics.integration.test.ts tests/analytics.test.ts)
(cd frontend && node --env-file=../backend/.env.test-db tests/analytics.browser.mjs "$PLAYWRIGHT_CORE" --matrix)
```

[CI](../../.github/workflows/ci.yml) gọi riêng suite DB Analytics. Chế độ Chrome `--smoke` dùng 1280×720, `--matrix` thêm 320×568, 390×844, 768×1024 và 1440×900. Dùng cổng 15482, API loopback động. `--manual` dùng 15481. Đặt ANALYTICS_SCREENSHOTS tới thư mục ngoài Git khi muốn lưu ảnh. Chỉ dùng dữ liệu tổng hợp của lần chạy, đóng cửa sổ A để dọn fixture.

- A01 và A05 kiểm tài khoản B mới, không lẫn dữ liệu của A, đăng xuất, 401, 403 và phục hồi sau lỗi.
- A02 và A03 kiểm A có 2/10 mục, 5/10 bài khả dụng, đúng 4/5 câu đã trả lời và 3/5 thẻ đến hạn. Không suy diễn thời lượng.
- A04 và A06 kiểm 6 hoạt động trong 7 ngày, 12 trong 30 ngày với cùng đồng hồ Test, link kết quả sau khi nguồn đã xóa, bàn phím và hiển thị không tràn.

Bằng chứng local trên base `5766874` gồm 3 unit, 25 ca tích hợp và 15 test giao diện Analytics mới. Bộ lặp 127 test gồm Analytics, LearnerHome, WorkspaceNavigation, Quiz và Flashcard đạt 20/20 tiến trình độc lập. Bộ đầy đủ Frontend đạt 3/3 lượt, 448 test mỗi lượt với worker mặc định. Chrome smoke và matrix 5/5 đạt. Team Leader xác nhận A01–A06 và Main CI 3/3 sau merge [PR #75](https://github.com/anyl-mely/brainspace/pull/75) tại `4d82753`.

### Topic Analytics

T20 · [#35](https://github.com/anyl-mely/brainspace/issues/35) · ANA-02 · [API](../design/API_SPECIFICATION.md#topic-analytics) · [DB](../design/DATABASE_DESIGN.md#topic-analytics) · [Giao diện](../design/UI_DESIGN.md#topic-analytics).

| Kiểm tra | Bằng chứng |
|---|---|
| BR-09 và hợp đồng | [18 unit test](../../backend/tests/topics.test.ts) kiểm 0–5 mẫu, 59/60/79/80 trên 100 câu, trường hợp làm tròn sát ngưỡng, số nguyên an toàn, schema và tham số SQL. |
| BR-10 và integrity | [PostgreSQL Test](../../backend/tests/analytics.integration.test.ts) dùng guard và cleanup hiện có, 13 ca mới và thêm kiểm tra vào ca retry, snapshot hỏng và EXPLAIN của #34. Kiểm quyền theo owner, Topic chỉ có ở Path/thẻ, đổi nhãn, chuyển câu, xóa tài liệu và Quiz, lượt luyện, phân trang, cận UTC ±1 ms, transaction đồng thời và thu hồi phiên. CI đã gọi đúng tệp này. |
| Giao diện | [Vitest](../../frontend/src/features/analytics/Analytics.test.tsx) có 15 ca mới. Kiểm response về trễ, hủy khi unmount, đổi tài khoản, bộ lọc và phân trang độc lập, 401/403, lỗi mạng/DTO/409/429 và thử lại bằng thao tác người dùng. |
| Chrome | [Runner T20](../../frontend/tests/analytics.browser.mjs) và [fixture #35](../../frontend/tests/topic-review.mjs) chạy Chrome thật với PostgreSQL Test, API Test, AI OFF, tài khoản tách biệt và clock cố định của Test. |

Dùng môi trường Test như [#34](#learning-analytics). Từ gốc repo trong Git Bash, sau khi xác minh target DB Test, build Backend và thiết lập PLAYWRIGHT_CORE. Chỉ dùng file môi trường Test không chứa khóa AI. Dùng từng lệnh độc lập.

```bash
export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
(cd backend && node --env-file=.env.test-db node_modules/vitest/vitest.mjs run tests/topics.test.ts tests/analytics.test.ts tests/analytics.integration.test.ts)
(cd frontend && npm run test -- src/features/analytics)
(cd frontend && node --env-file=../backend/.env.test-db tests/analytics.browser.mjs "$PLAYWRIGHT_CORE" --smoke --topics)
(cd frontend && node --env-file=../backend/.env.test-db tests/analytics.browser.mjs "$PLAYWRIGHT_CORE" --matrix --topics)
```

Đổi --matrix thành --manual để nghiệm thu hai cửa sổ. Tham số --topics luôn đứng cuối. Cổng FE là 15491 cho thủ công và 15492 cho tự động, API dùng cổng loopback động. Đóng A hoặc Ctrl+C và đợi Cleanup PASS.

| Ca | Kỳ vọng |
|---|---|
| TA01 | B có React State 0/0, tỷ lệ null. Matrix kiểm cả tài khoản chưa có chủ đề. |
| TA02 | A có React State 2/5, Hooks 3/5, Components 4/5, Join 2/2, Node.js 0/0, HTTP 0/5 và CSS Grid 0/2. Đối chiếu văn bản và số mẫu. |
| TA03 | JavaScript 4/5 sau retry. Lượt 50% và 100% giữ nguyên dù nguồn đã xóa. Câu đổi chủ đề sau khi nộp không chuyển nhóm lịch sử. |
| TA04 | Hai trang, tổng 10 chủ đề. Cộng đúng / đã trả lời được 15/29 toàn bộ, 7/17 trong 7 ngày, 12/25 trong 30 ngày. Đổi kỳ về trang đầu. Hoạt động và chỉ số #34 không đổi do lọc chủ đề. |
| TA05 | B cùng tên chủ đề với A, ID và số liệu riêng. Matrix kiểm lỗi 503 mô phỏng, thử lại 200 thật và 401 sau thu hồi phiên. |
| TA06 | Kiểm bàn phím, label Unicode dài, liên kết kết quả và năm kích thước từ 320×568 đến 1440×900. |

Bằng chứng local trên base `4d82753` gồm Chrome smoke và matrix 5/5, nhóm hồi quy 228 test đạt 20/20 lượt và full Frontend 463 test đạt 3/3 lượt. Team Leader xác nhận TA01–TA06, PR #76 đã merge tại `bc41e93` và Main CI đạt 3/3.

### Review Recommendations

T21 · [#36](https://github.com/anyl-mely/brainspace/issues/36) · ANA-03 · [API](../design/API_SPECIFICATION.md#review-recommendations) · [DB](../design/DATABASE_DESIGN.md#review-recommendations) · [UI](../design/UI_DESIGN.md#review-recommendations).

| Phạm vi | Kiểm tra |
|---|---|
| Backend | [DTO và ngưỡng](../../backend/tests/recommendations.test.ts), [fixture PostgreSQL](../../backend/tests/recommendations.integration.ts) đăng ký trong [suite Analytics](../../backend/tests/analytics.integration.test.ts). Kiểm cả lịch sử ngoài top 5, lời giải bị sửa, Topic thiếu hoặc khác chủ kể cả câu bỏ trống, sai phiên, race xóa và EXPLAIN ANALYZE. |
| Frontend | [ANA-03](../../frontend/src/features/analytics/Analytics.test.tsx) kiểm thứ tự, điều hướng, giới hạn, tỷ lệ sát 60%, đổi filter và danh tính, hủy yêu cầu, lỗi độc lập và thử lại có chủ đích. |
| Chrome | [Harness](../../frontend/tests/analytics.browser.mjs) và [RR01–RR06](../../frontend/tests/recommendation-review.mjs) dùng Chrome thật, tài khoản riêng, private storage tạm và AI OFF. Đợi HTTP và UI hoàn tất, tách GET bị hủy khi StrictMode mount lại khỏi request đổi bộ lọc. |

Chạy `npm run check` từng package. Với bộ tích hợp Backend, xác minh trước `brainspace_app` trên `127.0.0.1:5434/brainspace_test` và đặt `NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1 BRAINSPACE_LONG_INDEX_TEST=1`. Chạy riêng `node --env-file=.env.test-db node_modules/vitest/vitest.mjs run --no-file-parallelism integration.test.ts` tại backend. Giữ nguyên thời gian chờ và lượt lease dài. Sau khi DB xong, chạy nhóm Frontend T20 cùng T21 độc lập 20 lần và toàn bộ Frontend 3 lần với CI=true, worker mặc định. Chạy Chrome sau các suite.

Với Backend đã build, Node 24, Chrome và Playwright Core, tại frontend dùng Git Bash và biến PLAYWRIGHT_CORE trỏ đến index.mjs. Chỉ dùng cấu hình Test đã xác minh, không kế thừa DATABASE_URL hay khóa AI khác. Cổng FE 15501 cho manual, 15502 cho tự động. API dùng cổng trống trên loopback.

```bash
NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1 node --env-file=../backend/.env.test-db tests/analytics.browser.mjs "$PLAYWRIGHT_CORE" --smoke --recommendations
```

Đổi `--smoke` thành `--matrix` cho 320, 390, 768, 1280, 1440 px hoặc `--manual` để mở hai cửa sổ A/B. Đóng A để cleanup. Các lỗi mạng giả lập và sửa FK hỏng chỉ có ở kịch bản tự động trong fixture Test tạm.

- RR01–02 kiểm A có 3/5 thẻ, HTTP 0/5 và React State 2/5. Lật thẻ và chọn Good, quay lại thấy 2 rồi 0 thẻ đến hạn sau khi hoàn thành.
- RR03 kiểm lượt gốc đã mất Quiz, xác nhận luyện lại, nộp và thấy HTTP 1/6. Mở đúng bộ thẻ và tài liệu. Khi nguồn retry trỏ sang chủ khác trong fixture lỗi, chỉ bài hiện có đúng chủ mới được chọn thay thế.
- RR04–05 kiểm lọc không đổi phạm vi, hai chủ cùng nhãn khác ID, B trống rồi chỉ có thẻ, quyền bị thu hồi, tài liệu bị xóa sau GET và 503 phục hồi bằng Thử lại. Kiểm top 5 và tổng trong PostgreSQL, UI test và Chrome với 6 chủ đề đồng hạng của B.
- RR06 kiểm phím Enter, tiêu đề Unicode dài, không tràn chiều ngang và không tạo giao dịch học trước khi xác nhận. Hồi quy T20 và các luồng đích riêng.

## Instructor Application

AUTH-07 dùng Node 24.23.0, npm 11.21.3, PostgreSQL 17 và vector. [Workflow](../../.github/workflows/ci.yml) đưa [suite #79](../../backend/tests/instructor-application.integration.test.ts) vào bước DB opt-in. Không dùng cấu hình mặc định của Development. Chỉ trên Test đã xác minh `127.0.0.1:5434/brainspace_test`, kiểm cả current_database, current_user và extension trước khi ghi. Dùng `brainspace_migrator` cho migration, `brainspace_app` cho test. Xóa biến kết nối kế thừa khỏi shell, đặt NODE_ENV=test và DOTENV_CONFIG_PATH=.env.test-db, tắt AI, không nạp khóa hay SMTP.

Trên Test đã cấp quyền di trú, kiểm trạng thái migration trước. Nếu chỉ còn [migration #79](../../backend/prisma/migrations/20261217_instructor_applications/migration.sql), chạy `npm run db:deploy` rồi `node --env-file=.env.test-db scripts/grant-local.mjs --instructor-applications-only` tại backend. Không cấp lại quyền toàn schema trên DB nâng cấp. Fresh Test trong CI dùng grant đầy đủ theo workflow. So sánh dữ liệu cũ, hai bảng mới rỗng, quyền CRUD, index ia_one_open và `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`. Chỉ dùng Test độc lập để thử cài mới và nâng cấp có fixture. Không reset DB dùng chung.

```bash
# Trong backend với môi trường Test đã xác minh
npm run check
BRAINSPACE_RUN_DB_TESTS=1 node --env-file=.env.test-db node_modules/vitest/vitest.mjs run tests/instructor-application.integration.test.ts
BRAINSPACE_RUN_DB_TESTS=1 BRAINSPACE_LONG_INDEX_TEST=1 node --env-file=.env.test-db node_modules/vitest/vitest.mjs run --no-file-parallelism integration.test.ts
# Trong frontend với CI=true và VITE_API_BASE_URL của Test
npm run check
npm run test -- src/features/instructor-application src/features/account src/features/auth src/features/course src/features/quiz src/features/flashcard src/components/layout/WorkspaceNavigation.test.tsx src/components/layout/LayoutChrome.test.tsx src/app/router/AppRouter.test.tsx
```

Lặp độc lập lệnh nhóm 20 lần và `npm run test` toàn Frontend 3 lần với worker mặc định. [Kiểm thử UI](../../frontend/src/features/instructor-application/Applications.test.tsx) chặn phản hồi để phân biệt dispatch với hoàn thành và giữ receipt sau 404 rồi 400/409/429. [Kiểm thử tệp](../../backend/tests/instructor-application.test.ts) dùng dữ liệu tổng hợp.

[Runner Chrome](../../frontend/tests/instructor-application.browser.mjs) dùng backend đã build, Chrome và Playwright Core bên ngoài repo. Git Bash trong gói bàn giao chạy `bash review.sh --smoke`, `bash review.sh --matrix` hoặc `bash review.sh` cho thủ công. Chỉ dùng tài khoản và tệp TEST. Không lưu mật khẩu vào log. Đóng trang A hoặc Ctrl+C rồi kiểm tra dòng Cleanup PASS.

| Ca | Bằng chứng cần kiểm |
| --- | --- |
| IA01 | Lưu và sửa nháp, tệp lỗi, tải lại, B và ADMIN không xem được nháp |
| IA02 | Đồng ý trước gửi, PENDING khóa dữ liệu, giữ STUDENT |
| IA03 | Từ chối có lý do, giữ phiên, tạo ID mới, bảo toàn lịch sử |
| IA04 | Duyệt, một ROLE_CHANGED, thu hồi mọi phiên cũ, đăng nhập lại và tạo khóa học DRAFT |
| IA05 | Mất phản hồi trong Chrome. Suite DB chặn giao dịch đồng thời, kiểm rollback, xung đột, kho lỗi và ghi muộn |
| IA06 | Bàn phím và không tràn ngang ở 320, 390, 768, 1280, 1440. Kiểm quyền tải, thu hồi và hết hạn bằng đồng hồ kiểm thử |

Chạy tự động và nghiệm thu thủ công là hai kết quả riêng. Không suy diễn độ bền của kho thật hay tính xác thực chứng chỉ từ fixture.

## Hành trình tích hợp E01–E07

[Issue #37](https://github.com/anyl-mely/brainspace/issues/37) · [Kết quả và giới hạn](E2E_TEST_REPORT.md) · [Runner](../../frontend/tests/e2e-journeys.browser.mjs) · [Cấu hình và dọn fixture](../../frontend/tests/journey-fixture.mjs)

Dùng Node 24.23.0, npm 11.21.3, Chrome, Playwright Core ngoài repo và dependencies theo lockfile. Build Backend trước. Runner build lại Frontend với Vite production trong thư mục tạm, không lấy cấu hình Development. Chạy từng phiên riêng. Dành cổng loopback 15562 cho tự động hoặc 15561 cho thủ công. Express dùng cổng tự cấp. Không dừng tiến trình khác để lấy cổng.

Kiểm tra Test theo [hướng dẫn xác minh](#embedding-và-retrieval). Chỉ dùng PostgreSQL 17 có vector, schema và grant #79 sẵn có trên `127.0.0.1:5434/brainspace_test`. Tệp `backend/.env.test-db` cung cấp URL của `brainspace_app`. Bỏ các biến URL, storage, SMTP, khóa và cờ AI kế thừa. Chỉ chạy từ shell Test sạch. Không migrate, reset hoặc seed lại. Với `PLAYWRIGHT_CORE` trỏ đến `index.mjs` và DB đã xác minh, chạy từ gốc repository trong Git Bash.

```bash
(cd backend && npm run build)
(
  set -eu
  cd frontend
  unset DATABASE_URL MIGRATION_DATABASE_URL
  export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1 DOTENV_CONFIG_PATH=.env.test-db
  run_journey() {
    node --env-file=../backend/.env.test-db tests/e2e-journeys.browser.mjs "${PLAYWRIGHT_CORE:?}" "$@"
  }
  run_journey OFF --smoke
  run_journey MOCK --smoke
  run_journey MOCK --matrix
)
```

Đặt `JOURNEY_SCREENSHOTS` thành thư mục mới **ngoài repo** cho từng lượt nếu cần ảnh. Dùng `MOCK --manual` thay cho lệnh tự động để Team Leader thao tác. Bản bàn giao cũng có `review.sh`, hai PDF TEST và hướng dẫn. A và B tự đăng ký qua giao diện, OTP chỉ trong bộ nhớ. Admin và người học ngoài nhóm là tài khoản Test tạm. Không lưu thông tin đăng nhập, nội dung riêng, HAR hoặc dump. OFF không có AI. MOCK chỉ thay provider ở biên dịch vụ, giữ nguyên policy, quyền, xử lý tài liệu, pgvector, chấm điểm và ghi dữ liệu thật vào Test.

| Bước | Điều cần kiểm |
|---|---|
| E01 | Đăng ký, lỗi mật khẩu, đăng nhập lại, phiên cũ và trạng thái trống. |
| E02 | Lộ trình React 30 × 120, một Topic, 2/4. Tải PDF React, xử lý nền, ghi chú và kiểm quyền. |
| E03 | MOCK dùng lại tài liệu READY, kiểm trang 3, thiếu ngữ cảnh và lỗi provider. Cả hai chế độ làm bài 5 câu, đúng 2, xem lịch sử. |
| E04 | Kiểm 7/30 ngày, 40%, 3 thẻ. GOOD giảm còn 2, cộng 72 giờ. Luyện lại đúng 3/3, tổng 5/8, lịch sử cũ còn nguyên. |
| E05 | B bị từ chối, nộp hồ sơ mới, được duyệt, đăng nhập lại. Tạo khóa học, từ chối và duyệt lại. A ghi danh, hoàn thành 1/2. |
| E06 | Hỏng kết nối, mất phản hồi, chuyển tài khoản, bàn phím và 5 kích thước ở các màn hình đại diện. |
| E07 | Đóng trang A hoặc Ctrl+C, chờ thoát và kiểm dòng dọn dữ liệu. Không chuyển bài giữa chương trong phiên này vì nhật ký chuyển bài chỉ cho ghi thêm. |

Giữ tách biệt số ca bị bỏ qua ở lệnh mặc định và kết quả [13 suite trong CI](../../.github/workflows/ci.yml). Với Test đã xác minh và biến môi trường như trên, từ `backend` dùng `BRAINSPACE_LONG_INDEX_TEST=1 node --env-file=.env.test-db node_modules/vitest/vitest.mjs run --no-file-parallelism tests/*.integration.test.ts` để tính cả ca gia hạn lease dài. Chạy riêng khỏi các nhóm Chrome và Vitest tải cao. Không cộng các lần chạy lặp thành số ca khác nhau.
