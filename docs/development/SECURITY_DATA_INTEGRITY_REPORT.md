# INT-02 · Phân quyền và tính toàn vẹn dữ liệu

[Issue #38](https://github.com/anyl-mely/brainspace/issues/38) · M5 · NFR-02–05 · [Ma trận kiểm thử](TESTING_GUIDE.md#2-ma-trận-kiểm-thử-nghiệm-thu) · [Đặc tả](../../FUNCTIONAL_SPECIFICATION.md)

> **Cập nhật ngày 23/12/2026.** Xem [kết quả trên main mới và kết luận AC1–AC3](#kiểm-chứng-int-02-ngày-23122026). Các mục ngày 18/12 dưới đây là hồ sơ lịch sử.

**Team Leader đã nghiệm thu 19 ca khác nhau trong hai phiên, tất cả đều PASS.** Phiên 1 có 3 ca mới, phiên 2 có 16 ca sẵn có. Các ca này bổ sung bằng chứng cho T13, T14, T16, T17 và T22. Phiên 3 chỉ đối chiếu hồ sơ. **AC1–AC3 còn mở.** Giữ Feature Freeze và chờ Team Leader xem xét.

## Lượt chạy cục bộ ngày 18/12/2026

- Windows, Asia/Bangkok (UTC+07:00), nhánh `test/security-data-integrity` từ [main sau PR #81](https://github.com/anyl-mely/brainspace/pull/81) tại `cce1870fb4c8d0a671a696a9cf5ff0de668c4cb9`. Trước khi tạo nhánh, local `main`, `origin/main` và GitHub `main` cùng SHA, working tree và staging sạch.
- `BrainSpace-38-INT-02.patch` có SHA-256 `25ae9df51a1e9ab6bba270bba20053670e8de26a8d7cb4f13a5db3878b569a1a`. Mã khớp bản bàn giao. PASS cả `git apply --check --whitespace=error-all` và `git apply --reverse --check` ngay sau khi áp dụng. Bản vá gốc thêm 140 dòng trong 5 tệp, gồm 73 dòng ở 4 tệp đã theo dõi và 67 dòng ở báo cáo mới. Sau đó chỉ cập nhật báo cáo này.
- Node 26.11.1, npm 11.20.0 có sẵn trên máy, khác [phiên bản ghim](../../backend/package.json) 24.23.0 và 11.21.3. Cả 32 dependency trực tiếp khớp phiên bản khai báo. Prisma Client 7.10.1 đã sinh khớp với schema sau khi chuẩn hóa khoảng trắng và bỏ chú thích. Không cài đặt hoặc đổi phiên bản. Team Leader đã chạy lại riêng ba ca INT-02 với Node và npm đúng phiên bản ghim trong lượt thứ hai.

### Kiểm tra trước khi ghi

| Bước | Kết quả |
|---|---|
| Prettier, ESLint, TypeScript lúc 00:15:29–00:15:42 | **PASS** cả ba lệnh dưới đây. Format và lint chỉ áp dụng cho ba tệp test. TypeScript kiểm tra `src` và `tests` của Backend, không xuất tệp. |
| [Định danh PostgreSQL Test](TESTING_GUIDE.md#chạy-lại-bằng-git-bash) | **PASS**. Chỉ lấy URL ứng dụng từ `backend/.env.test-db` trong tiến trình con đã loại biến kết nối kế thừa. Kiểm giao thức PostgreSQL, `127.0.0.1:5434/brainspace_test`, role `brainspace_app`, không có query hoặc fragment. Trong giao dịch chỉ đọc, `current_database()`, `current_user` và `session_user` khớp. PostgreSQL 17.12, pgvector 0.8.7, `vector(768)`. |
| [Schema](../../backend/prisma/schema.prisma) và [quyền ứng dụng](../../backend/scripts/verify-db.ts) | **PASS**. Đối chiếu catalog với 33 bảng, 289 cột gồm kiểu và khả năng nhận null, 40 FK cùng hành vi xóa, 100 khai báo khóa và chỉ mục. Có `ia_one_open` và quyền CRUD trên các bảng cần dùng, gồm hai bảng #79. Role không có quyền tạo trong `public` hoặc đọc `_prisma_migrations`. Không xác nhận checksum lịch sử migration. |

Lần đầu kiểm tra schema bị **BLOCKED** vì công cụ đối chiếu tạm chưa tách đúng các khối `model` trong tệp Prisma. Sau khi sửa bộ đọc trong bộ nhớ, bước kiểm tra chỉ đọc đã PASS trước khi tạo fixture.

Từ `backend/`, dùng các công cụ cục bộ để tránh chạy bước sinh lại Prisma Client của `pretypecheck`.

```bash
files=(tests/tutor.integration.test.ts tests/quiz.integration.test.ts tests/notes.integration.test.ts)
node node_modules/prettier/bin/prettier.cjs --check "${files[@]}"
node node_modules/eslint/bin/eslint.js --max-warnings=0 "${files[@]}"
node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit
```

### Ba ca hồi quy mới

Chạy từ 00:17:32.627 đến 00:17:42.177. Vitest 5.1.2 báo 8,64 giây, **3 tệp PASS, 3 ca PASS, 113 SKIPPED** do bộ lọc trong tổng số 116 ca. Không có ca FAIL hoặc BLOCKED trong lượt Vitest. Đối chiếu tên từng ca trong kết quả chi tiết, không có lỗi khởi tạo hay dọn fixture.

| Ca và thời gian | Thao tác và kỳ vọng | Kết quả thực tế |
|---|---|---|
| [Tutor](../../backend/tests/tutor.integration.test.ts#L629) · 819 ms · `INT-02 T14 keeps complete turns across a provider failure and recovery` | Hỏi thành công, giả lập lỗi provider một lần rồi hỏi tiếp. Lịch sử chỉ tăng theo cặp tin hoàn chỉnh. | **PASS**. HTTP 201 → 503 → 201. Hai tin đầu giữ nguyên khi lỗi. Sau phục hồi có đúng bốn tin theo thứ tự và ID tin người dùng mới. Có 2 `SUCCESS` và 1 `FAILED` cho `GENERATE_STRUCTURED`. |
| [Quiz](../../backend/tests/quiz.integration.test.ts#L619) · BR-07 · 388 ms · `INT-02 T16/T17 keeps both scores on late submission after Quiz deletion` | Nộp bốn câu, luyện lại hai câu sai hoặc bỏ trống, xóa đề rồi nộp muộn với lựa chọn khác và gửi lại khóa luyện tập. Cả hai kết quả phải bất biến. | **PASS**. Lượt đầu 2/4 (50%), lượt luyện lại 2/2 (100%). Xóa trả 204, nộp muộn trả 200, lặp khóa trả 201. DB và lịch sử đều có đúng hai lượt. Giữ nguyên 4 và 2 câu trả lời, snapshot, điểm và thời điểm nộp. Chỉ `quizId` chuyển thành `null`. |
| [Notes](../../backend/tests/notes.integration.test.ts#L285) · BR-06 · 250 ms · `INT-02 T22 detaches only notes still linked to the deleted source` | Chuyển một trong hai ghi chú sang tài liệu cùng tên khác rồi xóa nguồn cũ. Chỉ gỡ liên kết còn trỏ tới nguồn đã xóa. | **PASS**. PATCH 200, DELETE 204. Hai ghi chú giữ tiêu đề và Markdown. Ghi chú ở nguồn cũ có `documentId` và `document` bằng `null`, ghi chú đã chuyển giữ đúng ID mới. Còn hai ghi chú và một tài liệu của chủ sở hữu thử nghiệm. |

**Đối chiếu với mã nguồn.** [Tutor](../../backend/src/modules/tutor/tutor.service.ts) lưu cặp tin sau khi nhận phản hồi và trả lịch sử theo thứ tự. Fixture dùng khóa mới mỗi lần hỏi, mock embedding và generation, chỉ đếm lượt sinh. [Quiz](../../backend/src/modules/quiz/attempt.service.ts) trả kết quả đã nộp và tìm lại lượt luyện bằng cùng khóa. Helper `stored` đọc cả câu trả lời theo thứ tự ổn định. [Notes](../../backend/src/modules/notes/notes.service.ts) trả ID và tiêu đề của nguồn còn hiệu lực. FK của Note và QuizAttempt dùng `SET NULL`. Giữ nguyên guard, timeout, retry và assertion.

**Cách chạy.** Chạy tuần tự trong cùng một tiến trình Vitest tại `backend/`. Sau bước xác minh, tiến trình con chỉ nhận `DATABASE_URL` đã kiểm tra, các biến hệ thống cần thiết và cấu hình Test. Không kế thừa biến storage, SMTP, khóa hay cờ AI. Tắt các cờ AI thật, dùng dữ liệu tổng hợp và storage giả lập. Lệnh dưới đây giả định URL Test đã được truyền vào tiến trình con.

```bash
NODE_ENV=test DOTENV_CONFIG_PATH=.env.test-db BRAINSPACE_RUN_DB_TESTS=1 \
  node node_modules/vitest/vitest.mjs run --no-file-parallelism --reporter=verbose \
  tests/tutor.integration.test.ts tests/quiz.integration.test.ts \
  tests/notes.integration.test.ts -t 'INT-02'
```

**Dọn fixture PASS.** Các hook chỉ dọn theo ID thử nghiệm. Sau khi Vitest kết thúc, truy vấn chỉ đọc trên 13 bảng liên quan xác nhận không còn bản ghi nào được tạo từ thời điểm kiểm tra trước lượt chạy (`created_at`). Không migrate, seed, reset hay đổi quyền. Toàn bộ CI trên bản vá, Gemini thật, SMTP thật và triển khai đều **NOT RUN**. Không dùng Development hoặc Production, không bật billing.

## Lượt chạy độc lập của Team Leader ngày 18/12/2026

**3 PASS, 0 FAIL, 113 SKIPPED** do bộ lọc `-t INT-02` trong tổng số 116 ca. Team Leader chạy lại cùng ba ca trên nhánh `test/security-data-integrity` tại `cce1870`, với Node 24.23.0, npm 11.21.3 và Vitest 5.1.2. Hai lượt xác nhận cùng ba ca, chỉ tính một lần khi thống kê phạm vi kiểm thử.

| Ca | Kết quả | Thời gian theo JSON |
|---|---|---|
| T14 · Tutor giữ lịch sử qua lỗi 503 và phục hồi | PASS | 646,864 ms |
| T16/T17 · Quiz giữ cả hai kết quả sau khi xóa đề và nộp muộn | PASS | 342,673 ms |
| T22 · Notes chỉ gỡ liên kết còn trỏ đến nguồn đã xóa | PASS | 216,135 ms |

- **Mốc chạy.** Mã lượt `0273be04-da54-4762-bf62-ffe0337ac0e6`. Theo giờ Asia/Bangkok (UTC+07:00), công cụ bắt đầu lúc 00:45:21.640 và kết thúc lúc 00:45:35.663. Giá trị `wall_ms=14022` đo thời gian chờ tiến trình. Vitest ghi thời điểm bắt đầu 00:45:23.657.
- **Dọn fixture PASS.** PostgreSQL 17.12, pgvector 0.8.7, DB `brainspace_test`, role `brainspace_app`. Số bản ghi ở từng bảng trong 13 bảng kiểm tra giữ nguyên. Không còn bản ghi có `created_at` từ mốc kiểm tra trước lượt chạy.
- **Xác minh kết quả.** Vitest trả mã thoát 0 và ghi `backend/.vitest/json/output.json`. Công cụ ban đầu đọc `stdout` nên dừng khi phân tích JSON. Tệp này là thay đổi duy nhất ngoài năm tệp dự kiến. Công cụ khôi phục đối chiếu thời gian, tên từng ca và số liệu trong tệp, không chạy lại Vitest hay truy cập DB.
- **Lưu bằng chứng.** SHA-256 của JSON lưu ngoài repository là `1bec1b2534469020f9943fc46ad9ef504a9be7174d7dbdfd019ddfb360d0cf90`. Sau khi chuyển tệp, cả năm tệp khớp SHA-256 theo LF, staging trống và `git diff --check` đạt. Đây là trạng thái trước khi bổ sung mục này.

## Phiên 2 ngày 18/12/2026

**Lượt `09bc0ab9-aeb2-4018-a817-7c6f292716e3`** chạy một lần trên Windows bằng Git Bash, nhánh `test/security-data-integrity`, HEAD `cce1870fb4c8d0a671a696a9cf5ff0de668c4cb9`. Trước và sau khi chạy, SHA-256 LF của 5 tệp khớp bàn giao, staging trống và `git diff --check` đạt. Báo cáo trước khi cập nhật có 111 dòng, SHA-256 LF `c30ed80da53a30baa6aa8e28925fdc48825fb02e5336c6fc14f992f185a41b8f`. Đã sao lưu ngoài repo.

- **Môi trường.** Dùng riêng Node 24.23.0 và npm 11.21.3 có sẵn trong fnm, Vitest 5.1.2, `NODE_ENV=test` và `BRAINSPACE_RUN_DB_TESTS=1`. Truy vấn chỉ đọc ngay trước lượt chạy xác nhận `127.0.0.1:5434/brainspace_test`, role đăng nhập và thực thi `brainspace_app`, PostgreSQL 17.12, pgvector 0.8.7 và 0 kết nối khách khác.
- **Bộ lọc.** Từ `backend/`, chạy `node node_modules/vitest/vitest.mjs run --no-file-parallelism --reporter=json --outputFile=<tệp ngoài repo>` trên ba tệp dưới đây. Bộ lọc `-t` ghép 16 tên ca theo phép OR, khớp cuối tên bằng `$`, chấp nhận dấu nháy quanh `owner` và `foreign`. Khối Bash của bản bàn giao phiên 2 đạt `bash -n`, SHA-256 LF `eccd3e705a7a5577affdd0a3a765ad99e099deb74edf054224aa4c473da4b4bb`. Giữ nguyên timeout và retry.
- **Thời gian Asia/Bangkok (UTC+07:00).** Công cụ bắt đầu chờ tiến trình lúc 06:33:05.320 và kết thúc lúc 06:33:14.856, ghi `wall_ms=9535`. Vitest bắt đầu lúc 06:33:05.742. Cột ms bên dưới là thời lượng từng ca trong JSON.
- **Bằng chứng.** Vitest và script đều thoát với mã 0. JSON lưu ngoài repo có SHA-256 `41527d2d9de3d8ee1fe2b02d929a078c80d1cc721babf34942b1844e39add6f4`. Đã đối chiếu thời điểm, tệp, tên từng ca và trạng thái. Mỗi tệp có đúng một ca `INT-02` của phiên 1 nằm trong số SKIPPED. Không có ca BLOCKED.

| Tệp | Tổng | PASS | FAIL | SKIPPED |
|---|---:|---:|---:|---:|
| [Tutor](../../backend/tests/tutor.integration.test.ts) | 30 | 5 | 0 | 25 |
| [Quiz](../../backend/tests/quiz.integration.test.ts) | 77 | 9 | 0 | 68 |
| [Notes](../../backend/tests/notes.integration.test.ts) | 9 | 2 | 0 | 7 |
| **Riêng phiên 2** | **116** | **16** | **0** | **100** |

### Kết quả từng ca

Các liên kết trỏ đến ca trong working tree đã kiểm tra. Kết quả dưới đây dựa trên các assertion đạt. Với thao tác đồng thời, JSON không cho biết yêu cầu nào hoàn tất trước. Hai biến thể `owner` và `foreign` đều dùng đề do chính tài khoản làm bài tạo. T12/T22 tính một lần ở T22. QR-09 và QR-11 mỗi ca tính một lần dù cùng đối chiếu T16 và T17.

| Nhóm và ca | Kỳ vọng | Thực tế | ms |
|---|---|---|---:|
| Tutor · [T13](../../backend/tests/tutor.integration.test.ts#L343) | Phân biệt ngữ cảnh yếu với phản hồi thiếu thông tin từ provider giả. | **PASS**. Ngữ cảnh yếu trả 201 `insufficient`, không trích dẫn, không gọi sinh câu trả lời. Lặp khóa trả 409. Lần hỏi mới nhận `insufficient` sau một lượt sinh ghi `SUCCESS`. | 509,876 |
| Tutor · [T14 giới hạn](../../backend/tests/tutor.integration.test.ts#L596) | Phân biệt hai nguyên nhân trả 429. | **PASS**. Khi đã giữ chỗ cho 2 yêu cầu đồng thời, API trả `RATE_LIMITED`. Đủ 20 lượt sinh trong ngày UTC, API trả `AI_QUOTA_EXCEEDED`. Không sinh câu trả lời, không lưu tin. | 297,294 |
| Tutor · [T14 lỗi và timeout](../../backend/tests/tutor.integration.test.ts#L620) | Giữ dấu vết sử dụng khi lỗi, tránh ghi hội thoại dở. | **PASS**. Lỗi provider giả trả 503, quá hạn trả 504. Có hai lượt sinh `FAILED` và 0 tin nhắn. | 546,545 |
| Tutor · [T12/T22](../../backend/tests/tutor.integration.test.ts#L303) | Chỉ dựng lại câu hỏi giải thích khi còn nguồn. | **PASS**. Khi còn nguồn, câu hỏi chứa đoạn trích. Sau DELETE 204, trích dẫn lưu `available: false`, lịch sử trả về không chứa đoạn trích. | 674,332 |
| Tutor · [T22](../../backend/tests/tutor.integration.test.ts#L647) | Ẩn nguồn và chặn hỏi ngay từ `DELETING`, giữ lịch sử sau `SET NULL`. | **PASS**. Xóa gặp lỗi kho giả trả 503. Trước và sau khi dọn lại, còn nội dung trả lời, trích dẫn rỗng, `canSend=false`. Mở nguồn trả 409, hỏi trả 409 `SOURCE_UNAVAILABLE`, không gọi thêm embedding. | 435,855 |
| Quiz · T16 [AT-01/02/04, 1 câu](../../backend/tests/quiz.integration.test.ts#L758) | Kiểm DTO lúc bắt đầu và đọc lại đề của Student. | **PASS**. POST và GET khớp, `private, no-store`, không có đáp án hay lời giải. Trước nộp chưa có điểm hoặc câu trả lời. Nộp đúng 1/1, lưu 1 dòng. | 111,776 |
| Quiz · T16 [AT-01/02/04, 20 câu](../../backend/tests/quiz.integration.test.ts#L758) | Kiểm cùng điều kiện và thứ tự trên đề của Instructor. | **PASS**. Đúng thứ tự 20 câu, POST và GET khớp, `private, no-store`, không lộ đáp án hay lời giải. Nộp đúng 20/20, lưu 20 dòng. | 196,600 |
| Quiz · T16 [AT-04/05/12](../../backend/tests/quiz.integration.test.ts#L852) | Tính cả câu sai, thiếu và `null`. Nộp lặp giữ kết quả. | **PASS**. Đúng 1/3, bỏ trống 1, lưu đủ 3 dòng. Nộp lại và GET khớp kết quả đã lưu. Lượt khác bỏ trống cả 3 câu được 0 điểm. | 204,870 |
| Quiz · T16 [AT-06/08](../../backend/tests/quiz.integration.test.ts#L895) | Hai kết nối bắt đầu cùng khóa và nộp đáp án khác nhau. | **PASS**. Qua 5 vòng có 5 lượt, mỗi lượt 3 câu trả lời. Hai phản hồi nộp, GET và lần gọi lại cùng khóa đều khớp. | 565,352 |
| Quiz · T16 [AT-07](../../backend/tests/quiz.integration.test.ts#L922) | Hoàn tác khi ghi trạng thái cuối thất bại. | **PASS**. Lỗi giả lập trả 500, vẫn `IN_PROGRESS`, 0 câu trả lời, điểm và giờ nộp đều `null`. Nộp tiếp trả 200 và lưu 3 dòng. | 110,742 |
| Quiz · T17 [QR-08](../../backend/tests/quiz.integration.test.ts#L574) | Bảo toàn kết quả và tập câu luyện sau sửa, đổi tên chủ đề, xóa tài liệu và đề. | **PASS**. Lượt gốc giữ 50%, chỉ `quizId` về `null`. Hai lượt luyện tạo trước và sau xóa đề đều giữ câu 2 và 4, đạt 100%. | 668,057 |
| Quiz · T17 [AT-08/09](../../backend/tests/quiz.integration.test.ts#L948) | Khôi phục lượt đang làm qua sửa, đảo câu và xóa tài liệu, đề. | **PASS**. Khóa cũ trả lượt gốc với `quizId=null`, khóa mới trả 404. Nộp muộn đúng 1 câu theo snapshot cũ. GET và gọi lại khớp kết quả. | 248,638 |
| Quiz · T16/T17 [QR-09](../../backend/tests/quiz.integration.test.ts#L642) | Hai ứng dụng dùng cùng khóa luyện, cả trước và sau khi xóa đề. | **PASS**. Hai phản hồi 201 khớp ID và nội dung. Lặp khóa sau nộp trả kết quả đã lưu. Đổi lượt nguồn hoặc khóa tạo lượt riêng, tổng cộng 7 lượt. | 468,644 |
| Quiz · T16/T17 [QR-11](../../backend/tests/quiz.integration.test.ts#L719) | Hoàn tác lượt luyện rồi xử lý hai lần nộp đồng thời, giữ lượt gốc. | **PASS**. Sau 500 còn 0 câu trả lời, chưa có điểm hay giờ nộp. Hai phản hồi 200 khớp nhau và khớp điểm, giờ nộp trong DB. Lưu 2 dòng, lượt gốc nguyên vẹn. | 212,562 |
| Notes · [T22 gỡ nguồn](../../backend/tests/notes.integration.test.ts#L255) | Ẩn liên kết khi đang xóa, giữ tiêu đề và Markdown. | **PASS**. Sau 503, danh sách và chi tiết ẩn nguồn, tạo hoặc gắn lại trả 404. Xóa lại trả 204, FK về `null`, giữ tiêu đề đã chuẩn hóa và Markdown. | 245,067 |
| Notes · [T22 đồng thời](../../backend/tests/notes.integration.test.ts#L316) | Gắn nguồn đồng thời với xóa tài liệu, tránh bản trùng và liên kết mồ côi. | **PASS**. Cả 4 vòng đều xóa được tài liệu với 204, PATCH thuộc tập 200 hoặc 404. Còn đúng 4 ghi chú giữ Markdown, 0 ghi chú còn liên kết. | 209,913 |

**Dọn fixture PASS.** Số dòng trước và sau khớp riêng từng bảng `users`, `sessions`, `topics`, `documents`, `document_chunks`, `notes`, `conversations`, `messages`, `ai_usage_logs`, `quizzes`, `questions`, `quiz_attempts` và `quiz_answers`. Không còn dòng có `created_at` từ mốc DB lấy trước lượt chạy. Phép đếm này không xác nhận mọi giá trị của bản ghi cũ đều giữ nguyên.

**Giới hạn.** Chỉ tạo và dọn dữ liệu tổng hợp trên Test. [Library](../../backend/src/modules/library/document-cleanup.ts) đánh dấu xóa trước khi dọn kho. [Tutor](../../backend/src/modules/tutor/tutor.service.ts) và [Notes](../../backend/src/modules/notes/notes.service.ts) kiểm tra nguồn khi trả dữ liệu. [Quiz](../../backend/src/modules/quiz/attempt.service.ts) dùng snapshot khi chấm và đọc lại lượt đã nộp. Các ca dùng provider và kho giả lập hoặc tắt AI. Gemini thật, SMTP thật, kho thật, CI trên thay đổi và triển khai đều **NOT RUN**.

### Đối chiếu TL-02 của Team Leader ngày 18/12/2026

**PASS trong phạm vi 16 ca.** TL-02 v2 đọc JSON ngoài repo của lượt `09bc0ab9-aeb2-4018-a817-7c6f292716e3`, SHA-256 `41527d2d9de3d8ee1fe2b02d929a078c80d1cc721babf34942b1844e39add6f4`. Vitest bắt đầu lúc 06:33:05.742 UTC+07 ngày 18/12/2026, tương ứng `2026-12-17T23:33:05.742Z`. Tên và nhóm ca khớp. Tutor 5 PASS, 25 SKIPPED. Quiz 9 PASS, 68 SKIPPED. Notes 2 PASS, 7 SKIPPED. Tổng 16 PASS, 0 FAIL và 100 SKIPPED trong 116 ca, gồm cả ba ca phiên 1 trong nhóm bỏ qua. TL-02 không chạy thêm Vitest hay kết nối DB. Kết quả dọn 13 bảng thuộc lượt gốc.

**Đối chiếu báo cáo.** Cả hai SHA-256 LF khớp. Từ bản 111 dòng đến bản 158 dòng tăng 47 dòng. SHA-256 LF của bản 158 dòng **trước khi cập nhật phiên 3** là `f4a1cba0b7889c026f296d4ec7d3678552d50f9f2cf7a29925b1cf22872f82cc`. Git Myers ghi +68/−21, mã thoát 1 vì hai tệp khác nhau. Phép so sánh tối thiểu theo dãy con chung dài nhất (LCS) và diff lưu ngoài repo cùng ghi +67/−20. Diff tái tạo đúng từng dòng LF trong bộ nhớ. Cảnh báo TL-02 v1 đã được giải quyết do xác định được khác biệt giữa các cách tính, không sửa nội dung để khớp số đếm. Trước và sau đối chiếu đều có đúng 5 tệp khớp mã băm, staging trống và kiểm tra khoảng trắng đạt.

## CI của nhánh nền và kết quả #37

Ngày 18/12/2026 đã đối chiếu [main tại cce1870](https://github.com/anyl-mely/brainspace/commit/cce1870fb4c8d0a671a696a9cf5ff0de668c4cb9) sau PR #81 và [CI 50106206705](https://github.com/anyl-mely/brainspace/actions/runs/50106206705). Cả ba job thành công trước khi thêm các ca INT-02.

| Phạm vi | Kết quả đã ghi nhận | Diễn giải |
|---|---|---|
| [Backend](https://github.com/anyl-mely/brainspace/actions/runs/50106206705/job/154490703889) | 457 PASS, 384 SKIPPED trong lượt mặc định | 13 bộ PostgreSQL chạy riêng trong cùng job. |
| PostgreSQL Test | 383 PASS, 1 SKIPPED trong 13 bộ | [Embedding](../../backend/tests/embedding.integration.test.ts) có 46/47. Ca gia hạn 25 lease trên 180 giây phụ thuộc `BRAINSPACE_LONG_INDEX_TEST`. [Workflow](../../.github/workflows/ci.yml) không bật cờ này. |
| [Frontend](https://github.com/anyl-mely/brainspace/actions/runs/50106206705/job/154490704519) | 501 PASS | Kết quả hồi quy của nhánh nền. |
| [RAG spike](https://github.com/anyl-mely/brainspace/actions/runs/50106206705/job/154490704646) | 81 PASS | Kiểm thử spike, không có kết quả provider thật. |

[Báo cáo #37](E2E_TEST_REPORT.md#e07-và-phân-loại-sự-cố) ghi lượt DB cục bộ đầu có 381 PASS và 3 FAIL do vượt thời gian. Chạy lại riêng đạt 384/384 gồm ca lease dài. Nguyên nhân dao động thời gian chưa được xác định. Không cộng số ca giữa các lượt. Các phân số ở cột bằng chứng trước bản vá là kết quả của cả bộ kiểm thử.

## Đối chiếu 11 mã kiểm thử

**Phiên 3 ngày 18/12/2026 · Chỉ rà soát hồ sơ.** Tất cả 11 mã đều **NOT RUN trong phiên 3**. Cột đầu tóm tắt [kỳ vọng nghiệm thu](TESTING_GUIDE.md#2-ma-trận-kiểm-thử-nghiệm-thu). Hai cột phiên 1 và 2 chỉ ghi kết quả trên bản vá tại `cce1870` với PostgreSQL Test. PASS giới hạn ở [ca mới phiên 1](#ba-ca-hồi-quy-mới) hoặc [ca được chọn phiên 2](#kết-quả-từng-ca). SKIPPED là trạng thái của từng ca Vitest đã nạp nhưng bị lọc.

- **Mốc #37.** [E01–E05](E2E_TEST_REPORT.md#đối-chiếu-từng-tiêu-chí) ngày 17/12/2026 dùng bản vá #37 trên nền `6ae22bb`, [Chrome, Express và PostgreSQL Test](E2E_TEST_REPORT.md#điều-kiện-và-lượt-chạy), OTP trong bộ nhớ, kho Test riêng, AI OFF hoặc MOCK. Các lượt này có trước bản vá #38.
- **Mốc M2-A.** [Hồ sơ cuối](../milestones/m2/M2_A_ACCEPTANCE.md#hồ-sơ-nghiệm-thu-local-cuối-cùng-điền-bằng-chứng-thực-tế) tại mốc PR #52 (`1cd243d`) còn chờ kết quả từng ca. [Ma trận R01–R14](../milestones/m2/M2_A_ACCEPTANCE.md#ma-trận-hồi-quy-thủ-công) nêu kịch bản và kỳ vọng. CI thành công và tổng số ca của một bộ không thay thế kết quả từng kịch bản.
- **Mốc Library.** Ngày 15/12/2026, [#21–22](TESTING_GUIDE.md#knowledge-library-core) trên nền `0a279ed` và [#24](TESTING_GUIDE.md#document-processing-core) trên nền `bfe6968` dùng PostgreSQL Test và kho tạm. [#25](TESTING_GUIDE.md#embedding-và-retrieval) trên nền `51cdb1f` có thêm [nghiệm thu ngày 16/12](TESTING_GUIDE.md#nghiệm-thu-thủ-công-trước-r-01) với pgvector thật và provider giả ở chế độ MOCK.

| Mã và kỳ vọng | Bằng chứng trước bản vá | Phiên 1 | Phiên 2 | Giới hạn và phần còn thiếu |
|---|---|---|---|---|
| T01 · Một tài khoản đã xác minh, mật khẩu chỉ lưu dạng hash, OTP và grant hợp lệ | E01 ghi đăng ký OTP, một Student đã xác minh cho mỗi email. [Account](../../backend/tests/account.integration.test.ts) 3/3. | NOT RUN | NOT RUN | [M2-A #13](../milestones/m2/M2_A_ACCEPTANCE.md#đối-chiếu-yêu-cầu-chờ-chạy-để-xác-nhận-trạng-thái-cuối) và R01 thiếu kết quả riêng cho yêu cầu trùng trả 202 chung mà không tạo thêm user, lưu hash, mã sai, hết hạn và tái sử dụng mã hoặc grant. |
| T02 · Đăng nhập đúng tạo phiên, sai trả 401, đăng xuất vô hiệu hóa phiên | E01 ghi sai mật khẩu 401, logout 204, phiên và refresh cũ đều 401. [Chrome cục bộ ngày 15/12](TESTING_GUIDE.md#kiểm-tra-kết-nối-khi-vite-và-express-chạy-khác-cổng) trên Test đăng nhập thành công và khôi phục phiên sau F5. | NOT RUN | NOT RUN | Team Leader cần xác nhận có thể dùng các mốc lịch sử này cho #38. R02 chưa có biên bản cuối riêng trong M2-A. |
| T03 · Student gọi API Admin nhận 403, tài khoản đã khóa bị từ chối | E05 ghi duyệt giảng viên, thu hồi một phiên, token và refresh cũ trả 401, đăng nhập mới là Instructor. [Instructor Application](../../backend/tests/instructor-application.integration.test.ts) 24/24, [PR #80](https://github.com/anyl-mely/brainspace/pull/80). | NOT RUN | NOT RUN | E05 kiểm nâng quyền. [M2-A #15](../milestones/m2/M2_A_ACCEPTANCE.md#đối-chiếu-yêu-cầu-chờ-chạy-để-xác-nhận-trạng-thái-cuối), R04 và R09 còn thiếu kết quả riêng cho Student truy cập API quản trị, đăng nhập và sử dụng phiên sau khi Admin khóa tài khoản. |
| T09 · Từ chối tệp sai, cho thử lại khi xử lý lỗi, tệp hợp lệ đạt READY | [#21](TESTING_GUIDE.md#đối-chiếu-tiêu-chí-và-kết-quả-local) nhận TXT 10 MiB, vượt 1 byte trả 413, loại MIME giả và PDF hỏng. Upload trả 201 `UPLOADED`. [#24](TESTING_GUIDE.md#document-processing-core) kiểm trích xuất PDF/TXT, báo lỗi PDF scan, giữ bản gốc khi FAILED và cho thử lại 202. [Library](../../backend/tests/library.integration.test.ts) 7/7 và [Document Processing](../../backend/tests/document-processing.integration.test.ts) 12/12. | NOT RUN | NOT RUN | #24 chỉ đạt READY với vector giả đầy đủ. [#25 MOCK](TESTING_GUIDE.md#nghiệm-thu-thủ-công-trước-r-01) ghi PDF READY 6/6 vector và TXT sau thử lại READY 1/1. Cần chốt phạm vi validation và MIME được chấp nhận cho #38. |
| T10 · Khác chủ nhận 404, không đọc được tệp riêng | [#22](TESTING_GUIDE.md#đối-chiếu-tiêu-chí-và-kết-quả-local) trả 404 khi xem, sửa, tải, xóa khác chủ. Grant 60 giây dùng sai phiên hoặc đổi tài liệu trả 404. Thu hồi phiên khi đang đọc và thử lại đều trả 401. E02 ghi PDF tải về khớp hash, API khác chủ 404, UI không hiện nội dung của chủ khác. | NOT RUN | NOT RUN | Chỉ xác nhận trên kho tạm và kho Test. Cần bằng chứng quyền đọc, thu hồi và xóa trên kho riêng của môi trường triển khai. |
| T13 · Thiếu ngữ cảnh, chỉ dẫn chèn trong nguồn | [Tutor](../../backend/tests/tutor.integration.test.ts) 29/29. [#25](TESTING_GUIDE.md#embedding-và-retrieval) và [#27](TESTING_GUIDE.md#gia-sư-ai) giữ chỉ dẫn trong dữ liệu. E03 dùng MOCK. | NOT RUN | PASS 1 ca thiếu ngữ cảnh. | Chưa chạy lại tình huống chỉ dẫn chèn trên bản vá. Đánh giá mô hình thật thuộc #39. |
| T14 · Xử lý giới hạn và quá hạn | [AI](../../backend/tests/ai.integration.test.ts) 24/24. [#26](TESTING_GUIDE.md#shared-ai-service) và #27 ghi quota 429, timeout 504 và lỗi provider. | PASS lỗi 503 và phục hồi khi đã có lịch sử. | PASS 2 ca phân biệt hai nguyên nhân trả 429 và xử lý 503/504. | Chỉ kiểm provider giả. |
| T16 · Ẩn đáp án trước nộp và chỉ chấm một lần | [Quiz](../../backend/tests/quiz.integration.test.ts) 76/76. E03–E04 ghi player ẩn đáp án, `no-store` và nộp lặp giữ năm dòng. [#31](TESTING_GUIDE.md#quiz-attempts) mô tả kiểm tra DTO và rollback. | PASS nộp muộn và lặp khóa sau xóa. | PASS 5 ca DTO, chấm điểm, nộp lặp, đồng thời, rollback và 2 ca chung QR-09/11. | Kiểm qua API và DB. Không chạy lại giao diện trên bản vá. |
| T17 · Giữ snapshot và kết quả sau sửa hoặc xóa | E03–E04 ghi giữ kết quả sau sửa đề. [#32](TESTING_GUIDE.md#quiz-results) có QR-08 cùng AT-08/09 trong bộ Quiz. | PASS giữ cả hai lượt sau xóa. | PASS 2 ca sửa, đổi thứ tự và xóa nguồn cùng 2 ca QR-09/11 đã ghi ở T16. | Giới hạn ở các biến thể đã chọn. Hai ca chung chỉ tính một lần. |
| T22 · Chặn truy xuất, đánh dấu trích dẫn mất nguồn, dọn kho | [#22](TESTING_GUIDE.md#đối-chiếu-tiêu-chí-và-kết-quả-local) ghi dọn object và chunk. #25 chặn retrieval, #27 ghi ẩn trích dẫn khi mất nguồn. [Notes](../../backend/tests/notes.integration.test.ts) 8/8. | PASS chỉ gỡ liên kết còn trỏ đến nguồn cũ. | PASS 2 Tutor và 2 Notes. | Kho giả kiểm trạng thái xóa và dữ liệu liên kết. Còn thiếu đối chiếu dọn tệp thực tế cùng T10. |
| T25 · Không lộ bí mật hoặc dữ liệu riêng trong Git, chỉ cho phép tải đúng quyền | [R14](../milestones/m2/M2_A_ACCEPTANCE.md#ma-trận-hồi-quy-thủ-công) là kế hoạch kiểm diff. #22 và E02 chỉ có kết quả về tệp trong phạm vi T10. | NOT RUN | NOT RUN | Chưa thấy biên bản đã khử nhạy cảm cho diff #38 trên nền `cce1870` hoặc phạm vi lịch sử Git đã kiểm. Người phụ trách #38 cần xác nhận hai phần này và phối hợp người phụ trách lưu trữ xác nhận quyền trên kho triển khai. |

## Bàn giao theo Acceptance Criteria

Bảng dưới tách từng yêu cầu của [#38](https://github.com/anyl-mely/brainspace/issues/38). Với các mục đã có kết quả, Team Leader cần xác nhận phạm vi có thể dùng để nghiệm thu. Chỉ cần bổ sung bằng chứng cho phần chưa được xác nhận.

| Tiêu chí và yêu cầu | Kết quả có bằng chứng | Việc còn thiếu |
|---|---|---|
| **AC1 · Còn mở** · Khách và sai vai trò | [#21](TESTING_GUIDE.md#đối-chiếu-tiêu-chí-và-kết-quả-local) ghi upload thiếu phiên 401, ADMIN 403. [#19](TESTING_GUIDE.md#kết-quả-local) ghi cùng hai mã ở lộ trình. | Xác nhận phạm vi theo vai trò và tài nguyên. Bổ sung kết quả 403 cho Student gọi API Admin theo T03. |
| AC1 · Khác chủ | #22 và E02 xác nhận 404 trên tài liệu. E05 ghi người học khác đọc tệp hồ sơ bị từ chối 404, Admin tải đúng hash. | Chốt phạm vi tài nguyên được bao phủ bởi các biên bản này. |
| AC1 · Khóa tài khoản và thu hồi phiên | E01 xác nhận sau logout, E05 sau nâng quyền và #22 khi đang tải đều từ chối phiên cũ. | Xác nhận T02 từ hồ sơ cũ. Bổ sung T03 cho tài khoản bị khóa, gồm phiên đang hoạt động và lần đăng nhập sau khi khóa. |
| AC1 · Kho riêng và trích dẫn sau xóa | #22 chặn đọc khi `DELETING` và dọn object, chunk trên Test. T22 phiên 2 giữ hội thoại, ghi chú, ẩn trích dẫn và chặn hỏi trước lẫn sau khi gỡ nguồn. | Xác nhận vòng đời tệp trên môi trường triển khai, gồm tải đúng quyền, từ chối sau thu hồi, chặn truy cập khi xóa và dọn tệp. Cấu hình bucket riêng trên Supabase tự nó chưa chứng minh các hành vi này. |
| **AC2 · Còn mở** · Validation và MIME | T09 ghi nhận biên kích thước, MIME, chữ ký, xử lý và thử lại ở các mốc khác nhau. T13/T14 có kết quả khi thiếu ngữ cảnh, lỗi và quá hạn. | Chốt phạm vi validation và MIME theo bản được nghiệm thu. Bổ sung các kết quả còn thiếu của T01 về mật khẩu, OTP và grant. |
| AC2 · Tính duy nhất | [#22](TESTING_GUIDE.md#đối-chiếu-tiêu-chí-và-kết-quả-local) ghi tạo thẻ đồng thời với nhãn tương đương cho một 201 và hai 409. E01 ghi một Student đã xác minh mỗi email. | Bổ sung kết quả gửi yêu cầu trùng email đã xác thực, đối chiếu phản hồi 202 và số tài khoản theo T01. |
| AC2 · Yêu cầu lặp và giao dịch | T16/T17 xác nhận cùng khóa, nộp đồng thời, rollback và kết quả bất biến. T22 xác nhận không trùng ghi chú hay còn liên kết mồ côi. | Đã có kết quả cho các ca được chọn. Chờ xác nhận phạm vi áp dụng trong #38. |
| AC2 · DTO làm bài | E03–E04 ghi kết quả qua trình duyệt. T16 kiểm POST và GET ở 1 và 20 câu, không lộ đáp án hoặc lời giải, `private, no-store`. [PR #73](https://github.com/anyl-mely/brainspace/pull/73) và [PR #74](https://github.com/anyl-mely/brainspace/pull/74) thuộc các đợt Quiz trước. | Đã có bằng chứng API trên bản vá và giao diện ở mốc #37. Chờ xác nhận sử dụng hai mốc này. |
| AC2 · CORS | [Chrome cục bộ ngày 15/12](TESTING_GUIDE.md#kiểm-tra-kết-nối-khi-vite-và-express-chạy-khác-cổng) ghi preflight 204 với hai origin được phép sau sửa cấu hình, 403 ngoài danh sách. | Xác nhận origin được phép và bị từ chối ở môi trường phát hành. |
| AC2 · CSRF | [Hợp đồng M2](../milestones/m2/M2_AUTH.md#bảo-mật-và-giới-hạn) mô tả kiểm Origin và chính sách cookie. | Xác nhận biện pháp chống CSRF cho các luồng dùng cookie ở môi trường phát hành. |
| AC2 · HTTPS | [Hồ sơ vận hành](../quality/TECHNICAL_DEBT.md) còn để mở cấu hình triển khai. | Cần bằng chứng xác nhận HTTPS của môi trường phát hành. |
| AC2 · T25 | Chưa thấy biên bản quét bí mật và dữ liệu riêng trong diff và lịch sử Git. Kiểm tra SHA-256 và khoảng trắng chỉ xác minh tệp bàn giao. | Theo [phân công cơ sở](../project-management/PROJECT_ROADMAP.md#3-danh-mục-issue-và-lịch-kế-hoạch-cơ-sở), Dev A phụ trách #38. Cần biên bản đã khử nhạy cảm ghi mốc diff, phạm vi lịch sử, kết quả từng phần và người xác nhận. Quyền kho thuộc dòng AC1 về tệp riêng. |
| **AC3 · Còn mở** · Lỗi nghiêm trọng, rò rỉ và kiểm tra lại | [#37 E07](E2E_TEST_REPORT.md#e07-và-phân-loại-sự-cố) chưa phát hiện Critical/High trong phạm vi đã chạy. Hai phiên #38 không phát sinh lỗi sản phẩm từ 19 ca. | Team Leader và người phụ trách #38 cần đối soát danh sách lỗi và xác nhận toàn phạm vi không còn blocker Critical/High hoặc rò rỉ dữ liệu. Với lỗi có thật, cần mã lỗi, mức độ, ảnh hưởng, bằng chứng sửa và kết quả kiểm tra lại đã khử nhạy cảm. |

### Căn cứ phân loại sự cố

- **Công cụ và môi trường.** Phiên 1 đã xử lý lỗi bộ đọc schema và JSON. Cảnh báo TL-02 v1 thuộc cách đếm diff. Ở [E07](E2E_TEST_REPORT.md#e07-và-phân-loại-sự-cố), hai ca Embedding và một Tutor vượt 5 giây rồi đạt khi chạy riêng cả bộ. Chưa xác định nguyên nhân. RAG spike đạt 81/81 sau khi chuẩn hóa LF. Không có mã lỗi sản phẩm mới từ các mục này.
- **Kiểm tra lại đã ghi trong hồ sơ.** Ngày 16/12/2026, [#25 R-01](TESTING_GUIDE.md#kiểm-chứng-tự-động-sau-khi-sửa-r-01) từ 8 PASS và 2 FAIL lên 10/10 sau sửa kiểm tra nguồn. [#27 F-02](TESTING_GUIDE.md#hồi-quy-f-01-và-f-02) trên PostgreSQL Test với provider giả ghi cả bốn lời giải có nguồn hoặc trang giả bị từ chối 502, không lưu tin. Đây là kết quả trước #38. Hồ sơ không gán mức Critical/High cho các ca này.
- **Giới hạn kết luận.** [Technical Debt tại `1cd243d`](../quality/TECHNICAL_DEBT.md) ghi mức P1 đề xuất cho triển khai, SMTP, kho và audit. Cần phân biệt các ưu tiên rà soát lịch sử với danh sách blocker thực tế của #38. Các mã HTTP lỗi đúng kỳ vọng ở phiên 2 không phát sinh yêu cầu kiểm tra lại sau sửa.

## Trạng thái bàn giao

**Trạng thái GitHub đã ghi ở phiên 2 ngày 18/12/2026.** [#38](https://github.com/anyl-mely/brainspace/issues/38) còn mở, cả ba AC chưa được đánh dấu hoàn tất. Các phụ thuộc [#15](https://github.com/anyl-mely/brainspace/issues/15), [#22](https://github.com/anyl-mely/brainspace/issues/22) và [#27](https://github.com/anyl-mely/brainspace/issues/27) còn mở. [#31](https://github.com/anyl-mely/brainspace/issues/31) và [#33](https://github.com/anyl-mely/brainspace/issues/33) đã đóng. Trạng thái quản lý công việc không xác định kết quả kiểm thử. Đánh giá provider thật [#39](https://github.com/anyl-mely/brainspace/issues/39), triển khai [#40](https://github.com/anyl-mely/brainspace/issues/40) và hồi quy phát hành [#41](https://github.com/anyl-mely/brainspace/issues/41) thuộc các đợt riêng.

**Bàn giao phiên 1.** Team Leader đã xác minh độc lập 3 ca thuộc một phần của 4/11 mã. Bảy mã còn lại chưa chạy lại tại thời điểm đó. Kiểm tra bàn giao PASS với 288 liên kết nội bộ trong hai tài liệu, gồm 77 liên kết đến tiêu đề và 3 tham chiếu đến dòng khai báo ca mới. `git diff --check` và `git diff --cached --quiet` đều đạt. Đã kiểm tra riêng nội dung và khoảng trắng của báo cáo chưa theo dõi.

**Kiểm tra bàn giao phiên 2.** Đã kiểm 313 liên kết nội bộ trong hai tài liệu, gồm 79 liên kết đến tiêu đề và 19 tham chiếu dòng mã. Hai mục lượt chạy phiên 1 và phần CI của nhánh nền khớp bản sao. Báo cáo chưa được Git theo dõi nên đã kiểm tra riêng bảng, nội dung và khoảng trắng.

**Phiên 3 chờ Team Leader xem xét.** Đã sao lưu bản 158 dòng ngoài repo và chỉ cập nhật báo cáo này. Ba tệp test và [hướng dẫn kiểm thử](TESTING_GUIDE.md) giữ nguyên SHA-256 LF. Không chạy test, truy cập DB hay gọi dịch vụ thật. CI của thay đổi #38 **NOT RUN**. Giữ Feature Freeze, để ngỏ #38 và giữ staging trống. Review độc lập vẫn chờ theo [Git Workflow](GIT_WORKFLOW.md).

## Kiểm chứng INT-02 ngày 23/12/2026

**Phạm vi Windows.** Nhánh `test/38-security-data-integrity` từ [main sau #82 và #83](https://github.com/anyl-mely/brainspace/commit/6557a4b7da37729c765bc83693d3b224387adf5a). Giữ nguyên ba ca mới, báo cáo 188 dòng có TL-02 và một dòng liên kết vào hướng dẫn đã gộp. Không đổi mã ứng dụng. Kết quả dưới đây thay cho các mục còn thiếu *trong phạm vi đã kiểm*, giữ nguyên biên bản ngày 18/12 để đối chiếu.

### Môi trường và cách chạy lại

1. Dùng Git Bash, checkout LF, Node 24.23.0 và npm 11.21.3. Theo [hướng dẫn mục 1, 2 và 5](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates), chạy `npm ci` và `npm run check` ở từng gói. Frontend dùng `VITE_API_BASE_URL=http://localhost:3000/api/v1`. Không lấy biến từ Development hoặc dịch vụ thật.
2. Tạo riêng project Compose chỉ có `postgres-test`, volume mới, bí mật ngẫu nhiên và cổng trống. Xác minh nhãn project, volume, cổng, DB và role trước khi ghi. Chỉ khi DB mới và rỗng, chạy `db:generate`, `db:deploy`, `db:grant-local` với kết nối migration của `brainspace_migrator`, sau đó `db:seed` dữ liệu giả và `db:verify` bằng `brainspace_app`. Cả 11 migration khớp checksum. PostgreSQL 17.12, pgvector 0.8.7, `vector(768)`.
3. Từ `backend/`, chỉ truyền kết nối ứng dụng đã xác minh tại `127.0.0.1:5434/brainspace_test`, không truyền URL migrator. Dùng thư mục tạm, provider giả hoặc tắt AI và email giả. Chạy lệnh dưới đây rồi chạy lần lượt 13 tệp theo [thứ tự CI](../../.github/workflows/ci.yml). Chỉ đặt `BRAINSPACE_LONG_INDEX_TEST=1` ở lượt Embedding. Lưu thêm kết quả JSON theo ca bên ngoài Git.

```bash
export NODE_ENV=test BRAINSPACE_RUN_DB_TESTS=1
npm run test -- --no-file-parallelism tests/tutor.integration.test.ts \
  tests/quiz.integration.test.ts tests/notes.integration.test.ts -t INT-02
for suite in account instructor-application course learning-path library document-processing \
  embedding tutor flashcard quiz analytics ai notes
do
  (
    unset BRAINSPACE_LONG_INDEX_TEST
    if [ "$suite" = embedding ]; then export BRAINSPACE_LONG_INDEX_TEST=1; fi
    npm run test -- "tests/$suite.integration.test.ts"
  ) || break
done
```

### Kết quả trên Windows

| Lượt | PASS | FAIL | SKIPPED | Đối chiếu |
|---|---:|---:|---:|---|
| Backend mặc định | 457 | 0 | 387 | 27 tệp đạt, 13 tệp DB chạy riêng. Prisma validate, format, lint, typecheck và build đạt |
| Frontend | 501 | 0 | 0 | 39 tệp, format, lint, typecheck và build đạt |
| Bộ lọc INT-02 | 3 | 0 | 113 | Khớp đủ tên [T14](../../backend/tests/tutor.integration.test.ts#L629), [T16/T17](../../backend/tests/quiz.integration.test.ts#L619), [T22](../../backend/tests/notes.integration.test.ts#L285). Sau lượt này 33 bảng khớp trước khi chạy |
| 13 suite PostgreSQL | 387 | 0 | 0 | Cả 13 tiến trình Vitest trả 0. Embedding gia hạn 25 lease trong 191,6 giây, đủ 100 vector |

| Suite DB | PASS | Suite DB | PASS |
|---|---:|---|---:|
| Account | 3 | Tutor | 30 |
| Instructor Application | 24 | Flashcard | 40 |
| Course | 42 | Quiz | 77 |
| Learning Path | 25 | Analytics | 47 |
| Library | 7 | AI | 24 |
| Document Processing | 12 | Notes | 9 |
| Embedding | 47 | **Tổng DB** | **387** |

Lượt đọc lại theo tên ở 7 tệp Backend (71 PASS) và 8 tệp Frontend (109 PASS) nằm trong bộ mặc định. Ba ca mới nằm trong 387 ca DB. Không cộng lại các lượt chọn lọc, 19 ca lịch sử hay lượt đối chiếu JSON TL-02.

**Dọn dữ liệu.** Bộ đối chiếu ngoài repo ban đầu trả mã 1 vì so sánh tuyệt đối 33 bảng với mốc sau seed. 32 bảng giữ nguyên nội dung. Chỉ `course_content_events` tăng từ 0 lên 12 bản ghi `LESSON_MOVED`, tất cả trong khoảng chạy Course. [Thiết kế lưu vết](../design/DATABASE_DESIGN.md) giữ sự kiện sau khi xóa fixture và role ứng dụng không có quyền DELETE. Truy vấn chỉ đọc xác nhận đúng ngoại lệ này, không có kết nối khách khác. Đã gỡ container, volume và mạng của project Test riêng. Không xóa lẻ nhật ký.

### Đối chiếu 11 mã trên bản ứng viên

| Mã | Kỳ vọng và bằng chứng PASS trong phạm vi Test |
|---|---|
| T01 | [Account](../../backend/tests/account.integration.test.ts) kiểm OTP sai, hết hạn, tái sử dụng, grant sai mục đích hoặc dùng lại đều bị từ chối. Mật khẩu lưu hash, yêu cầu trùng trả 202, vẫn một user. EmailPages xử lý 202 và chặn bấm lặp. |
| T02 | Sai mật khẩu 401, đăng nhập đúng 200. Cookie refresh xoay vòng, logout 204, phiên cũ bị từ chối 401. |
| T03 | [Auth](../../backend/tests/auth-foundation.test.ts) và Account xác nhận khách 401, Student gọi Admin 403. Sau khóa, phiên cũ và đăng nhập đều 401, mở khóa đăng nhập 200. [Hồ sơ](../../backend/tests/instructor-application.integration.test.ts) IA04–06 kiểm thu hồi và quyền tệp. [Course](../../backend/tests/course.integration.test.ts) kiểm vai trò và chủ sở hữu. |
| T09 | [Library](../../backend/tests/library.test.ts) nhận TXT đúng 10 MiB, vượt ngưỡng 413, sai loại 415, dữ liệu hỏng 400. [Processing](../../backend/tests/document-processing.integration.test.ts) kiểm TXT/PDF, giữ bản gốc khi scan lỗi, thử lại và ghi đủ vector giả. [UI](../../frontend/src/features/library/Library.test.tsx) phản ánh lỗi và tải lại sau 202. |
| T10 | [Kho tạm](../../backend/tests/library.integration.test.ts) trả 404 cho chủ khác khi xem, sửa, xóa, xin tải và dùng grant. Chủ đúng nhận PDF khớp byte, `private, no-store`. Grant hết 60 giây trả 409, sau xóa trả 404. |
| T13 | [Tutor](../../backend/tests/tutor.integration.test.ts) giữ chỉ dẫn chèn trong dữ liệu, tách khỏi prompt. Thiếu ngữ cảnh trả `insufficient` không sinh câu trả lời. Từ chối trích dẫn bịa 502 và không lưu tin. |
| T14 | Phân biệt 429 do số yêu cầu đồng thời và quota ngày. Lỗi 503, timeout 504 không tạo tin dở. Qua 201 → 503 → 201 giữ hai cặp tin đúng thứ tự. [UI Tutor](../../frontend/src/features/tutor/Tutor.test.tsx) giữ nháp và không tự phát lại yêu cầu lỗi. |
| T16 | [Quiz](../../backend/tests/quiz.integration.test.ts) kiểm Player DTO không đáp án hoặc lời giải, unique và khóa lặp, nộp đồng thời, rollback khi ghi thất bại. [Attempt](../../frontend/src/features/quiz/Attempt.test.tsx) từ chối trường bị lộ hoặc ID lệch. |
| T17 | QR-08/09/11 và INT-02 giữ snapshot sau sửa hoặc xóa đề. Nộp muộn và lặp khóa sau xóa vẫn đúng hai lượt 50% và 100%. |
| T22 | [Embedding](../../backend/tests/embedding.integration.test.ts) chặn retrieval khi xóa. Tutor ẩn citation cả khi dọn lỗi, chặn hỏi 409. Library thử dọn lại, không còn tệp, document hay chunk. [Notes](../../backend/tests/notes.integration.test.ts) giữ hai ghi chú, chỉ gỡ liên kết còn trỏ nguồn cũ. |
| T25 | T10 và T22 xác minh quyền kho Test. Rà Git, hợp đồng HTTP và giới hạn ở phần dưới. |

### Hợp đồng HTTP và rà soát Git

- [CORS và HTTPS](../../backend/tests/app.test.ts) kiểm origin hợp lệ, preflight 204, từ chối origin ngoài danh sách 403 và từ chối cấu hình HTTP khi ở chế độ production. Account kiểm cookie `HttpOnly`, `SameSite=Lax`, path giới hạn và refresh thiếu Origin trả 403.
- Kiểm bổ sung ngoài Git bằng Supertest trên [router đã build](../../backend/src/modules/account/account.routes.ts) với cấu hình HTTPS giả, không có kết nối DB hoặc dịch vụ ngoài. POST refresh và logout thiếu Origin hoặc dùng origin lạ đều 403. Với origin cho phép và không có cookie, refresh 401, logout 204. Cookie xóa có `Secure`, `HttpOnly`, `SameSite=Lax` và `Path=/api/v1/auth`. OPTIONS 204. Đây là kiểm tra chính sách Origin chống CSRF tại ứng dụng, chưa đo TLS thực tế.
- Gitleaks 8.30.1, `--redact=100` và `--ignore-gitleaks-allow` cho Git. Quét `git --staged` gồm báo cáo mới và bốn tệp sửa so với `6557a4b`. Không có phát hiện trên diff. Quét lịch sử `--full-history --diff-merges=first-parent` từ `origin/main` tại `6557a4b`, đủ 98 commit. Remote công khai khi kiểm chỉ có main và không có tag. Bốn cảnh báo ở hai ví dụ JSON lặp lại qua hai commit đều là UUID `requestKey` dùng chống lặp theo chủ của [Learning Path](../../backend/src/modules/learning-path/learning-path.service.ts), khớp [schema](../../backend/src/modules/learning-path/learning-path.schemas.ts). Phân loại 4 dương tính giả, 0 bí mật được xác nhận. Rà thêm tên 499 đường dẫn lịch sử và nội dung thay đổi. Không suy rộng sang ref đã xóa, bản riêng hay nội dung nhị phân không được bộ quét phân tích.

### Kết luận theo phạm vi

| Tiêu chí | Kết quả và giới hạn |
|---|---|
| AC1 | **PASS trên Test** cho 401/403/404, khóa, thu hồi phiên, quyền kho riêng và trích dẫn sau xóa. Kho triển khai thực tế **NOT RUN**. |
| AC2 | **PASS trên bản ứng viên** cho validation, MIME, unique, idempotency, giao dịch, Player DTO, CORS, CSRF, cấu hình HTTPS và phạm vi Git nêu trên. Chưa xác nhận TLS, proxy hoặc cookie trên dịch vụ thật. |
| AC3 | **Không phát hiện blocker Critical/High hay rò rỉ trong phạm vi đã kiểm.** Đối chiếu 44 Issue ở mọi trạng thái, [biên bản E07](E2E_TEST_REPORT.md), [nợ kỹ thuật](../quality/TECHNICAL_DEBT.md) và kết quả chạy lại. Chờ Team Leader chốt danh sách lỗi và phạm vi nghiệm thu. |

R-01 của Embedding kiểm hai dạng chunk hỏng ở hai bước, đều từ chối trước dispatch và giữ trạng thái. F-02 của Tutor từ chối cả bốn phản hồi sai nguồn. Các ca từng dao động thời gian ở Embedding và Tutor đạt trong lượt đủ, chưa kết luận nguyên nhân dao động. Các ưu tiên P1 về vận hành từng ghi nhận không tự xác định mức độ của lỗi sản phẩm mới. Không phát sinh bug mới cần công bố trong phạm vi này.

**Chờ review.** #15, #22 và #27 còn mở, #31 và #33 đã đóng tại lần đối chiếu. Đánh giá Gemini thật (#39), triển khai và kiểm tra môi trường thật (#40), hồi quy phát hành (#41) và README (#42) theo dõi riêng. Chưa kết luận đủ điều kiện phát hành. Đối chiếu CI theo đúng SHA của PR, tách khỏi các số liệu Windows.
