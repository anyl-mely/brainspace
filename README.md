# BrainSpace

BrainSpace là một không gian học tập cá nhân dành cho sinh viên và người tự học. Mục tiêu là nối các bước đặt mục tiêu, học, luyện tập, phân tích kết quả và ôn tập trong cùng một sản phẩm. Bản M1–M2 hiện có nền tảng ứng dụng, quản lý tài khoản và quy trình học qua khóa học. Các tính năng học tập có AI thuộc định hướng sản phẩm.

**Checkpoint M1–M2:** PR #52 đã merge tại `1cd243d`. **M3 đang ở giai đoạn discovery và chưa được phê duyệt phạm vi.** [M3 Discovery](docs/project-management/M3_DISCOVERY.md)

## Chức năng đã triển khai

| Phạm vi | Chức năng |
|---|---|
| M1 — Application Foundation | SPA và layout theo vai trò, API client, REST API, health/readiness, kiểm tra phiên, PostgreSQL/Prisma và GitHub Actions CI |
| M2-A — Authentication & Account Management | Đăng ký và đặt lại mật khẩu bằng OTP, SMTP adapter, đăng nhập và làm mới phiên, đổi mật khẩu, hồ sơ và avatar riêng tư, quản trị tài khoản và audit |
| M2-B — Course Management | Catalog công khai, soạn khóa học với chương và bài học, sắp xếp, gửi duyệt, kiểm duyệt, ghi danh, hoàn thành bài học, theo dõi tiến độ, archive/restore và audit vòng đời |
| M2 — Unified Technical Hardening | Kiểm phiên bản khi duyệt khóa học, bảo vệ thay đổi chưa lưu trong editor, làm mới thống kê trạng thái và audit Course sau thao tác Admin |
| M2 — [Learning Path Core](docs/design/UI_DESIGN.md#learning-path-core) | Lộ trình cá nhân, nhiệm vụ theo chủ đề, sắp xếp, tìm kiếm và tiến độ từ nhiệm vụ thực tế |
| [Knowledge Library và Smart Notes](docs/design/UI_DESIGN.md#knowledge-library-core) | Tài liệu PDF/TXT riêng tư, thẻ, ghi chú, trích xuất và thử lại |
| [Embedding và retrieval #25](docs/architecture/AI_SERVICE.md#embedding-và-retrieval) | Lập chỉ mục sau khi chủ sở hữu xác nhận phiên bản đã xem, kiểm tra toàn bộ nguồn trước khi truy xuất pgvector nội bộ trên một tài liệu READY. AI tắt mặc định. [Nghiệm thu an toàn bằng Git Bash](docs/development/TESTING_GUIDE.md#embedding-và-retrieval) |
| [Gia sư AI #27](docs/design/API_SPECIFICATION.md#gia-sư-ai) | Hội thoại riêng với một tài liệu READY, đối chiếu đoạn gốc và trang PDF. Tutor tắt mặc định. [Kiểm thử OFF và MOCK](docs/development/TESTING_GUIDE.md#gia-sư-ai) |
| [Bài kiểm tra #29](docs/design/API_SPECIFICATION.md#quiz-core) | Soạn bộ 1–20 câu hỏi riêng, sửa và xóa. Tạo bản nháp từ tài liệu READY cần xác nhận gửi, đối chiếu nguồn và lưu riêng. AI tắt mặc định. [Kiểm thử T15](docs/development/TESTING_GUIDE.md#quiz-core) |
| [Làm bài #31](docs/design/API_SPECIFICATION.md#quiz-attempts) | Chụp bộ câu hỏi lúc bắt đầu, chấm trên server và xem điểm sau nộp. [Kiểm thử T16](docs/development/TESTING_GUIDE.md#quiz-attempts) |
| [Kết quả #32](docs/design/API_SPECIFICATION.md#quiz-results) | Xem lịch sử riêng và lời giải, luyện lại câu sai và bỏ trống kể cả sau khi xóa Quiz. [Kiểm thử T17](docs/development/TESTING_GUIDE.md#quiz-results) |
| [Lộ trình AI #28](docs/design/API_SPECIFICATION.md#ai-learning-path) | Xác nhận trước khi gửi mục tiêu, xem và sửa nhiệm vụ trong ngân sách, lưu một lần. AI mặc định tắt, vẫn tạo thủ công. [Nghiệm thu LP01–LP06](docs/development/TESTING_GUIDE.md#ai-learning-path) |
| [Thẻ ghi nhớ #30](docs/design/API_SPECIFICATION.md#thẻ-ghi-nhớ) | Soạn và sửa bộ thẻ riêng, dùng chung chủ đề với lộ trình. Bản nháp AI từ tài liệu READY cần xác nhận trước khi gửi và khi lưu. [Kiểm thử](docs/development/TESTING_GUIDE.md#thẻ-ghi-nhớ) |
| [Ôn thẻ #33](docs/design/API_SPECIFICATION.md#ôn-tập-thẻ-ghi-nhớ) | Mở Ôn tập từ Dashboard hoặc danh sách bộ thẻ. Lật từng thẻ, tự đánh giá theo BR-08 và xem số thẻ đến hạn từ server. [Kiểm thử T18/T19](docs/development/TESTING_GUIDE.md#ôn-tập-thẻ-ghi-nhớ) |
| [Phân tích học tập #34–35](docs/design/API_SPECIFICATION.md#learning-analytics) | Tổng hợp tiến độ, độ chính xác và thẻ đến hạn theo tài khoản. Hoạt động trong 7 hoặc 30 ngày. [Kết quả theo chủ đề](docs/design/API_SPECIFICATION.md#topic-analytics) có bộ lọc riêng theo thời điểm nộp. [Kiểm thử T20](docs/development/TESTING_GUIDE.md#learning-analytics) |
| [Đề xuất ôn tập #36](docs/design/API_SPECIFICATION.md#review-recommendations) | Ưu tiên thẻ đến hạn, sau đó là tối đa 5 chủ đề cần củng cố trong toàn lịch sử. Mở kết quả, bài kiểm tra, bộ thẻ hoặc tài liệu riêng. [Kiểm thử T21](docs/development/TESTING_GUIDE.md#review-recommendations) |

## Module chưa triển khai đầy đủ

- **Planned:** Knowledge Graph, Gamification & Community và Notification & Learning Reminder. Phạm vi theo baseline được ghi trong [Functional Specification](FUNCTIONAL_SPECIFICATION.md).
- **Spike:** Quy trình RAG với Gemini, PDF/TXT và trích dẫn được thử nghiệm riêng. [RAG Provider Spike](docs/design/RAG_PROVIDER_SPIKE.md)

Xem route, phạm vi nghiệp vụ và phần còn thiếu của từng module tại [Module Status](docs/development/MODULE_STATUS.md).

## Technology Stack

| Thành phần | Công nghệ hiện hành |
|---|---|
| Frontend | React, TypeScript, Vite, React Router Data Router, Tailwind CSS, TanStack Query, Zod |
| Backend | Node.js, Express, TypeScript, Zod và REST API trong một modular monolith |
| Database | PostgreSQL 17, pgvector, Prisma 7 và SQL migrations |
| Tích hợp | Nodemailer qua SMTP, Mailpit cho local, private filesystem storage cho avatar |
| Kiểm thử và CI | Vitest, Supertest, Testing Library, ESLint, Prettier và GitHub Actions |

## Cấu trúc repository

| Đường dẫn | Nội dung |
|---|---|
| [frontend/](frontend) | React SPA, các workspace và feature Auth, Account, Course |
| [backend/](backend) | Express API, cấu hình, middleware, services, tests và Docker Compose |
| [backend/prisma/](backend/prisma) | Prisma schema, SQL migrations và seed dữ liệu demo |
| [scripts/](scripts) | Runner hồi quy của checkpoint M2 |
| [spikes/rag-provider/](spikes/rag-provider) | Package thử nghiệm RAG độc lập |
| `docs/` | Project Knowledge Base, tài liệu phát triển và roadmap |
| [.github/](.github) | CI workflow và mẫu Issue/PR |

## Bắt đầu phát triển

Dùng Node.js theo [`.node-version`](.node-version), npm theo package manifests và Docker Compose cho PostgreSQL local. Quy trình setup Backend/Frontend, cấu hình theo môi trường và kiểm thử nằm trong [Implementation Guide](IMPLEMENTATION_GUIDE.md).

## Project Knowledge Base

Kiến trúc, đặc tả API, tài liệu phát triển và bằng chứng nghiệm thu được tra theo mục đích đọc. [Mục lục Project Knowledge Base](docs/README.md)

## Nhóm phát triển và phát hành

Nhóm gồm [anyl-mely](https://github.com/anyl-mely) (Leader / Platform), [khongloan9811-arch](https://github.com/khongloan9811-arch) (AI & Knowledge) và [Quanndhe186402](https://github.com/Quanndhe186402) (Learning Intelligence). Quy trình đóng góp dùng GitHub Flow với PR review độc lập. Theo dõi phân công và kế hoạch tại [Project Roadmap](docs/project-management/PROJECT_ROADMAP.md) và [Kickoff Issue #2](https://github.com/anyl-mely/brainspace/issues/2).

Chưa có URL public demo được xác minh trong tài liệu này.

## License

Repository BrainSpace hiện được công khai trên GitHub. Dự án chưa có file `LICENSE` chính thức. Việc công khai repository tự nó không cấp quyền sử dụng hoặc phân phối mã nguồn. Nhóm sẽ quyết định giấy phép trước khi phát hành.

## Hồ sơ giảng viên

[#79](https://github.com/anyl-mely/brainspace/issues/79) bổ sung xét duyệt nội bộ. Học viên vào **Đăng ký giảng viên**, lưu bản nháp, thêm minh chứng và xác nhận gửi. Quản trị viên xem hồ sơ đã nộp trong **Duyệt hồ sơ giảng viên**. Khi được duyệt, người nộp cần đăng nhập lại. Tài khoản Giảng viên hiện có tiếp tục sử dụng cả hai không gian. Xem [quyền và giới hạn](docs/design/API_SPECIFICATION.md#instructor-application), [migration và lưu trữ](docs/design/DATABASE_DESIGN.md#instructor-application) và [nghiệm thu IA01–IA06](docs/development/TESTING_GUIDE.md#instructor-application).

Phạm vi hiện tại chỉ kiểm chứng trên Test. Trước khi dùng dữ liệu thật phải xác nhận kho riêng tư bền vững, sao lưu, quyền truy cập và tác vụ xóa trên nền tảng miễn phí. Không có dịch vụ trả phí hay xác thực chứng chỉ bên ngoài.
