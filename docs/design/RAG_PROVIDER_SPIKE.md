# RAG Provider Spike — BrainSpace 1.0

## 1. Thông tin chung

| Hạng mục | Nội dung |
|---|---|
| Project | BrainSpace 1.0 |
| Issue | #8 — S0-08 |
| Milestone | M1 — Foundation |
| Requirement | NFR-05 |
| Ngày thử nghiệm | 07/12/2026 |
| Runtime | Node.js 24.23.0 |
| Package Manager | npm 11.21.3 |
| SDK | @google/genai 3.7.0 |
| Language | TypeScript |
| Testing Framework | Vitest |
| Working Branch | milestone/m1-foundation |
| Checkpoint Commit | f02977f |
| Source Directory | spikes/rag-provider/ |
| Trạng thái | Technical verification — Finalizing |

### 1.1. Mục tiêu

Thử nghiệm và xác minh khả năng sử dụng Large Language Model, Embedding Model và Semantic Retrieval trước khi lựa chọn AI Provider chính thức cho BrainSpace 1.0.

### 1.2. Phạm vi thử nghiệm

- PDF/TXT Text Extraction.
- Text Chunking.
- Document Embedding.
- Query Embedding.
- Semantic Search.
- Document-scoped Retrieval.
- RAG Generation.
- Structured Output và Citation Validation.
- Provider Error Handling.
- Cost, Quota và Data Privacy Assessment.

Spike là cơ sở cho việc triển khai các chức năng AI trong những Milestone tiếp theo, không phải AI Tutor production hoàn chỉnh.

---

## 2. Quyết định kỹ thuật

### 2.1. AI Provider Configuration

| Thành phần | Quyết định |
|---|---|
| AI Provider | Google Gemini Developer API |
| Generation Model | gemini-3.5-flash-lite |
| Embedding Model | gemini-embedding-2 |
| Embedding Dimension | 768 |
| Embedding Format Version | gemini2-qa-v1 |
| SDK | @google/genai 3.7.0 |
| API Version | v1beta |
| Request Timeout | 30.000 ms |
| Automatic Retry | Disabled |
| Embedding Batch Size | 4 inputs |
| Concurrency | Sequential |
| Generation Output | Structured JSON |
| Runtime Validation | Zod |

### 2.2. Document Processing Configuration

| Thành phần | Quyết định |
|---|---|
| Supported File Types | PDF text, TXT UTF-8 |
| PDF Extraction Library | pdf-parse 2.4.5 |
| Fixture Generator | pdf-lib 1.17.1 |
| Maximum File Size | 10 MiB |
| Maximum PDF Pages | 100 |
| Chunking Strategy | Word-aware Character Chunking |
| Chunking Version | word-aware-char-v1 |
| Chunk Size | 420 Unicode code points |
| Chunk Overlap | Tối đa 80 Unicode code points |
| Maximum Chunks | 100/document |
| Maximum Extracted Text Length | 100.000 UTF-16 code units |
| Chunk Identity | Deterministic SHA-256 |
| Text Offset | UTF-16, end-exclusive |
| Page Metadata | Bảo toàn trang nguồn; TXT sử dụng null |

Chunk size và overlap là thông số thử nghiệm dành cho bộ fixture hiện tại. Cần đánh giá lại trên tài liệu thực tế trước khi áp dụng vào production.

### 2.3. Vector Database Configuration

| Thành phần | Quyết định |
|---|---|
| Database | PostgreSQL |
| Vector Extension | pgvector |
| ORM | Prisma ORM |
| Vector Column | vector(768) |
| Similarity Metric | Cosine Similarity |
| Search Strategy | Exact Vector Search |
| Experimental Top-K | 3 |
| Retrieval Scope | Selected Document |
| Minimum Similarity Threshold | Chưa áp dụng |
| Spike Storage | Local JSON, Git ignored |

PostgreSQL, Prisma và pgvector là lựa chọn thiết kế cho các Issue tiếp theo. Spike hiện tại thực hiện vector retrieval bằng TypeScript trên dữ liệu local; chưa kiểm chứng migration hoặc truy vấn pgvector thực tế.

