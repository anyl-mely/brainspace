# BrainSpace

**Từ bài học đến lần ôn tiếp theo.** BrainSpace giúp sinh viên và người tự học tổ chức khóa học, tài liệu riêng và bài luyện tập trong cùng một không gian. Người học có thể xem mình đã học đến đâu, tìm lại nguồn cho một câu trả lời và chọn nội dung cần ôn.

[Chạy trên máy](IMPLEMENTATION_GUIDE.md) · [Kiến trúc](docs/architecture/SYSTEM_OVERVIEW.md) · [REST API](docs/design/API_SPECIFICATION.md) · [ERD](docs/design/DATABASE_DESIGN.md) · [Kiểm thử](docs/development/TESTING_GUIDE.md) · [Mục lục](docs/README.md)

## Hai cách học

1. **Theo khóa học.** Tìm khóa đã xuất bản, ghi danh, mở bài và đánh dấu hoàn thành. Khi quay lại, [Dashboard](frontend/src/features/course/LearnerHome.tsx) gợi ý bài tiếp theo dựa trên [tiến độ lưu ở server](backend/src/modules/course/course-enrollment.service.ts).
2. **Theo tài liệu riêng.** Tải PDF văn bản hoặc TXT, gắn thẻ và ghi chú. Khi bật AI và lập chỉ mục thành công, người học có thể hỏi [Gia sư kèm trích dẫn](backend/src/modules/tutor/tutor.service.ts), kiểm tra nguồn, duyệt bản nháp Quiz hoặc bộ thẻ. [Phân tích kết quả](backend/src/modules/analytics/recommendations.service.ts) gợi ý thẻ đến hạn và chủ đề cần củng cố.

| Lộ trình cá nhân | Tài liệu đã lập chỉ mục |
|---|---|
| ![Lộ trình React mẫu với hai trong bốn nhiệm vụ đã hoàn thành](docs/images/learning-path.png) | ![Chi tiết PDF React mẫu với thẻ phân loại, văn bản trích xuất và nút hỏi Gia sư](docs/images/library.png) |

