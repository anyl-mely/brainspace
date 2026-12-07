
# RAG Provider Spike

## 1. Thông tin

- Issue: #8 - S0-08
- Milestone: M1 - Foundation
- Ngày thử nghiệm: 07/12/2026
- Runtime: Node.js 24.23.0 / npm 11.21.3
- SDK: @google/genai 3.7.0
- Mục tiêu: xác minh LLM, embedding và semantic retrieval.

## 2. Quyết định kỹ thuật

- Provider: Google Gemini Developer API.
- Generation model: gemini-3.5-flash-lite.
- Embedding model: gemini-embedding-2.
- Embedding dimension: 768.
- Embedding format: gemini2-qa-v1.
- Database: PostgreSQL + pgvector.
- Vector column đề xuất: vector(768).
- Similarity metric: cosine similarity.
- Retrieval: exact search, giới hạn theo tài liệu.
- Top-K thử nghiệm: 3.
- Chunk size thử nghiệm: 420 Unicode code points.
- Chunk overlap: tối đa 80 code points.
- Timeout: 30000 ms/request.
- Auto retry: tắt trong spike.
- Xử lý tuần tự, tối đa 4 embedding inputs mỗi nhóm.

## 3. Chi phí và quota

Chiến lược: Free-first, không kích hoạt billing trả phí.

Chi phí API dự kiến trong Free Tier: 0 USD.

Quota thực tế của API project:

| Model | RPM | TPM | RPD |
|---|---|---|---|
| gemini-3.5-flash-lite | TODO | TODO | TODO |
| gemini-embedding-2 | TODO | TODO | TODO |

Trạng thái Free Tier/Billing: TODO - xác nhận từ AI Studio.

Quota được áp dụng theo project và có thể thay đổi.
Quota production cần được chốt tại Issue #26.

Nguồn:
- https://ai.google.dev/gemini-api/docs/pricing
- https://ai.google.dev/gemini-api/docs/rate-limits
- https://ai.google.dev/gemini-api/terms

## 4. Kết quả kiểm thử

| Hạng mục | Kết quả |
|---|---|
| Embedding API smoke | PASS - HTTP 200, 645 ms |
| Generation API smoke | PASS - HTTP 200, 771 ms |
| Embedding dimension | PASS - 768 |
| PDF extraction | PASS - 3 trang, 1667 ký tự |
| TXT extraction | PASS - 565 ký tự |
| Text chunking | PASS - 8 chunks |
| Chunk integrity | PASS |
| Deterministic chunk IDs | PASS |
| Document embeddings | 8 vectors |
| Query embedding | 1 vector |
| Local vector store validation | PASS |
| Source chunk integrity | PASS |
| Document scope validation | PASS |
| Corpus Hit@3 | PASS - 1/1 câu hỏi |
| Document-scoped Hit@1 | PASS - 1/1 câu hỏi |
| Automated tests | PASS - 81/81 |
| npm audit | 0 vulnerabilities tại lần kiểm tra đã ghi nhận |
| RAG generation | TODO - kết quả thực tế |
| Citation validation | TODO - kết quả thực tế |

Câu hỏi:
What is the purpose of the useEffect hook in React?

Nguồn Top-1:
react-fundamentals.pdf, trang 3, chunk index 4.

Chunk ID:
39418bff3dc22419c1e11e84b7d81e4f158a92838a14f69fe631b22626e3982a

Cosine similarity: 0.760940.

Corpus retrieval latency: 0.917 ms.
Document-scoped retrieval latency: 0.551 ms.

RAG answer, token usage và generation latency: TODO.

Đây là kết quả spike trên một câu hỏi có đáp án.
Không phải benchmark hoặc nghiệm thu AI production.

## 5. Bảo mật và xử lý lỗi

- API key chỉ được lưu trong .env local hoặc server.
- Không commit credentials, tài liệu riêng hay vector cache.
- Chỉ sử dụng fixture tự soạn, không chứa dữ liệu cá nhân.
- Không gửi dữ liệu nhạy cảm, bí mật hoặc cá nhân tới Free Tier.
- Nội dung gửi tới Free Tier có thể được Google sử dụng
  để cải thiện sản phẩm và được người đánh giá xem xét.
- Demo AI giới hạn cho người trưởng thành được phép sử dụng.
- Production cần kiểm tra owner và READY trước retrieval.
- Không chấp nhận vector sai model, dimension hoặc format.
- HTTP 429: dừng request, thông báo quota.
- Timeout/5xx: trả lỗi có kiểm soát.
- Output không hợp lệ hoặc citation giả: từ chối kết quả.
- Không tự động chuyển sang paid provider.

## 6. Tái tạo thử nghiệm

Từ spikes/rag-provider:

1. Sử dụng Node.js và npm theo runtime đã pin.
2. npm ci
3. Sao chép .env.example thành .env và điền API key local.
4. npm run fixtures
5. npm run check
6. npm run extract
7. npm run chunk
8. npm run embed
9. npm run retrieve
10. npm run rag

Các lệnh probe, embed và rag gọi provider thật.
Kiểm tra Free Tier trước khi thực hiện.

Automated tests không yêu cầu gọi provider thật.

## 7. Phạm vi chuyển giao

- Issue #3: chốt thiết kế vector(768) và embedding metadata.
- Issue #9: cài đặt pgvector và migration.
- Issue #24: document processing lifecycle.
- Issue #25: embeddings và owner-scoped retrieval.
- Issue #26: shared AI service và quota.
- Issue #27: AI Tutor và grounded citations.
- Issue #39: đánh giá RAG đầy đủ, no-answer,
  prompt injection, authorization và provider reliability.

Không coi spike là AI Tutor production hoàn chỉnh.