Không so sánh trực tiếp các vector khác model, dimension hoặc embedding format version khi chưa xác minh khả năng tương thích.

### 2.4. RAG Pipeline

PDF/TXT → Text Extraction → Text Chunking → Document Embedding → Vector Storage → Query Embedding → Semantic Retrieval → Context Assembly → LLM Generation → Citation Validation → Answer.

---

## 3. Chi phí và quota

### 3.1. Cost Strategy

BrainSpace 1.0 áp dụng chiến lược Free-first trong giai đoạn phát triển và demo.

- Ưu tiên Gemini API Free Tier.
- Không chủ động kích hoạt billing trả phí.
- Không sử dụng dịch vụ Batch API trả phí.
- Kiểm soát số lượng requests và kích thước context.
- Tái sử dụng vector cache trong quá trình thử nghiệm.
- Dừng xử lý khi vượt quota.
- Không tự động chuyển sang paid provider.

**Ngân sách API mục tiêu: 0 USD.**

Chi phí dự kiến là 0 USD với điều kiện API project đủ điều kiện sử dụng Free Tier và các requests nằm trong hạn mức miễn phí.

### 3.2. Pricing Reference

Bảng giá Standard API tham chiếu ngày 07/12/2026:

| Model / Usage | Free Tier | Paid Tier / 1M tokens |
|---|---:|---:|
| Gemini 3.5 Flash-Lite — Input | 0 USD | 0,30 USD |
| Gemini 3.5 Flash-Lite — Output, gồm thinking tokens | 0 USD | 2,50 USD |
| Gemini Embedding 2 — Text Input | 0 USD | 0,20 USD |

Giá Paid Tier chỉ được ghi nhận để đánh giá khả năng mở rộng, không phải quyết định sử dụng dịch vụ trả phí.

Chi phí trên không bao gồm hosting, database, object storage hoặc các dịch vụ bên ngoài khác.

### 3.3. Rate Limits

| Model | RPM | TPM | RPD |
|---|---|---|---|
| gemini-3.5-flash-lite | Chưa xác minh | Chưa xác minh | Chưa xác minh |
| gemini-embedding-2 | Chưa xác minh | Chưa xác minh | Chưa xác minh |

Trong đó:

- RPM: Requests Per Minute.
- TPM: Tokens Per Minute.
- RPD: Requests Per Day.

Hạn mức được áp dụng theo API project, model và usage tier. Các giá trị thực tế cần được lấy trực tiếp từ Google AI Studio.

### 3.4. Billing Status

| Hạng mục | Trạng thái |
|---|---|
| Planned Usage Tier | Free Tier |
| Paid Billing | Không thuộc phạm vi được phê duyệt |
| Actual Project Tier | Chưa xác minh từ AI Studio |
| Actual API Expenditure | Chưa đối soát billing |
| Production Quota Policy | Hoàn thiện tại Issue #26 |

HTTP 200 hoặc service tier trong API response không đủ để chứng minh project đang sử dụng Free Tier.

### 3.5. References

- Pricing: https://ai.google.dev/gemini-api/docs/pricing
- Rate Limits: https://ai.google.dev/gemini-api/docs/rate-limits
- Active Quota: https://aistudio.google.com/rate-limit
- Terms of Service: https://ai.google.dev/gemini-api/terms
- Embeddings: https://ai.google.dev/gemini-api/docs/embeddings

---

## 4. Kết quả kiểm thử

### 4.1. Provider API Smoke Test

| Hạng mục | Expected | Actual | Result |
|---|---|---|---|
| Embedding API | HTTP 200 | HTTP 200 | PASS |
| Embedding Dimension | 768 | 768 | PASS |
| Embedding Latency | Trong timeout | 645 ms | PASS |
| Generation API | HTTP 200 | HTTP 200 | PASS |
| Generation Latency | Trong timeout | 771 ms | PASS |
| Gemini SDK Initialization | Successful | Successful | PASS |

Generation API trả về nội dung mong đợi trong smoke test ban đầu:

BrainSpace AI is ready.

Kết quả này xác minh khả năng kết nối provider, chưa phải kết quả RAG Generation.

