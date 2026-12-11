# Hướng dẫn đóng góp cho BrainSpace

Áp dụng cho cả ba thành viên, kể cả Leader. Đọc [Functional Specification](FUNCTIONAL_SPECIFICATION.md), [Git Workflow](docs/development/GIT_WORKFLOW.md) và [Coding Conventions](docs/development/CODING_CONVENTIONS.md) trước khi làm task.

## Quy ước ngôn ngữ tài liệu

- Dùng tiếng Việt cho README, tài liệu kỹ thuật, hướng dẫn, checklist, báo cáo nghiệm thu và phần mô tả Issue/PR. Có thể giữ thuật ngữ kỹ thuật tiếng Anh quen dùng và giải thích ngắn khi cần. Commit message và tên nhánh theo quy ước Git bên dưới.
- Khi dịch, giữ nguyên tên file, tên thư mục, ví dụ code, câu lệnh và định danh kỹ thuật như endpoint, JSON key, DTO, bảng/cột, enum, mã lỗi, biến môi trường, Issue ID, commit SHA và test ID.
- Giữ nguyên ý nghĩa kỹ thuật, nghiệp vụ và phạm vi sản phẩm khi dịch. Checkbox, trạng thái phê duyệt và kết quả chỉ cập nhật theo bằng chứng. Giữ các giá trị `PASS`, `FAIL`, `SKIPPED`, `BLOCKED` và `NOT RUN` theo hồ sơ gốc.
- Khi đổi tiêu đề hoặc vị trí tài liệu, cập nhật mục lục, anchor, liên kết nội bộ và tham chiếu đến source. Kiểm tra các đường dẫn đã chia sẻ trước khi di chuyển.

## Thỏa thuận làm việc

- Mỗi task có GitHub Issue, assignee, requirement ID (nếu có), acceptance criteria và phạm vi rõ ràng.
- GitHub Flow: `main` ổn định; branch ngắn hạn theo task (`feature/13-session-authentication`, `fix/<issue>-<slug>`, `docs/functional-specification`, `chore/project-initialization`, `test/auth-api`, `refactor/ai-service`). Không dùng branch cá nhân dài hạn.
- Không push trực tiếp, force push hoặc xóa `main`. Không đưa tên tổ chức đào tạo vào repo/branch/commit. Không rewrite lịch sử chung.
- Conventional Commits: `feat(auth): implement registration`, `fix(quiz): prevent duplicate submissions`, `docs: update setup guide`. Commit nhỏ, đúng phạm vi, không commit secret.
- PR hướng vào `main`; dùng `Refs #13` cho ví dụ chỉ triển khai một phần của Issue #13. Chỉ dùng từ khóa tự đóng Issue khi toàn bộ AC/DoD tương ứng đã đạt. Thay số Issue và slug theo công việc thật; `<issue>`/`<slug>` là chỗ điền, không gõ nguyên văn.
- Cần ít nhất một approval độc lập từ thành viên khác người viết thay đổi; giải quyết góp ý, chạy kiểm thử liên quan và dùng Create a merge commit. Leader cũng cần được review. Approval từ tài khoản phụ của tác giả không thay thế review độc lập; không bypass để merge nhanh.
- Chỉ merge khi đáp ứng tất cả điều kiện bảo vệ nhánh; xóa branch sau merge. Tác giả đồng bộ local main.
- Nếu thay đổi schema/API, báo nhóm trước, cập nhật migration/contract, phối hợp để không làm hỏng module khác.

## Điều kiện sẵn sàng bắt đầu — Definition of Ready

Issue nêu rõ actor, mục tiêu, mã yêu cầu, tiêu chí nghiệm thu (AC), dependency và người phụ trách. Không có blocker đối với phần công việc bắt đầu; các dependency tích hợp còn thiếu phải ghi rõ đầu ra cần nhận và owner cung cấp. Có thể triển khai phần độc lập theo contract/mock đã review, đồng thời ghi rõ giới hạn và phần cần tích hợp thật.

## Điều kiện hoàn thành — Definition of Done

Issue đạt toàn bộ AC; validation và quyền FE/BE đúng khi có liên quan; kiểm thử phù hợp đạt và có bằng chứng; không có secret/log nhạy cảm; tài liệu được cập nhật; PR được review và merge nếu có thay đổi repository. Với Issue tài liệu hoặc điều phối, ghi bằng chứng nghiệm thu và lý do các kiểm tra kỹ thuật không áp dụng. Issue không được đóng chỉ vì code đã push hoặc một PR thành phần đã merge.

## Bảo mật và quyền riêng tư

Repo public. Không commit `.env`, API key, file PDF cá nhân, DB dump, email người học, token hay ảnh có dữ liệu riêng. Nếu lộ secret, revoke/rotate ngay, báo Leader, phối hợp xử lý lịch sử; xóa file đơn thuần không đủ. Không dùng dữ liệu học tập thực trong test public nếu chưa có quyền.

## Cách trao đổi khi review

Góp ý vào hành vi code, giải thích lý do và đề xuất cách sửa. Phân biệt blocker với suggestion. Người sửa phản hồi, push commit mới, yêu cầu review lại nếu cần. Xung đột nghiệp vụ được giải quyết cùng người phụ trách, không chọn ours/theirs toàn bộ một cách máy móc.
