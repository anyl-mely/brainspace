# INT-01 · Kiểm thử tích hợp BrainSpace #37

Ngày 17/12/2026 · [Issue #37](https://github.com/anyl-mely/brainspace/issues/37) · [Cách chạy](TESTING_GUIDE.md#hành-trình-tích-hợp-e01e07) · [Mã kiểm thử](../../frontend/tests/e2e-journeys.browser.mjs)

Đợt kiểm thử ngày 17/12 dùng nhánh `test/end-to-end-journeys` trên nền `6ae22bb23128846eba3723e0e99cd89985f9d6fc` cùng bản vá kiểm thử và tài liệu #37. [CI main sau #79](https://github.com/anyl-mely/brainspace/actions/runs/50009540861) thành công 3/3 ở nền này. Tại thời điểm nghiệm thu cục bộ, CI cho thay đổi #37 còn chờ.

| Tiêu chí | Kết luận cục bộ | Cơ sở |
|---|---|---|
| AC1 · Hai hành trình liên tục | PASS | A tự đăng ký và dùng cùng dữ liệu E01–E05. B đi từ Student tới giảng viên, tự tạo khóa học để A ghi danh. Tutor trả lời ở MOCK. |
| AC2 · Ma trận và hành vi giao diện | PASS | Chrome thật, Vite production preview, Express, PostgreSQL, phiên, worker và lưu trữ riêng. 20 điểm kiểm trên 5 kích thước, bàn phím, lỗi, khôi phục và cô lập tài khoản. |
| AC3 · Bằng chứng và phân loại | PASS | Mốc mã, giới hạn, số ca, ID rút gọn, ảnh và kết quả HTTP trong gói bàn giao. Không phát hiện lỗi nghiệp vụ cần mở issue trong phạm vi đã chạy. |

## Điều kiện và lượt chạy

Windows 10.0.26300, Asia/Bangkok, Node 24.23.0, npm 11.21.3, Chrome 159.0.8154.60, Playwright Core 1.66.0 bên ngoài repository. PostgreSQL 17 có pgvector trên `127.0.0.1:5434/brainspace_test`, role ứng dụng `brainspace_app`. Kiểm tra trước chạy thấy 11 migration và grant #79. Dùng schema sẵn có. Cài mới và nâng cấp DB riêng cho #37 NOT RUN.

OFF dùng AI tắt, tài liệu PROCESSING sau trích xuất, không có nguồn READY để hỏi. MOCK dùng [provider xác định](../../frontend/tests/journey-fixture.mjs) qua Shared AI Service thật cho embedding và sinh nội dung. Cả hai dùng OTP trong bộ nhớ và storage Test riêng. Chỉ bootstrap Admin và người học ngoài nhóm. Không chèn trực tiếp dữ liệu học, điểm, lịch ôn, khóa học hay quyết định. Các mã đối tượng là tiền tố SHA-256 từ cùng một phiên MOCK.

| Chế độ | Run ID | Bắt đầu UTC | Giây | Kết quả |
|---|---|---|---:|---|
| matrix | `9cb69bc8-23c1-47ae-b65c-20f556526157` | 2026-12-17T09:10:21.806Z | 38.66 | PASS |
| off-1 | `5c32940f-c153-4aa3-96d0-02f777374381` | 2026-12-17T09:11:02.107Z | 35.70 | PASS |
| mock-1 | `d62af403-a6f7-4260-94b6-27ada81c707a` | 2026-12-17T09:11:39.323Z | 37.30 | PASS |
| off-2 | `ccad7468-a239-46a7-bdf5-295a3cc9870c` | 2026-12-17T09:12:18.087Z | 35.83 | PASS |
| mock-2 | `4b581dd2-efc9-444f-8a04-c920ee4b4b38` | 2026-12-17T09:12:55.456Z | 37.03 | PASS |

Thời gian là `duration_ms` của Node làm tròn. Mốc UTC ghi sau khởi tạo Chrome. Đơn vị là một tiến trình chạy cả chuỗi. Từng lượt tạo mới tài khoản, đóng trình duyệt, chờ worker, dọn theo chủ sở hữu và kiểm lại bản ghi, phiên, audit và storage. Hai lượt chạy không giao diện kiểm tra riêng cách kết thúc bằng đóng trang và bằng tín hiệu.

## Nghiệm thu cục bộ của Team Leader ngày 17/12/2026

Bốn lượt dưới đây do Team Leader chạy sau khi nhận gói bàn giao. Mốc thời gian lấy từ log của runner. Cột kết quả phân biệt kiểm tra tự động với thao tác thủ công.

| Chế độ | Run ID | Mốc UTC | Giây | Kết quả |
|---|---|---|---:|---|
| OFF smoke | `bde69388-670b-4175-aeb3-7e08defb6c07` | 10:11:47.420 | 46.76 | PASS |
| MOCK smoke | `affd516f-fd22-4506-aec1-1ccf357bf8e9` | 10:13:42.403 | 45.88 | PASS |
| MOCK matrix | `5500599c-0c85-4ba6-9baf-4125e65da00f` | 10:16:07.679 | 47.24 | PASS 20/20 |
| MOCK manual | `cf0e5bee-08bf-4959-952a-c33a1173c73a` | 14:23:33.644 | 6722.41 | E07 PASS, `remaining=0` |

Team Leader đã kiểm tra các hành trình trên Chrome và xác nhận hoàn tất E05.9 cùng các bước giao diện E06. E01–E06 dựa trên kết quả thao tác và các lượt tự động. Trong phiên thủ công, runner tạo phiên, chờ người dùng thao tác rồi dọn dữ liệu. Dòng `pass 1` của phiên này không xác nhận riêng từng bước. Các tình huống mất phản hồi, mất kết nối và phản hồi đến muộn dùng bằng chứng tự động.

Trong phiên thủ công, học viên đã hoàn thành thêm một khóa 1/1 bài. Với 1/2 bài ở khóa mới, tiến độ riêng của khóa mới là 50% và tiến độ tổng hợp dự kiến là 2/3, làm tròn thành 67%. Dữ liệu tự động ở bảng bên dưới chỉ có một khóa.

## Đối chiếu từng tiêu chí

Các dòng dưới thuộc AC1 và AC3. T23 thuộc AC2 và AC3. E01–E05 áp dụng cả OFF và MOCK trừ nơi ghi riêng. Bằng chứng trong ZIP gồm `logs/matrix.log`, `logs/off-1.log`, `logs/db-tests.txt`, `logs/browsers.txt`, `logs/regression.txt` và ảnh theo mã E. Dòng DB hoặc runner riêng không được tính là bước đã chạy trên UI liên tục.

| ID | Điều kiện và kết quả mong đợi | Kết quả quan sát |
|---|---|---|
| T01/T02 · E01 | Đăng ký OTP, một Student đã xác minh mỗi email. Chặn phiên cũ, mở lại đúng trang, chỉ số trống. | PASS · A `dd91316f71`, B `471e63c5da`. Sai mật khẩu 401, logout 204, phiên và refresh cũ 401. Tiến độ 0, accuracy null, thời gian UNAVAILABLE. |
| T04/T05 · E02 | 30 ngày × 120 phút, 4 nhiệm vụ cùng Topic, sắp xếp, lọc, hoàn thành 2 và tải lại. | PASS · Lộ trình `8f9fb68d37`, Topic `30e4e1e346`, 50%, owner khác 404. MOCK xác nhận sau preview, replay cùng ID. |
| T06 · E02 | Sai JSON hoặc timeout giữ form, không lưu dở. | PASS · [LP05](../../frontend/tests/path-ai.browser.mjs) 502, 504, 429, GET 404 trước commit và phục hồi. OFF dùng nhập tay. |
| T11 · E02 | Upload, tìm theo tag, tải riêng, ghi chú liên kết, kiểm Markdown và truy cập chéo. | PASS · PDF `22a3a324ef` khớp hash, 6 đoạn, ghi chú `dd83b66b13` sửa và reload. API 404, UI không hiện nội dung chủ khác. [Notes](../../frontend/tests/notes.browser.mjs) và [Library](../../frontend/tests/library.browser.mjs) chạy riêng. |
| T12/T13 · E03 giới hạn | Truy xuất đúng PDF và trích dẫn, không bịa khi thiếu ngữ cảnh, lỗi giữ câu hỏi. | PASS phần tích hợp MOCK · READY, đoạn thật trang 3, mở sau reload, thiếu ngữ cảnh không sinh câu trả lời, lỗi provider không thêm tin nhắn. OFF không có nguồn, phần trả lời NOT RUN. |
| T15 · E03 | Quiz 5 câu cùng Topic. Lỗi không ghi một phần. | PASS · Quiz `66a0eb51cb` qua 3 batch MOCK. [Runner Quiz](../../frontend/tests/quiz.browser.mjs) malformed và timeout riêng, DB xác nhận không lưu dở. |
| T16/T17 · E03–E04 | Player ẩn đáp án. Đúng 2/5, replay, luyện lại, sửa đề vẫn giữ lịch sử. | PASS · POST và GET no-store, trước nộp 0 đáp án. Lượt `e638707b51` 40%, replay vẫn 5 dòng. Lượt `22c1f945cb` 3/3, bản gốc không đổi. [DB](../../backend/tests/quiz.integration.test.ts) kiểm bỏ trống, xóa đề và cạnh tranh riêng. |
| T18/T19 · E04 | Lật rồi mới đánh giá, GOOD một lần, tăng 72 giờ, khớp Dashboard. | PASS · Bộ `0ce59cc0fb`, cùng Topic. Sửa thẻ giữ lịch. Đến hạn 0 → 3 → 2, gửi lại cùng khóa vẫn một review. [DB](../../backend/tests/flashcard.integration.test.ts) kiểm cả 4 mức, biên UTC, rollback và cạnh tranh. |
| T20/T21 · E04 | So sánh 7/30 ngày, chọn đúng đích rồi cập nhật nhóm. | PASS · REINFORCE 2/5 = 40%, mở phiên ôn rồi mở đúng kết quả để luyện lại. PRACTICE_MORE 5/8 = 62,5%, không còn chủ đề yếu. [DB](../../backend/tests/analytics.integration.test.ts) kiểm mẫu nhỏ, bài trống, phân hạng. |
| AUTH-07 · E05 | Không cấp quyền trực tiếp. Duyệt hồ sơ mới, audit và thu hồi phiên nguyên tử. | PASS · Admin đọc nháp 404, A đọc file 404, Admin tải đúng hash. Hồ sơ bị từ chối `4d7f405d3b` giữ lý do. Phê duyệt `2fdea659e8` một lần, mất phản hồi 200, GET phục hồi. Một ROLE_CHANGED, một phiên cũ bị thu hồi, token và refresh 401. Đăng nhập mới INSTRUCTOR. B có 0 tài liệu và 0 lượt AI. [24 ca DB](../../backend/tests/instructor-application.integration.test.ts) cùng [IA01–IA06](../../frontend/tests/instructor-application.browser.mjs). |
| T07 · E05 | Chỉ xuất bản sau kiểm duyệt, không sửa khi chờ. | PASS · Khóa `def3af9515` đi DRAFT → PENDING → REJECTED → DRAFT → PENDING → PUBLISHED. PATCH khi chờ 409. Hai log quyết định Admin. Khách 404 trước duyệt, tìm và tải lại được sau duyệt. |
| T08 · E05 | Không đọc bài khi chưa ghi danh. Ghi danh trùng an toàn, học 1/2. | PASS · Người ngoài 404, danh sách tiến độ 403. Một Enrollment, một LessonProgress, 50% sau tải lại và ở phía giảng viên. Lộ trình 50%, Quiz và thẻ của A giữ nguyên. |

## T23 · E06

Mỗi ô kiểm đúng dữ liệu sau E05 và không tràn ngang toàn trang. Tên ảnh theo chiều rộng, ví dụ `screens/matrix/320-E06-students.png`. Bảng học viên trên màn hình hẹp cuộn ngang cục bộ để thấy cột tiến độ.

| Viewport | Khách xem khóa học | Analytics A | Học viên của B | Admin xem khóa đã duyệt |
|---|---|---|---|---|
| 320 × 568 | PASS | PASS | PASS | PASS |
| 390 × 844 | PASS | PASS | PASS | PASS |
| 768 × 1024 | PASS | PASS | PASS | PASS |
| 1280 × 720 | PASS | PASS | PASS | PASS |
| 1440 × 900 | PASS | PASS | PASS | PASS |

Chuỗi đầy đủ chạy ở 1280 × 720. Tại các kích thước còn lại, ngoài bốn màn hình trên và thao tác menu thu gọn khi áp dụng, các bước khác NOT RUN theo từng kích thước. Kiểm Tab, Enter, Space, focus hộp xác nhận, radio, lật thẻ, back/forward và trạng thái đang tải, trống, lỗi, thành công. Ngắt GET thật đến khi hiện lỗi, bấm thử lại nhận 200. Giữ phản hồi thật của B đến sau khi A đăng nhập cùng trang, tài khoản A không thấy dữ liệu B. Không thấy pageerror hoặc yêu cầu trình duyệt ra ngoài. Đây là kiểm tra thực hành, chưa kiểm toàn diện bằng trình đọc màn hình.

## E07 và phân loại sự cố

- Backend `npm run check` PASS 457, SKIPPED 384 DB. Lượt opt-in đầu FAIL 381/384 khi chạy đồng thời nhiều tiến trình, 2 ca Embedding và 1 Tutor vượt 5 giây. Chạy lại riêng cả 13 suite PASS 384/384 trong 281,13 giây, gồm lease trên 180 giây. Chưa chứng minh nguyên nhân gốc của dao động thời gian. Giữ nguyên timeout, assertion và cấu hình retry.
- Frontend `npm run check` PASS 501/501. Nhóm 28 tệp 395/395 mỗi lượt × 20 tiến trình, toàn bộ 39 tệp 501/501 × 3 với worker mặc định. Gồm các kiểm tra receipt F-01. 22 lệnh Chrome theo module PASS, gồm hai lỗi Quiz bổ sung. Luồng chuyển bài dùng mô phỏng riêng, không dùng làm bằng chứng nghiệp vụ AC1.
- RAG spike lần đầu FAIL Prettier trên Windows với CRLF. Hai script khớp HEAD sau chuẩn hóa LF. Ghim LF bằng `.gitattributes`, giữ nguyên nội dung script. Trên nhánh, `npm run check` PASS 81/81, extract và chunk PASS. Ba báo cáo npm audit đều 0 lỗ hổng tại thời điểm chạy.
- Lỗi phát triển runner đã xử lý. Bảng sự kiện chuyển bài chỉ ghi thêm nên loại thao tác DELETE khỏi cleanup, kiểm lại số sự kiện bằng 0. Dọn riêng 14 tài khoản TEST từ các lượt thử ban đầu. Dùng menu thay cho tải lại liên tục sau khi chạm 60 refresh/phút và nhận 429. Chỉ ngắt một GET chưa đủ do ứng dụng thử lại truy vấn. Giữ mạng lỗi đến khi thấy thông báo và kiểm phản hồi sau thao tác người dùng. Không thay đổi policy.
- Cảnh báo HydrateFallback và kích thước chunk Vite đã có từ nền. Không thấy ảnh hưởng chặn hành trình. Không sửa mã nghiệp vụ, schema, API, CI hay dependency. Không có bug ID mới. Chưa phát hiện lỗi Critical hoặc High trong phạm vi kiểm thử.
- Đã hoàn tất phiên nghiệm thu cục bộ và dọn dữ liệu Test. Tại mốc này, phê duyệt PR độc lập và CI cho #37 còn chờ. Gemini, SMTP, kho production và deployment NOT RUN. T09/T10/T12–14/T22/T24–26 chưa nghiệm thu đầy đủ. #38, #39 và các cổng triển khai, hồi quy phát hành còn tách riêng.