### 4.2. Document Extraction

| Hạng mục | PDF | TXT |
|---|---|---|
| File | react-fundamentals.pdf | react-learning-notes.txt |
| File Size | 2.821 bytes | 586 bytes |
| Total Pages | 3 | N/A |
| Text Segments | 3 | 1 |
| Extracted Characters | 1.667 | 565 |
| Empty Pages | 0 | N/A |
| Extraction Latency | 71 ms | 0 ms (làm tròn) |
| Result | PASS | PASS |

Cả hai tài liệu đều là fixture tự soạn phục vụ BrainSpace testing, không chứa dữ liệu cá nhân hoặc tài liệu riêng tư.

### 4.3. Text Chunking

| Hạng mục | PDF | TXT | Tổng |
|---|---:|---:|---:|
| Source Characters | 1.667 | 565 | 2.232 |
| Generated Chunks | 6 | 2 | 8 |
| Characters after Chunking | 1.885 | 642 | 2.527 |
| Overlapping Characters | 218 | 77 | 295 |
| Chunking Latency | 0,84 ms | 0,11 ms | 0,95 ms |

Kết quả:

- Chunk Integrity Validation: PASS.
- Deterministic Chunk IDs: PASS.
- Page Metadata Preservation: PASS.
- Unicode and Offset Validation: PASS.
- Maximum Chunk Size Validation: PASS.

### 4.4. Embedding Service

| Hạng mục | Actual |
|---|---|
| Embedding Model | gemini-embedding-2 |
| Embedding Dimension | 768 |
| Document Vectors | 8 |
| Query Vectors | 1 |
| Total Vectors | 9 |
| Local Vector Export | PASS |
| Vector Store Validation | PASS |
| Source Chunk Integrity | PASS |

Vector cache được tạo vào thời điểm:

2026-12-07T04:40:25.168Z.

Local output: `spikes/rag-provider/dist/fixture-vectors.json`.

File vector cache không được đưa vào Git repository.

Latency và số lượng SDK calls của lần embedding toàn bộ fixture chưa có log đầy đủ trong bằng chứng nghiệm thu.

### 4.5. Semantic Retrieval

**Evaluation Question:**

What is the purpose of the useEffect hook in React?

**Actual Top-3 Ranking:**

| Rank | Document | Page | Chunk Index | Cosine Similarity |
|---:|---|---:|---:|---:|
| 1 | react-fundamentals | 3 | 4 | 0.760940 |
| 2 | react-fundamentals | 3 | 5 | 0.729622 |
| 3 | react-fundamentals | 2 | 3 | 0.660115 |

**Top-1 Chunk ID:**

`39418bff3dc22419c1e11e84b7d81e4f158a92838a14f69fe631b22626e3982a`

**Retrieved Source:**

> The useEffect hook synchronizes a React component with an external system.

Nguồn: react-fundamentals.pdf, trang 3, chunk index 4.

| Evaluation Metric | Actual | Result |
|---|---|---|
| Corpus Hit@3 | 1/1 | PASS |
| Document-scoped Hit@1 | 1/1 | PASS |
| Reciprocal Rank | 1.0 | PASS |
| Document Scope Validation | Valid | PASS |
| Corpus Retrieval Latency | 0,917 ms | Recorded |
| Scoped Retrieval Latency | 0,551 ms | Recorded |
| Additional AI API Requests | 0 | PASS |

Kết quả xác nhận hệ thống có thể truy xuất đúng đoạn văn bản nguồn bằng Semantic Search trên bộ fixture thử nghiệm.

Các chỉ số trên chỉ được đo trên một câu hỏi có đáp án, không đại diện cho chất lượng retrieval trên toàn bộ tài liệu người dùng.

### 4.6. RAG Generation and Citation Validation

| Hạng mục | Trạng thái |
|---|---|
| Generation Fixture Runner | Implemented |
| Context Assembly | Implemented |
| Structured JSON Output | Implemented |
| Zod Output Validation | Implemented |
| Citation Source ID Validation | Implemented |
| Citation Quote Verification | Implemented |
| TypeScript Compilation | PASS |
| Live RAG Generation | PASS |
| Live Citation Validation | PASS |
| Generated Answer | The purpose of the useEffect hook is to synchronize a React component with an external system. |
| Token Usage | 350 total (280 prompt, 70 candidate) |
| Generation Latency | 913 ms |