Ảnh chụp từ [hành trình E02](frontend/tests/e2e-journeys.browser.mjs) với dữ liệu tổng hợp và provider MOCK. [Báo cáo #37](docs/development/E2E_TEST_REPORT.md) ghi kết quả ngày 17/12/2026.

Ngày 23/12/2026, bản sửa kiểm thử E02 trong [PR #83](https://github.com/anyl-mely/brainspace/pull/83) tại `66e8a3b` đã qua E01–E07 ở cả OFF và MOCK, với `--smoke` và `--matrix`. Kết quả này áp dụng cho nhánh test. Tại thời điểm kiểm thử, `main` vẫn ở `cce1870` và chưa có bản sửa. [Xem bằng chứng và giới hạn](docs/development/TESTING_GUIDE.md#hồi-quy-e02-sau-khi-lọc-tài-liệu).

## Ai có thể làm gì?

- **Học viên** quản lý lộ trình, học theo khóa, lưu tệp và ghi chú riêng, luyện Quiz, ôn thẻ và xem phân tích cá nhân.
- **Giảng viên** tiếp tục dùng không gian học, đồng thời soạn chương và bài, gửi khóa học để duyệt và xem tiến độ người học trong khóa mình quản lý.
- **Quản trị viên** xét hồ sơ giảng viên, kiểm duyệt khóa học, quản lý trạng thái tài khoản và xem nhật ký quản trị.

### Hồ sơ giảng viên

Học viên gửi [hồ sơ và minh chứng riêng](frontend/src/features/instructor-application). Khi Admin duyệt, [service](backend/src/modules/instructor-application/service.ts) ghi quyết định, đổi vai trò, thu hồi phiên cũ và ghi audit trong cùng giao dịch. Người dùng đăng nhập lại để vào không gian giảng dạy. Minh chứng nằm ngoài thư viện học tập và luồng AI.

## Ba quyết định ở Backend

### Biết ID bài học có đủ để đọc nội dung?

Catalog cho phép khách xem thông tin công khai. Khi đọc bài hoặc cập nhật tiến độ, [service khóa học](backend/src/modules/course/course-enrollment.service.ts) kiểm tra quyền trên khóa, ghi danh và quan hệ bài học. Ràng buộc duy nhất trên cặp ghi danh và bài học bảo vệ thao tác đánh dấu lặp. Phần trăm hoàn thành phụ thuộc chương trình hiện tại. [Kiểm thử quyền và tiến độ](backend/tests/course.integration.test.ts)

### Khi câu hỏi thay đổi giữa lúc làm bài

[Quiz Attempt](backend/src/modules/quiz/attempt.service.ts) lưu bản chụp câu hỏi lúc bắt đầu, trả dữ liệu làm bài đã lọc đáp án và chấm trên server theo bản chụp. Nhờ vậy việc sửa đề không thay khóa chấm của lượt đang làm. Đổi lại, mỗi lượt cần thêm dung lượng. Lựa chọn chưa nộp nằm trong bộ nhớ của [trình làm bài](frontend/src/features/quiz/Player.tsx). [Kiểm thử Quiz](backend/tests/quiz.integration.test.ts)

### Tìm đúng đoạn trong đúng tài liệu

[Retrieval](backend/src/modules/library/retrieval.service.ts) giới hạn truy vấn theo chủ sở hữu, tài liệu `READY` và model, rồi xếp hạng theo khoảng cách cosine với pgvector. Gia sư kiểm lại mã trích dẫn theo ngữ cảnh đã cấp. Tìm được đoạn gần nghĩa chưa đảm bảo câu trả lời chính xác. [Test phân tách dữ liệu](backend/tests/embedding.integration.test.ts) và [đánh giá grounding](docs/development/TESTING_GUIDE.md#3-đánh-giá-ai-với-provider-thật) phục vụ hai mục tiêu riêng.

## Kiến trúc

```mermaid
flowchart LR
    UI["React · Vite"] -->|REST /api/v1| API["Express · TypeScript"]
    API -->|Prisma| DB[("PostgreSQL 17 + pgvector")]
    API --> F["Tệp riêng trên máy"]
    API -->|OTP| M["SMTP · Mailpit local"]
    API --> W["Worker trong tiến trình API"]
    W --> F
    W --> DB
    W -.-> A["Shared AI Service"]
    API -.-> A
    A -.->|khi bật| G["Gemini"]
```

Sơ đồ mô tả [mã công khai](backend/src/server.ts). Mặc định AI tắt. Bạn vẫn có thể tạo lộ trình, học khóa học, ghi chú, tự soạn Quiz và ôn thẻ. Tích hợp AI có [điều kiện sử dụng, xác nhận truyền dữ liệu và hạn mức](docs/architecture/AI_SERVICE.md). Khi triển khai cần xác minh riêng HTTPS, cookie, lưu trữ bền vững, email và khả năng phục hồi theo [hướng dẫn vận hành](IMPLEMENTATION_GUIDE.md#6-production).

## Bắt đầu phát triển

Cần Git, Node.js `24.23.0`, npm `11.21.3` và Docker Compose. Dùng Bash hoặc Git Bash.

```bash
git clone -c core.autocrlf=false -c core.eol=lf https://github.com/anyl-mely/brainspace.git
cd brainspace
(cd backend && npm ci)
(cd frontend && npm ci)
```

1. Tạo [cấu hình riêng trên máy](IMPLEMENTATION_GUIDE.md#2-development-test-và-production). Làm theo [các bước PostgreSQL và API](IMPLEMENTATION_GUIDE.md#3-postgresql-prisma-và-backend) để khởi tạo DB mới, tạo Prisma Client, migrate, cấp quyền và khởi động `npm run dev`.
2. Chờ `/api/v1/health` và `/api/v1/ready` cùng trả 200. Mở [terminal Vite](IMPLEMENTATION_GUIDE.md#4-frontend), vào [localhost:5173](http://localhost:5173) và đăng nhập bằng dữ liệu mẫu local hoặc đăng ký qua Mailpit.
3. Chạy `npm run check` trong từng thư mục `backend/` và `frontend/`. [GitHub Actions](.github/workflows/ci.yml) còn chạy [13 suite PostgreSQL trên DB test riêng](IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) và [spike RAG](spikes/rag-provider). CI không gọi Gemini thật.

## Nhóm phát triển và phát hành

Nhóm gồm [anyl-mely](https://github.com/anyl-mely) (Leader / Platform), [khongloan9811-arch](https://github.com/khongloan9811-arch) (AI & Knowledge) và [Quanndhe186402](https://github.com/Quanndhe186402) (Learning Intelligence). Quy trình đóng góp dùng GitHub Flow với PR review độc lập. Theo dõi phân công và kế hoạch tại [Project Roadmap](docs/project-management/PROJECT_ROADMAP.md) và [Kickoff Issue #2](https://github.com/anyl-mely/brainspace/issues/2).

[Đóng góp](CONTRIBUTING.md) · [Phạm vi từng module](docs/development/MODULE_STATUS.md) · [Giới hạn đã biết](docs/quality/TECHNICAL_DEBT.md) · [Điều kiện phát hành](docs/development/TESTING_GUIDE.md#5-điều-kiện-phát-hành)

## License

Repo chưa có tệp `LICENSE` chính thức. Nhóm chưa chọn giấy phép phân phối mã nguồn.
