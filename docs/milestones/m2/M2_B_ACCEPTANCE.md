# Bằng chứng nghiệm thu local M2-B

Trạng thái nghiệm thu local là NOT RUN. Kết quả GitHub CI được ghi riêng trong [Testing Guide](../../development/TESTING_GUIDE.md#bằng-chứng-ci-m2). Sau khi chạy, điền checkout local, timestamp, source fingerprint và đường dẫn báo cáo.

| Điều kiện nghiệm thu | Trạng thái / bằng chứng thực tế |
|---|---|
| Dry-run, phạm vi, backup | NOT RUN |
| Migration/grants của DB test | NOT RUN |
| Backend format/lint/typecheck/tests/build | NOT RUN |
| Frontend format/lint/typecheck/tests/build | NOT RUN |
| Account integration với DB thật | NOT RUN |
| Course integration với DB thật | NOT RUN |
| Báo cáo hồi quy M2-B và xác nhận source/HEAD giữ nguyên | NOT RUN |
| Migration/grants của DB development (sau khi test đạt) | NOT RUN |
| T07 soạn khóa, kiểm duyệt, visibility, audit | NOT RUN |
| T08 ghi danh, ownership, tiến độ học | NOT RUN |
| Responsive, bàn phím và trạng thái UI lỗi/đang tải/rỗng | NOT RUN |
| Nội dung Git tracked/untracked và dependencies | NOT RUN |
| AC #16/#17/#18 và nghiệm thu local (phối hợp Dev C) | NOT RUN |
| Review PR/CI/merge | PR #52 APPROVED và đã merge tại `1cd243d`. CI trên PR và merge commit đã thành công |

Với kịch bản thủ công, dùng các tài khoản thử riêng cho Instructor, Student và Admin. Bằng chứng dùng dữ liệu thử thay cho dữ liệu người dùng thật. [M2_COURSES.md](M2_COURSES.md) ghi quyết định nghiệp vụ và giới hạn đã biết.

## M2-B v1.0.2 — Bổ sung nghiệm thu sản phẩm thủ công

- Curriculum của Instructor thể hiện rõ cấp chương/bài. Thao tác Chapter và Lesson dùng chung ActionMenu.
- Chọn bài đã lưu mở editor cạnh curriculum trên desktop. Có thao tác chỉnh sửa rõ ràng ở vị trí dùng được mà không cần cuộn xuống cuối trang.
- Thay đổi bài chưa lưu phải cảnh báo trước khi rời trình duyệt, chuyển bài hoặc đóng editor. Xác nhận bỏ thay đổi hoạt động đúng.
- Admin Dashboard hiển thị tổng số khóa và số đếm đúng cho cả năm trạng thái vòng đời.
- Trang Admin Audit chung có hai tab Account và Course. Các lượt duyệt, từ chối, archive và restore thành công xuất hiện ở tab Course với actor, role, khóa học, trạng thái trước/sau, lý do và thời gian.
- Instructor chỉ archive khóa PUBLISHED của mình và chỉ restore khóa chính mình đã archive. Admin có thể archive PENDING/PUBLISHED và restore mọi khóa ARCHIVED.
- Restore luôn về DRAFT và cần gửi duyệt, duyệt lại trước khi công khai. Giữ Enrollment và LessonProgress hiện có.

## Bằng chứng hồi quy Hardening v2 cần ghi

- [Course PostgreSQL tests](../../../backend/tests/course.integration.test.ts) bao gồm revision kiểm duyệt cũ hoặc đã gửi lại, quyết định đồng thời, provenance của archive, xóa curriculum theo dependency và giữ tiến độ. [Frontend tests](../../../frontend/src/features/course/CourseTeachingPages.test.tsx) bao gồm chuyển trạng thái draft của editor. [Review tests](../../../frontend/src/features/course/CourseAdminPages.test.tsx) bao gồm revision được ghim.
- Ghi riêng bằng chứng trình duyệt thủ công cho điều hướng bằng link/lịch sử/chương trình, reload/close, focus của native dialog, lưu thất bại/thử lại và làm mới dashboard/audit. Khi Admin archive từ PENDING, kiểm rằng Learner vẫn thấy enrollment hiện có nhưng không truy cập được nội dung. [Hướng dẫn kiểm Hardening](M2_UNIFIED_TECHNICAL_HARDENING.md)