Generation fixture runner sử dụng Top-3 retrieved chunks và yêu cầu LLM trả về câu trả lời có trích dẫn.

Citation được kiểm tra dựa trên source ID và nội dung thực tế của chunk nguồn.

Việc kiểm tra quote tồn tại trong nguồn không tự đảm bảo rằng toàn bộ câu trả lời được nguồn hỗ trợ. Chất lượng grounding cần được kiểm tra riêng.

Lệnh nghiệm thu: `npm run rag`.

Live smoke test ngày 07/12/2026: PASS. JSON Output Validation: PASS. Citation Validation: PASS. Một citation hợp lệ từ react-fundamentals.pdf, trang 3, chunk index 4. serviceTier: standard (không chứng minh billing tier).

### 4.7. Automated Testing

| Test Suite | Passed | Total |
|---|---:|---:|
| Environment Configuration | 10 | 10 |
| Document Extraction | 12 | 12 |
| Text Chunking | 18 | 18 |
| Embedding Service | 17 | 17 |
| Semantic Retrieval | 24 | 24 |
| **Total** | **81** | **81** |

### 4.8. Quality Gate

| Verification | Result |
|---|---|
| npm ci | PASS |
| Prettier Format Check | PASS |
| TypeScript Typecheck | PASS |
| Automated Tests | 81/81 PASS |
| TypeScript Build | PASS |
| npm audit | 0 reported vulnerabilities |
| Document Extraction Smoke Test | PASS |
| Text Chunking Smoke Test | PASS |
| Embedding Vector Export | PASS |
| Semantic Retrieval Smoke Test | PASS |
| RAG Generation Smoke Test | PASS |

Kết quả npm audit phản ánh thời điểm kiểm tra, không phải bảo đảm tuyệt đối rằng dependencies không có rủi ro bảo mật.

### 4.9. Dependency Notes

- node-domexception là deprecated transitive dependency của Google Gen AI SDK.
- protobufjs có postinstall script chưa được cấp quyền.
- Không override hoặc chỉnh sửa dependency tree ngoài nhu cầu thực tế.
- Không tự động cấp quyền cho toàn bộ install scripts.
- Clean installation, automated tests và TypeScript build đã thành công trong môi trường thử nghiệm.

---

## 5. Bảo mật và xử lý lỗi

### 5.1. Secret Management

- API key chỉ được lưu trong .env local hoặc server environment.
- Không hard-code API key trong mã nguồn.
- Không đưa credentials vào Git repository.
- .env.example chỉ chứa tên biến và cấu hình không nhạy cảm.
- Không ghi API key hoặc provider credentials vào logs.
- node_modules, dist và vector cache được Git ignore.

### 5.2. Data Privacy

- Chỉ sử dụng tài liệu tự soạn hoặc có quyền xử lý hợp pháp.
- Không gửi dữ liệu cá nhân, bí mật, nhạy cảm hoặc tài liệu riêng tư tới Free Tier.
- Dữ liệu gửi qua dịch vụ miễn phí có thể được Google sử dụng để cải thiện sản phẩm và được nhân sự có thẩm quyền xem xét.
- Không commit tài liệu riêng tư của người dùng.
- AI Provider phải được gọi từ Backend, không gọi bằng API key công khai tại Frontend.
- Chỉ cung cấp chức năng AI cho người dùng trưởng thành đủ điều kiện và trong khu vực được hỗ trợ.
- Kiểm tra điều khoản provider trước khi mở chức năng AI cho người dùng thực tế.

Việc tích hợp Gemini Free Tier với tài liệu riêng tư trong production chỉ được phép sau khi có phương án xử lý dữ liệu phù hợp với điều khoản provider và yêu cầu bảo mật của BrainSpace.

### 5.3. Retrieval Authorization

Khi triển khai production, hệ thống phải:

