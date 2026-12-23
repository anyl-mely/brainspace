# Shared AI Service

[Issue #26](https://github.com/anyl-mely/brainspace/issues/26) · AI-03 · [AI-05, BR-11 và NFR-05](../../FUNCTIONAL_SPECIFICATION.md). Đây là dịch vụ nội bộ đã tích hợp qua PR #62 và các module sử dụng. [server.ts](../../backend/src/server.ts) nối Library #25, Tutor #27, Learning Path #28, Quiz #29 và Flashcards #30 khi được phép. Không cần khóa Gemini để chạy CRUD. [Spike #8](../design/RAG_PROVIDER_SPIKE.md) cung cấp baseline kỹ thuật, chạy độc lập với Backend.

**Điểm vào khi chạy local.** [aiConsumers](../../backend/src/modules/ai/index.ts) trả về tập rỗng khi `NODE_ENV=test` hoặc cả năm cờ đều tắt. Một cờ bằng `1` chỉ yêu cầu khởi tạo chức năng đó. [Cấu hình](../../backend/src/modules/ai/ai-config.ts) còn kiểm tra provider, khóa, xác nhận free tier, model, chiều và giới hạn. Khi cấu hình lỗi, API có thể vẫn chạy được CRUD. Readiness chỉ xác nhận DB. Xem [cờ theo chức năng](../../backend/README.md#shared-ai-service) và [điều kiện truyền dữ liệu](#quyền-riêng-tư-và-điều-kiện-bật).

## Contract cho module sử dụng

Tại nơi lắp ghép ứng dụng, dùng [createSharedAiService(db, env)](../../backend/src/modules/ai/index.ts) một lần khi được phép bật AI. Inject `AiService` vào module. Chỉ dùng identity do [authenticate](../../backend/src/modules/auth/auth.middleware.ts) nhận từ [session verifier](../../backend/src/modules/auth/session-verifier.ts). Module xác minh quyền trên tài nguyên, chọn dữ liệu tối thiểu được phép gửi và kiểm tra nghiệp vụ trước khi lưu. DTO của service không nhận userId, role, model hay quota.

| Hàm của [AiService](../../backend/src/modules/ai/ai.service.ts) | Input sau `identity` | Giá trị đã kiểm tra trong `AiResult.value` |
|---|---|---|
| `generateText` | `{ requestKey, prompt, context?, maxOutputTokens? }` | Chuỗi có nội dung, không bị ngắt |
| `generateStructured` | Cùng input và tham số thứ ba là Zod schema do Backend định nghĩa, thứ tư là guard tùy chọn | `z.output<typeof schema>` |
| `embed` | `{ requestKey, inputs: string[] }` | Một vector số hữu hạn, đúng chiều và norm khác 0 cho mỗi input, theo thứ tự |

Mỗi kết quả có thêm `tokenCount` và `modelVersion`, có thể là `null` nếu provider không báo. `service.metadata` cho biết provider, tên hai model, dimension và phiên bản định dạng. Phiên bản model thực thi có thể khác tên model cấu hình. Không suy ra phiên bản thực thi khi thiếu metadata.

Ví dụ với schema nội bộ và nội dung giả lập đã được phép gửi

```ts
const responseSchema = z.strictObject({
  label: z.string().trim().min(1).max(60),
  scores: z.array(z.int().min(0).max(10)).min(1).max(3),
})

const result = await ai.generateStructured(
  identity,
  { requestKey, prompt: 'Trả nhãn mẫu và hai điểm từ 0 đến 10.', maxOutputTokens: 128 },
  responseSchema,
)
```

Dùng một UUID v4 ngẫu nhiên cho mỗi thao tác logic và giữ nguyên khi gửi lại sau mất kết nối. Service chuẩn hóa chữ thường. Trùng `(userId, operation, requestKey)` ở bất kỳ trạng thái hoặc ngày nào trả 409. Bảng usage không chứa câu trả lời để phát lại. Module sử dụng tự đối soát kết quả nghiệp vụ trước khi chủ động tạo yêu cầu mới.

## Embedding và retrieval

[#25](https://github.com/anyl-mely/brainspace/issues/25) · Dev A phụ trách nội bộ. [Library](../design/API_SPECIFICATION.md#lập-chỉ-mục-ai) dùng phiên Bearer của chủ sở hữu. [Factory](../../backend/src/modules/ai/index.ts) chỉ khởi tạo AI cho indexing khi `AI_DOCUMENT_INDEXING_ENABLED=1`, ngoài Test, có `AI_GEMINI_FREE_TIER_CONFIRMED=1` và đủ cấu hình #26. Mặc định cả hai cờ bằng 0. Chưa được phép gọi Gemini thật. Mock chỉ được inject trong kiểm thử cô lập.

**Mở rộng tương thích #26.** `embed(identity, request, guard?)` giữ nguyên DTO và lời gọi hai tham số. Hàm nội bộ tùy chọn `guard(tx)` chỉ kiểm DB, không do client cung cấp. [Usage](../../backend/src/modules/ai/ai-usage.service.ts) gọi trong giao dịch dispatch sau khi khóa User, trước khi kiểm lại phiên và lấy giờ DB. #25 dùng hàm này để ngăn gửi nếu nguồn bị xóa, đổi trạng thái hoặc mất lease sau reservation. Khi từ chối, giải phóng reservation chưa dispatch với FAILED, không gọi HTTP. Không đổi cách tính quota, concurrency hoặc timeout. PostgreSQL và HTTP không có giao dịch chung. Khi phiên bị thu hồi hoặc nguồn vào DELETING sau commit dispatch nhưng trước transport, batch đã được phép vẫn có thể tới provider. Guard tiếp theo và commit/đọc lại sẽ chặn batch sau, ghi READY và trả nguồn không còn hợp lệ.

#25 chỉ trả claim về chờ xác nhận khi lần đặt chỗ đầu báo `CONCURRENCY_LIMIT` trước guard. Không suy trạng thái dispatch từ số vector nhận được. Giữ giới hạn hai request đồng thời theo user của #26. Hết chỗ ở batch sau, lỗi provider và timeout vẫn theo quy tắc FAILED tối đa ba lượt. Xem [contract HTTP](../design/API_SPECIFICATION.md#lập-chỉ-mục-ai).

[Định dạng đầu vào](../../backend/src/modules/library/embedding.ts) giữ đúng [spike #8](../../spikes/rag-provider/src/embeddings/embedding-service.ts). Dùng `title: <tiêu đề trim hoặc none> | text: <nội dung đoạn>` và `task: question answering | query: <câu hỏi trim>`. Kiểm toàn bộ đầu vào đã định dạng, tối đa 4.096 byte UTF-8 mỗi chuỗi. Gọi theo thứ tự, 1–4 input mỗi batch với UUIDv4 mới, không tự retry. Chỉ nhận `gemini-embedding-2`, 768 chiều, `gemini2-qa-v1`. Ghép vector theo vị trí trong phản hồi của provider. Kiểm số lượng, float32 và bình phương norm hữu hạn, dương trước khi dùng pgvector. [Vòng đời và transaction](../design/DATABASE_DESIGN.md#lập-chỉ-mục-và-truy-xuất).

### Bàn giao cho #27, #29 và #30

[createRetrievalService(db, ai)](../../backend/src/modules/library/retrieval.service.ts) dùng chung instance AI. Hàm này chỉ dùng nội bộ. [Tutor](#gia-sư-ai) gọi qua service.

```ts
const result = await retrieval.retrieve(identity, { documentId, question, topK: 3 })
```

- Chỉ một tài liệu READY thuộc người gọi. Câu hỏi sau trim dài 1–1.000 đơn vị UTF-16. `topK` nguyên 1–5, mặc định 3. Lỗi quyền và phiên giữ 401/403/404. Nguồn chưa sẵn sàng, không khớp dữ liệu #24, bị thay trong lúc truy xuất hoặc thiếu bất kỳ vector tương thích nào trả lỗi 409 `INDEX_NOT_READY`. Lỗi provider truyền qua `AiError`.
- Kết quả `{status:"context",chunks}` chứa `chunkId, content, similarity, chunkIndex, segmentIndex, page, startOffset, endOffset` của đoạn gốc. Gắn với `documentId` đã chọn. Trang PDF từ 1, TXT là null. Offset UTF-16 trong segment, đầu bao gồm và cuối loại trừ. Giới hạn 12.288 byte JSON cho cả mảng, giữ nguyên từng đoạn. Khi tạo prompt, tính lại toàn bộ ngân sách 24.576 byte kể cả escaping và schema.
- Không có đoạn đạt ngưỡng thì trả `{status:"no-context",chunks:[]}`. Mốc cosine 0,70 là lựa chọn tạm giữa fixture yếu 0,65 và phù hợp 0,75. [Kết quả test](../development/TESTING_GUIDE.md#embedding-và-retrieval) chỉ đo hành vi với vector kiểm soát. Chưa xác minh chất lượng ngữ nghĩa của Gemini hoặc ngưỡng production.
- #27 Tutor cần thông báo thiếu ngữ cảnh, kiểm citation theo tập đã truy xuất và kiểm quyền lại khi ghi hoặc mở nguồn. #29 Quiz và #30 Flashcards cần kiểm quyền và xác nhận dữ liệu trước khi gửi tiếp, dừng khi thiếu nguồn. Cả ba coi nội dung là dữ liệu không tin cậy, kiểm lại phiên, owner và READY ở lần sử dụng sau. Không đưa nội dung, câu hỏi hay vector vào log.

## Gia sư AI

[Server](../../backend/src/server.ts) dùng [aiConsumers](../../backend/src/modules/ai/index.ts) để cấp một instance cho các module đã bật. `AI_TUTOR_ENABLED=0`, `AI_LEARNING_PATH_GENERATION_ENABLED=0`, `AI_QUIZ_GENERATION_ENABLED=0`, `AI_FLASHCARD_GENERATION_ENABLED=0` và `AI_DOCUMENT_INDEXING_ENABLED=0` độc lập. Khi Test, thiếu cấu hình #26 hoặc thiếu xác nhận của người vận hành, server không khởi tạo provider. Các suite Test inject provider giả. Tutor kiểm tra `DEV_DOCUMENT_PROCESSING_FROM` trên ngày tạo tài liệu trước khi gửi. Xác nhận của người học cho chat tách biệt với lập chỉ mục.

[Service](../../backend/src/modules/tutor/tutor.service.ts) lấy nguồn từ hội thoại. Dùng cùng UUIDv4 cho EMBED của truy vấn và GENERATE_STRUCTURED. Unique theo user và operation giữ được cả lượt chỉ chạy embedding. Indexing vẫn tạo khóa riêng mỗi batch. Retrieval nhận kiểm tra nội bộ tùy chọn, dùng topK 3, ngưỡng 0,70 và trần JSON 12.288 byte của #25. `generateStructured(identity,request,schema,guard?)` chạy guard trong giao dịch dispatch như embed. Mọi lần gửi kiểm phiên, owner, liên kết, toàn bộ đoạn và chỉ mục, sau đó kiểm lại khi lưu. SUCCESS tại provider có thể không có cặp tin nhắn nếu quyền thay đổi hoặc DB lỗi.

[Prompt và kiểm chứng](../../backend/src/modules/tutor/answer.ts) dùng chỉ dẫn cố định. Context gồm JSON câu hỏi và tối đa ba chuỗi JSON chứa riêng mã S1–S3 và nội dung đoạn. Tên tệp, metadata, lịch sử, vector và ID nội bộ không được tự động đính kèm. Mọi nội dung người học nhập hoặc chọn đều là dữ liệu không tin cậy. Áp dụng giới hạn #26 kể cả JSON schema. Zod strict kiểm đồng bộ toàn bộ kết quả trước khi ghi SUCCESS. `answered` có nội dung và ít nhất một trích dẫn, mỗi mã xuất hiện một lần, quote có chữ hoặc ký tự hiển thị, tối đa 240 ký tự và khớp nguyên văn. Backend dựng nguồn từ đoạn thật. Đối chiếu quote chỉ chứng minh đoạn có tồn tại. Chất lượng ngữ nghĩa và khả năng kháng chỉ dẫn chèn của model thật chưa được đánh giá.

Khi không có context, bỏ qua generation. Model trả `insufficient` phải để trống câu trả lời và trích dẫn, vẫn tính lượt đã dispatch. Cả hai trường hợp lưu câu “Mình chưa tìm thấy đủ thông tin trong tài liệu để trả lời câu hỏi này.” cùng mảng rỗng. Lỗi hệ thống không ghi tin nhắn. [API và mã lỗi](../design/API_SPECIFICATION.md#gia-sư-ai).

## Tạo thẻ ghi nhớ

[FLASH-01](../design/API_SPECIFICATION.md#thẻ-ghi-nhớ) dùng cờ độc lập `AI_FLASHCARD_GENERATION_ENABLED=0`. [aiConsumers](../../backend/src/modules/ai/index.ts) cấp cùng instance cho các consumer được bật. CRUD và đọc lịch sử không cần khóa. Trong Test chỉ inject mock. Không dùng khóa thật trong CI.

1. Người học chọn một tài liệu READY đã lập chỉ mục và xác nhận trước khi gửi cho Google Gemini. [Service](../../backend/src/modules/flashcard/draft.ts) kiểm tra phiên, role, owner, ngày tạo theo `DEV_DOCUMENT_PROCESSING_FROM`, phiên bản, embedding và nội dung chunk bằng guard #25. Khóa phiên rồi tài liệu trong giao dịch ngắn. Kiểm tra trước mỗi dispatch, sau mỗi phản hồi kể cả lô cuối và khi xác nhận lưu. Không giữ khóa trong lúc chờ provider.
2. Không có ô focus trong #30. Lấy mẫu đều theo thứ tự tài liệu, tối đa bốn đoạn mỗi lô. Vị trí trong từng khoảng thay đổi theo số thứ tự lô. Tài liệu ngắn có thể lặp đoạn. Không gọi query embedding, không cam kết bao quát toàn văn. Mỗi chuỗi nguồn JSON chỉ có sourceId và nội dung. Có thể kèm một chuỗi câu hỏi đã tạo trong cùng bản nháp để giảm trùng lặp, giới hạn 4.500 byte sau escape. Coi dữ liệu này là không tin cậy.
3. Mỗi lô tối đa năm thẻ, thực hiện tuần tự, tối đa mười lượt cho 50 thẻ. Khóa UUIDv4 từng lô lấy từ SHA-256 của namespace, khóa gốc và chỉ số lô. Lặp khóa gốc gặp cùng reservation đầu tiên dù đổi count. Quota 20 lượt generation/ngày UTC, hai slot đồng thời dùng chung, timeout 30 giây mỗi dispatch. Từng lô giữ giới hạn #26 về prompt, context, 24.576 byte input, 1.024 token và 16.384 byte output. Kiểm tra hủy và mốc 300 giây ở biên lô và trong guard. Lượt đang gửi có thể chạy hết timeout riêng. Không tự gửi lại, không hoàn lượt đã dispatch.
4. Schema provider cho phép mảng rỗng khi thiếu căn cứ. Zod cục bộ yêu cầu đúng số thẻ, trường strict, chủ đề dạng nhãn, nguồn thuộc lô hiện tại và mặt trước duy nhất sau NFKC, gộp khoảng trắng, trim và chuyển chữ thường trên toàn bản nháp. Thiếu thẻ, trùng hay sai nguồn khiến lô FAILED trước khi ghi SUCCESS. Lô đã thành công vẫn giữ usage khi lô sau lỗi, tài liệu thay đổi hoặc người dùng hủy.
5. Backend dựng trang và đoạn xem trước từ chunk thật. Đúng mã nguồn chỉ chứng minh có đoạn đối chiếu. Người học kiểm tra ý nghĩa và được phép sửa thẻ. Không yêu cầu model sao chép quote. Không ghi nội dung hay chữ ký vào log. Quy tắc quote nguyên văn của Tutor vẫn giữ nguyên.

## Quiz Core

[AI-06](../design/API_SPECIFICATION.md#quiz-core) dùng `AI_QUIZ_GENERATION_ENABLED=0` mặc định. Cờ độc lập với indexing, Tutor và Flashcards. CRUD không yêu cầu khóa. [Bộ tạo bản nháp](../../backend/src/modules/quiz/draft.ts) nhận xác nhận gửi đến Google Gemini cho mỗi lần tạo từ một tài liệu READY, không nhận prompt hay đoạn do client cung cấp.

1. [Kiểm nguồn chung với Flashcards](../../backend/src/modules/library/draft-source.ts) khóa phiên, user và tài liệu, kiểm owner, revision, mốc DEV_DOCUMENT_PROCESSING_FROM và [toàn bộ index #25](../../backend/src/modules/library/index-source.ts). Kiểm lại snapshot trong giao dịch dispatch của từng lượt và sau mỗi phản hồi. Không giữ giao dịch trong lúc chờ mạng.
2. Mỗi nhóm lấy mẫu tối đa bốn đoạn phân bố theo thứ tự tài liệu, có thể lặp đoạn với nguồn ngắn. Không gọi EMBED. Context chứa mã ngắn, nội dung và danh sách hữu hạn câu đã sinh để hạn chế lặp. Mẫu không bảo đảm bao quát toàn bộ tài liệu. Coi mọi context là dữ liệu không tin cậy.
3. Tạo tuần tự tối đa hai câu mỗi lượt, tối đa mười lượt. Khóa UUIDv4 dẫn xuất theo `quiz-generation/v1`, khóa gốc và chỉ số nhóm từ 0. Mỗi dispatch tính một lượt trong 20 lượt mỗi người mỗi ngày UTC, tối đa hai thao tác đồng thời. Giữ prompt 8.192 byte, tám context, JSON đầu vào 24.576 byte, đầu ra 16.384 byte và 1.024 token. Timeout từng lượt 30 giây. Mốc dừng 300 giây trên server và 310 giây trên client. Dừng hoặc mất kết nối ngăn nhóm kế tiếp và loại kết quả muộn, không bảo đảm hủy lượt đã gửi hay hoàn hạn mức.
4. [Zod strict](../../backend/src/modules/quiz/quiz.schemas.ts) chạy trong `generateStructured` trước SUCCESS. Sai số câu, trùng prompt kể cả giữa nhóm, đáp án lỗi, nhãn dạng UUID, mã nguồn ngoài nhóm hay trường lạ đều làm lượt thất bại. Dừng toàn bộ, không tự thử lại và không trả một phần. Chỉ server dựng trang và trích đoạn từ chunk thật. Không thay đổi quy tắc quote của Tutor.
5. HMAC-SHA256 miền `quiz-source/v1` ràng buộc owner, ID và phiên bản tài liệu cùng danh sách ID chunk theo thứ tự. #24 dẫn xuất ID từ nội dung và vị trí, #25 kiểm lại theo văn bản gốc. Lúc xác nhận, so chữ ký bằng `timingSafeEqual` trong giao dịch lưu. Chữ ký chỉ xác nhận nguồn, không bảo đảm nội dung đã sửa hay tính đúng đắn ngữ nghĩa. Chưa đánh giá Gemini thật.

## AI Learning Path

[PATH-02](../design/API_SPECIFICATION.md#ai-learning-path) dùng cờ riêng `AI_LEARNING_PATH_GENERATION_ENABLED=0`. [Bộ sinh](../../backend/src/modules/learning-path/draft.ts) gọi `generateStructured` một lần khi người học đồng ý. Chỉ dùng prompt cố định và một context JSON chứa mục tiêu, trình độ, số ngày, phút/ngày. Coi mục tiêu là dữ liệu không tin cậy. Không lấy hồ sơ, tài liệu, lịch sử, embedding hoặc kết quả phân tích. Guard kiểm phiên và role lúc dispatch, kiểm lại trước khi trả bản nháp. Gọi mạng ngoài transaction.

Giữ trần prompt 8.192 byte, JSON đầu vào 24.576 byte gồm schema, đầu ra 16.384 byte và 1.024 token. Giới hạn 1–8 chặng ngắn để giảm rủi ro bị cắt. [Schema thực thi](../../backend/src/modules/learning-path/learning-path.schemas.ts) kiểm cả tổng phút trong Shared AI Service. JSON, cấu trúc hoặc ngân sách sai sau dispatch dẫn đến FAILED. Giữ 20 lượt generation/người/ngày UTC, hai thao tác đồng thời và timeout 30 giây. Client đợi tối đa 45 giây cho generate. Hủy sau dispatch không hoàn lượt. Tạo lại cần xác nhận và khóa mới. Lưu, gửi lại bản đã sửa và đọc kết quả không dùng AI. Kiểm thử mock chỉ xác nhận hợp đồng và hành vi, chất lượng ngữ nghĩa của model thật chưa được đánh giá.

## Provider và giới hạn

[Contract AiProvider](../../backend/src/modules/ai/ai-provider.ts) có hai hàm `generate(input, signal, dispatch)` và `embed(inputs, signal, dispatch)`. Adapter phải gọi `dispatch(() => send())` đúng một lần khi payload sẵn sàng. Chỉ hàm `send` được phép gọi mạng. `generate` nhận thêm JSON Schema khi cần structured output. Adapter chỉ cung cấp `value` khi kết quả hoàn chỉnh, có thể kèm token và phiên bản. Khi đổi provider, thay adapter và cấu hình tại factory, giữ quy tắc đặt chỗ và kiểm kết quả. Module sử dụng không gọi SDK trực tiếp.

[Gemini adapter](../../backend/src/modules/ai/gemini.provider.ts) dùng Google Gemini Developer API v1beta và [@google/genai 3.7.0](../../backend/package.json). Generation dùng `gemini-3.5-flash-lite`. Adapter tách prompt và context, đặt chỉ dẫn coi context là dữ liệu không tin cậy, bỏ phần suy nghĩ và yêu cầu đúng một candidate kết thúc bằng `STOP`. Embedding dùng `gemini-embedding-2`, 768 chiều, metadata `gemini2-qa-v1` theo [spike](../design/RAG_PROVIDER_SPIKE.md#21-ai-provider-configuration). Adapter chuyển nguyên từng chuỗi đã định dạng. Quy ước tạo chuỗi theo nghiệp vụ và kiểm tra tương thích trước khi dùng vector thuộc module sử dụng. Dịch vụ không đọc tài liệu, không ghi vector và không làm retrieval.

| Giới hạn kỹ thuật ban đầu | Giá trị |
|---|---|
| Prompt | Tối đa 8.192 byte UTF-8 |
| Context | Tối đa 8 chuỗi. Toàn bộ input generation sau JSON serialization gồm prompt, context, giới hạn output và schema tối đa 24.576 byte |
| Output | 1–1.024 token, mặc định 1.024. Kiểm lại khi provider báo số token đầu ra. Văn bản tối đa 16.384 byte UTF-8 trước khi parse |
| Embedding | 1–4 chuỗi mỗi lần, tối đa 4.096 byte UTF-8 mỗi chuỗi |
| Timeout | 30.000 ms kể từ dispatch |
| Concurrency | 2 chỗ cho mỗi user trên cả ba operation, gồm cả reservation đang chuẩn bị |

Giới hạn byte là kiểm tra cục bộ trước khi đặt chỗ. Không dùng số byte để suy đoán token tính phí. Model và provider có giới hạn riêng. [Cấu hình](../../backend/src/modules/ai/ai-config.ts) và [mẫu môi trường](../../backend/.env.example) giữ baseline cố định cho adapter đầu tiên.

### Structured output

[Validator](../../backend/src/modules/ai/structured-output.ts) chuyển Zod schema sang JSON Schema ở chế độ input trước khi đặt chỗ. Dùng `z.strictObject` cả ở cấp gốc và trong mảng hoặc object lồng nhau. Đặt giới hạn độ dài, số phần tử và miền giá trị theo nghiệp vụ. Schema không biểu diễn được hoặc tự bỏ field lạ sẽ bị từ chối. Chỉ truyền schema do Backend kiểm soát và dùng refinement đồng bộ.

Gemini nhận `application/json` và `responseJsonSchema`. Provider có thể giới hạn tập từ khóa JSON Schema hỗ trợ. Sau khi nhận kết quả, service parse JSON rồi chạy lại Zod, kể cả các ràng buộc cục bộ. JSON hỏng, dư hoặc thiếu trường bắt buộc, sai kiểu hay vượt giới hạn đều thất bại. Không tự sửa JSON, không trả bản nháp dở dang. Schema hợp lệ không đảm bảo nội dung đúng sự thật hoặc có quyền truy cập. Module sử dụng phải kiểm tra nguồn, liên kết, quyền và các quy tắc nghiệp vụ riêng.

[Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) hỗ trợ structured output. SDK 3.7.0 gửi nguyên `responseJsonSchema` vào `generationConfig` của `generateContent` v1beta cùng `responseMimeType`. Không đặt thêm `responseSchema`. [Tập từ khóa Google công bố](https://ai.google.dev/gemini-api/docs/generate-content/structured-output) có `maxItems` và `additionalProperties`, không bảo đảm thực thi `maxLength`. Zod tiếp tục kiểm tra độ dài, trường dư, ID nguồn trong context và quote nguyên văn trước khi ghi SUCCESS.

## Quota Policy v1.0

Team Leader đã duyệt 20 lượt generation **đã bắt đầu dispatch** mỗi user mỗi ngày UTC. `GENERATE_TEXT` và `GENERATE_STRUCTURED` dùng chung quota. Chat sau này phải đi qua một trong hai hàm này. `EMBED` ghi usage và token riêng, dùng chung giới hạn đồng thời, không trừ lượt generation. Cấu hình chỉ chấp nhận các giá trị đã duyệt cho `AI_DAILY_REQUEST_LIMIT`, `AI_MAX_CONCURRENT_REQUESTS` và `AI_TIMEOUT_MS`.

| Trạng thái | `dispatchedAt` | Chiếm chỗ | Trừ quota generation |
|---|---|---|---|
| Input hoặc cấu hình bị từ chối trước khi đặt chỗ | Không tạo bản ghi | Không | Không |
| PENDING, đang chuẩn bị | NULL | Có | Không |
| FAILED do lỗi nội bộ, hết hạn, lỗi xác thực hoặc bị từ chối trước khi gửi | NULL | Không | Không |
| PENDING, đã bắt đầu gửi | Có | Có | Một lượt |
| SUCCESS sau dispatch | Có | Không | Một lượt |
| FAILED sau dispatch, gồm timeout, lỗi provider, phản hồi sai hoặc recovery | Giữ nguyên | Không | Một lượt |

### Vòng đời yêu cầu

[Usage service](../../backend/src/modules/ai/ai-usage.service.ts) dùng hai transaction ngắn ở mức `READ COMMITTED`. Mỗi transaction khóa hàng User bằng `FOR NO KEY UPDATE`, [kiểm lại](../../backend/src/modules/auth/require-role.ts) sessionId, userId, thời hạn, thu hồi, tài khoản ACTIVE đã xác minh email và role STUDENT hoặc INSTRUCTOR. Lấy `clock_timestamp()` của PostgreSQL sau khi chờ khóa. Không giữ transaction trong lúc gọi mạng.

1. **Reservation.** Kiểm tra input, key trùng, số lượt đã dispatch và chỗ đồng thời. Dọn yêu cầu hết hạn trước khi đếm chỗ. Ghi `PENDING` với `createdAt` và `dispatchedAt = NULL`. Commit chỉ giữ một trong hai chỗ. Có thể có hai reservation cùng chờ lượt thứ 20.
2. **Dispatch.** Adapter chuẩn bị payload cục bộ. Với Gemini, SDK gọi hàm `fetch` do adapter cung cấp. Ngay trước HTTP, callback `dispatch` lấy lại khóa, đối chiếu đúng reservation chưa dispatch và chưa hết hạn. Đếm các lượt generation theo `dispatchedAt` từ 00:00 UTC đến trước 00:00 hôm sau, bất kể status. Dùng cùng mốc thời gian cho cửa sổ quota và giá trị cập nhật. Chỉ ghi nếu hàng vẫn `PENDING` và `dispatchedAt IS NULL`. Quyết định quota và timestamp commit nguyên tử. Yêu cầu tranh lượt thua nhận 429, hủy reservation chưa dispatch và không gửi HTTP.
3. **Kết thúc.** Sau commit dispatch, gọi transport một lần và bắt đầu timeout 30 giây. Kiểm tra kết quả trước khi chuyển sang `SUCCESS`. Lỗi sau dispatch chuyển sang `FAILED` và giữ nguyên timestamp. Chỉ trả kết quả khi đã ghi trạng thái cuối. Ghi `totalTokenCount` nếu có, kể cả khi output bị loại. Nếu embedding thiếu tổng nhưng đủ thống kê từng input thì cộng các số đó. Thiếu số liệu ghi `null`. Không ghi prompt, output, vector hoặc raw error.

**Giới hạn của mốc dispatch.** `dispatchedAt` ghi thời điểm Backend bắt đầu bàn giao yêu cầu cho transport. Dấu thời gian không chứng minh provider đã nhận, xử lý thành công hoặc tính phí. PostgreSQL và HTTP không thể commit cùng nhau. Nếu tiến trình dừng giữa commit và gửi HTTP, lượt đã đánh dấu vẫn được tính. Nếu kết quả commit chưa rõ, service không gửi lại, chỉ hủy hàng còn NULL và để recovery xử lý hàng đã đánh dấu. Không hoàn quota đã dispatch.

### Recovery và tranh chấp

Reservation chưa gửi hết hạn sau 120 giây tính từ `createdAt`. Với request đã gửi, cửa sổ recovery 120 giây tính từ `dispatchedAt` để giữ chỗ cho transport còn hoạt động khi phần chuẩn bị kéo dài. Deadline phía service hủy yêu cầu treo. Với hàng còn lại sau sự cố, lần đặt chỗ hợp lệ tiếp theo của user hoặc `recoverExpired(actor)` chuyển hàng quá hạn từ `PENDING` sang `FAILED`. Không có tiến trình quét nền. Hàng có thể vẫn hiện PENDING lúc user không hoạt động, nhưng không chặn chỗ ở lần đặt tiếp theo.

Hủy trước dispatch chỉ cập nhật hàng còn NULL. Ghi kết quả sau dispatch yêu cầu timestamp đã có. Recovery kiểm tra lại hạn ở câu lệnh update. Cả ba chỉ cập nhật hàng còn PENDING. Khi hai worker cùng recovery hoặc completion đến muộn, chỉ một lần chuyển trạng thái thành công. Các hàng terminal không bị ghi đè, requestKey không được dùng lại.

### Migration và dữ liệu lịch sử

[Migration 20261215_ai_usage_dispatch](../../backend/prisma/migrations/20261215_ai_usage_dispatch/migration.sql) thêm `dispatched_at TIMESTAMPTZ(3)` cho phép NULL vào [AiUsageLog](../../backend/prisma/schema.prisma) và index `(user_id, operation, dispatched_at)`. Giữ [unique requestKey và index createdAt](../../backend/prisma/migrations/20261207_init/migration.sql). Không có giá trị mặc định hoặc backfill. Không đủ bằng chứng suy ra dispatch từ status hoặc thời điểm đặt chỗ cũ. Dữ liệu lịch sử giữ NULL và không trừ quota. Chỉ dùng phiên bản service này trên DB đã áp dụng migration.

## Timeout và lỗi

Một reservation có tối đa một lần gọi SDK. Tắt retry tự động (`attempts: 1`) và tự tiếp tục generation (`automaticContinuation: false`). Chưa có bảo đảm idempotency từ provider để thử lại lỗi transient, 429 hay timeout một cách an toàn. Service đặt deadline, gửi AbortSignal và bỏ kết quả muộn ngay cả khi adapter không tuân thủ hủy. Hủy phía client không xác nhận dừng xử lý ở xa.

[AiError.reason](../../backend/src/modules/ai/ai-error.ts) dùng nội bộ. Khi lỗi được trả trực tiếp qua Express, [error handler](../../backend/src/middlewares/error-handler.ts) chỉ trả mã, thông báo cố định và requestId theo [REST contract](../design/API_SPECIFICATION.md#error-codes).

| Lý do nội bộ | HTTP | Mã công khai |
|---|---|---|
| INVALID_INPUT | 400 | VALIDATION_ERROR |
| DUPLICATE_REQUEST | 409 | CONFLICT |
| RESERVATION_EXPIRED | 409 | INVALID_STATE |
| QUOTA_EXCEEDED | 429 | AI_QUOTA_EXCEEDED |
| CONCURRENCY_LIMIT, PROVIDER_RATE_LIMITED | 429 | RATE_LIMITED |
| AI_CONFIGURATION_ERROR | 500 | INTERNAL_ERROR |
| INVALID_PROVIDER_RESPONSE, INVALID_STRUCTURED_OUTPUT | 502 | AI_INVALID_RESPONSE |
| PROVIDER_UNAVAILABLE, USAGE_UNAVAILABLE | 503 | SERVICE_UNAVAILABLE |
| PROVIDER_TIMEOUT | 504 | UPSTREAM_TIMEOUT |

Lỗi phiên giữ 401 và lỗi role giữ 403. Không chuyển tiếp raw error, stack, nội dung phản hồi hay thông tin xác thực.

### Chẩn đoán lỗi Gemini

- [Adapter](../../backend/src/modules/ai/gemini.provider.ts) chỉ ghi `gemini_upstream_failure` khi đã vào transport và lời gọi SDK ném lỗi. `httpStatus` lấy từ HTTP response, null nếu chưa nhận được response. [Bộ lọc](../../backend/src/modules/ai/gemini-diagnostics.ts) chỉ trả mã RPC và nhãn đã định sẵn. `hint` giúp khoanh vùng, không đủ để kết luận nguyên nhân. Không ghi exception, header, URL, prompt, nội dung, ID hay payload.
- `ai_response_rejected` phân biệt candidate chưa hoàn chỉnh, metadata, giới hạn đầu ra, JSON và Zod. Với Tutor, `check` có thể là `ANSWER`, `CITATIONS`, `SOURCE` hoặc `QUOTE`. Chỉ ghi lỗi Zod đầu tiên. `SOURCE` báo mã nguồn ngoài context. `QUOTE` báo ít nhất một trích dẫn không khớp nguyên văn với đoạn mang mã nguồn tương ứng. Không ghi giá trị hay đường dẫn lỗi do model cung cấp.
- 503 ở UI có thể đến từ các nhánh khác nhau. Ví dụ HTTP 400 hoặc 503 từ Gemini đều có thể thành `PROVIDER_UNAVAILABLE`. Đối chiếu mốc dispatch, kết quả usage và sự kiện của đúng lần gửi. Không suy ra mã upstream từ `FAILED`, thời gian phản hồi hoặc `tokenCount` null. Không tự gửi lại.

## Quyền riêng tư và điều kiện bật

Giữ `AI_GEMINI_FREE_TIER_CONFIRMED=0` và không cung cấp key cho CI. Chỉ đặt `1` sau khi người phụ trách xác minh tier, hạn mức dự án, quyền dùng dữ liệu và cách giữ key an toàn. Cờ là xác nhận của người vận hành, không kiểm tra billing hay bảo đảm miễn phí. Dịch vụ không kích hoạt billing. Xem [đối chiếu lượt Tutor trên Development](../development/TESTING_GUIDE.md#đối-chiếu-gemini-trên-development).

Theo [đánh giá quyền riêng tư của spike](../design/RAG_PROVIDER_SPIKE.md#52-data-privacy), dữ liệu gửi tới dịch vụ miễn phí có thể được dùng để cải thiện sản phẩm và được con người xem xét. Chỉ dùng fixture tổng hợp được phép. Không gửi dữ liệu cá nhân, tài liệu riêng tư hay bí mật. Trước khi đưa AI vào sản phẩm, cần duyệt điều khoản và hiển thị thông báo cho người dùng về dữ liệu được gửi, mục đích, bên nhận và giới hạn xử lý. Kiểm tra ownership và trạng thái tài nguyên tại consumer. Không ghi key, prompt, context, kết quả hoặc thông tin cá nhân vào log.

Xem [kiểm thử và đối chiếu AC](../development/TESTING_GUIDE.md#shared-ai-service). Cần review contract và xác minh điều kiện truyền dữ liệu trước khi cho phép gọi thật.