- Xác thực người dùng.
- Kiểm tra quyền sở hữu tài liệu.
- Kiểm tra document status là READY.
- Giới hạn vector retrieval theo document ID được phép truy cập.
- Kiểm tra embedding model, dimension và format version.
- Không truy xuất tài liệu của người dùng khác.

Document-scoped filtering trong spike đã PASS. Authentication và owner authorization thực tế chưa thuộc phạm vi triển khai của spike.

### 5.4. Error Handling

| Error / Scenario | Handling Strategy |
|---|---|
| Invalid Input | Reject trước khi gọi provider |
| Invalid API Credentials | Trả lỗi xác thực provider |
| HTTP 429 | Dừng request và thông báo quota |
| Request Timeout | Dừng xử lý và trả lỗi có kiểm soát |
| HTTP 5xx | Thông báo provider không khả dụng |
| Invalid Vector Dimension | Reject embedding |
| Invalid Vector Values | Reject embedding |
| Incompatible Embedding Metadata | Reject retrieval |
| Invalid JSON Output | Reject generation response |
| Unknown Citation Source | Reject citation |
| Invalid Citation Quote | Reject generation response |
| Insufficient Evidence | Không bịa nguồn; trả thông báo thiếu thông tin |
| Prompt Injection | Xem document content là dữ liệu không đáng tin cậy |

Xử lý no-answer, prompt injection và provider reliability cần được kiểm thử đầy đủ trong các Issue AI và Integration tiếp theo.

---

## 6. Cấu trúc mã nguồn và tái tạo thử nghiệm

### 6.1. Source Structure

| Directory / File | Responsibility |
|---|---|
| fixtures/documents/ | Synthetic PDF/TXT fixtures |
| scripts/create-fixtures.mjs | Fixture generation |
| src/config/ | Environment configuration |
| src/providers/ | Gemini SDK initialization |
| src/documents/ | Document extraction and validation |
| src/chunking/ | Text chunking and metadata |
| src/embeddings/ | Embedding service and validation |
| src/retrieval/ | Cosine similarity and semantic retrieval |
| src/generation/ | RAG generation and citations |
| tests/ | Automated tests |
| probe.mjs | Provider API smoke test |
| .env.example | Environment configuration template |

### 6.2. Reproduction Steps

Thực hiện tại thư mục `spikes/rag-provider/`:

1. Sử dụng Node.js 24.23.0 và npm 11.21.3.
2. Chạy `npm ci`.
3. Sao chép .env.example thành .env.
4. Điền Gemini API key vào .env local.
5. Chạy `npm run fixtures`.
6. Chạy `npm run check`.
7. Chạy `npm run extract`.
8. Chạy `npm run chunk`.
9. Xác nhận Free Tier và quota còn lại.
10. Chạy `npm run embed`.
11. Chạy `npm run retrieve`.
12. Chạy `npm run rag`.

### 6.3. API Usage Classification

| Command | External AI API |
|---|---|
| npm run check | No |
| npm run fixtures | No |
| npm run extract | No |
| npm run chunk | No |
| npm run retrieve | No |
| npm run probe | Yes |
| npm run embed | Yes |
| npm run rag | Yes |

Có thể tái sử dụng vector cache hiện tại để chạy retrieval và generation mà không cần embedding lại toàn bộ tài liệu.

Nếu vector cache không còn tồn tại hoặc fixture đã thay đổi, cần tái tạo embedding sau khi kiểm tra quota.

---

## 7. Phạm vi chuyển giao

| Issue | Nội dung chuyển giao |
|---|---|
| #3 | Database model, vector(768), embedding metadata |
| #4 | API contract, AI response và error contract |
| #9 | PostgreSQL, pgvector, Prisma migration |
| #24 | Document extraction và processing lifecycle |
| #25 | Embedding service và owner-scoped vector retrieval |
| #26 | Shared AI service, quota và structured outputs |
| #27 | Grounded AI Tutor và citations |
| #28 | AI Learning Path Generation |
| #29 | AI Quiz Generation |
| #30 | AI Flashcard Generation |
| #39 | RAG evaluation, grounding và provider reliability |

Tái sử dụng các thành phần đã được kiểm chứng trong spike khi triển khai production, điều chỉnh theo database schema, security requirements và API contract chính thức.

Không cần xây dựng lại toàn bộ RAG pipeline từ đầu.

---

## 8. Acceptance Criteria

### AC1 — Document Extraction, Embedding and Retrieval

- [x] Sử dụng PDF/TXT có quyền xử lý.
- [x] Trích xuất nội dung tài liệu.
- [x] Tạo document embeddings thực tế.
- [x] Tạo query embedding thực tế.
- [x] Truy xuất đúng đoạn văn bản nguồn.
- [x] Bảo toàn metadata trang tài liệu.
- [x] Ghi nhận bằng chứng kiểm thử.

**Result: PASS.**

### AC2 — Provider Technical Assessment

- [x] Xác định generation model.
- [x] Xác định embedding model.
- [x] Xác minh embedding dimension.
- [x] Xác định request timeout.
- [x] Đánh giá khả năng lưu trữ và truy xuất vector.
- [x] Ghi nhận chi phí tham chiếu.
- [x] Ghi nhận chính sách xử lý dữ liệu.
- [ ] Xác minh usage tier và quota thực tế của API project.

**Result: PARTIAL — Pending quota verification.**

### AC3 — Security and Technical Decision

- [x] API key local được Git ignore.
- [x] Không đưa tài liệu riêng tư vào fixture.
- [x] Không đưa vector cache vào repository.
- [x] Ghi nhận quyết định kỹ thuật.
- [x] Ghi nhận phương án xử lý lỗi.
- [ ] Kiểm tra bảo mật lần cuối trước khi merge.

**Result: PARTIAL — Pending final repository review.**

---

## 9. Git and Milestone Integration

| Hạng mục | Trạng thái |
|---|---|
| Initial Spike Commit | f02977f |
| Remote Branch | milestone/m1-foundation |
| Git Push | PASS |
| Main Integration | Pending |
| Pull Request | M1 consolidated PR |
| Independent Review | Pending |
| Issue Closure | Pending |

Issue #8 được tích hợp vào Pull Request tổng hợp của M1 — Foundation, không tạo Pull Request riêng.

Giữ nguyên các Acceptance Criteria và Definition of Done của từng Issue trong Milestone.

---

## 10. Kết luận

Kết quả thực nghiệm xác nhận Google Gemini Developer API là ứng viên phù hợp để tiếp tục triển khai các chức năng AI của BrainSpace 1.0.

Quyết định kỹ thuật:

- Sử dụng gemini-3.5-flash-lite cho LLM Generation.
- Sử dụng gemini-embedding-2 cho Document và Query Embedding.
- Sử dụng embedding dimension 768.
- Sử dụng PostgreSQL và pgvector cho Vector Storage.
- Sử dụng cosine similarity và document-scoped retrieval.
- Áp dụng Structured JSON Output và Citation Validation.
- Áp dụng chiến lược Free-first có kiểm soát quota.
- Tái sử dụng các thành phần đã được kiểm chứng của RAG Spike.

**Kết quả đã xác minh:**

- Provider API Smoke Test: PASS.
- Document Extraction: PASS.
- Text Chunking: PASS.
- Embedding Vector Export: PASS.
- Semantic Retrieval: PASS.
- Automated Tests: 81/81 PASS.
- Source Code Push: PASS.

**Trạng thái tổng thể: CORE TECHNICAL VALIDATION PASSED — FINAL ACCEPTANCE PENDING.**

Các điều kiện còn lại trước khi đóng Issue #8:

- [ ] Xác nhận API project tier và quota thực tế.
- [x] Hoàn thành live RAG Generation và Citation Smoke Test đã bổ sung.
- [ ] Ghi nhận kết quả kiểm thử cuối cùng.
- [ ] Review và merge Pull Request tổng hợp M1.

Kết quả spike đủ cơ sở kỹ thuật để tiếp tục thiết kế Database Model và API Contract trên branch milestone/m1-foundation, nhưng chưa phải nghiệm thu hoàn chỉnh AI production hoặc toàn bộ Issue #8.