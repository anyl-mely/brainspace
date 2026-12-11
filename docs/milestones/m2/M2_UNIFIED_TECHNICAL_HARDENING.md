# M2 — Hardening kỹ thuật hợp nhất v2

## Phạm vi

Giữ các quy trình và UI M2-A/M2-B đã nghiệm thu. Mốc này không thêm dependency, migration DB hoặc module nghiệp vụ. Sau khi áp dụng, cần bằng chứng quality checks và hồi quy thủ công để nghiệm thu.

Checkpoint triển khai là PR #52 tại `1cd243d`. Tài liệu này mô tả hành vi ghi nhận từ source. Trạng thái chạy kiểm thử nằm trong hồ sơ nghiệm thu [M2-A](M2_A_ACCEPTANCE.md) và [M2-B](M2_B_ACCEPTANCE.md).

## Revision kiểm duyệt

Approve/reject qua `PATCH /api/v1/admin/courses/:id/status` yêu cầu `status`, `reason` và `expectedUpdatedAt`. Revision là timestamp UTC ISO chuẩn, có ba chữ số phần thập phân của giây, từ managed Course đã xem. Service so sánh với bản ghi Course đã khóa trong giao dịch ghi Serializable, trước khi cập nhật trạng thái hoặc audit. Timestamp thiếu/sai định dạng trả 400. Timestamp cũ trả 409. Ghi metadata hoặc chuyển vòng đời làm timestamp tăng nghiêm ngặt, kể cả khi gửi duyệt lặp trong cùng một millisecond. Chỉnh sửa ở DRAFT vẫn giới hạn Instructor và kiểm duyệt vẫn chỉ ở PENDING. Archive/restore tiếp tục dùng hợp đồng riêng.

Trang review của Admin fetch metadata/nội dung hiện tại và ghim revision được xem. Nếu revision đổi, Admin phải tải lại. Khi xác nhận, UI gửi timestamp đã ghim.

## Draft và điều hướng editor

Cây route dùng chung chạy qua Data Router ở production và memory Data Router trong route tests. Giữ nguyên định nghĩa route public, guest, role và protected. Mỗi trang Create/Edit course đăng ký một navigation blocker và một beforeunload listener khi có draft hoặc mutation đang chờ. Hộp thoại xác nhận hiện có xử lý link SPA, lịch sử POP và điều hướng bằng chương trình. Trang tạo khóa chỉ đi qua blocker sau khi lưu thành công. Form metadata, bài hiện có, bài mới và chương theo dõi dirty state riêng. Khi đổi/đóng một form, chỉ xác nhận bỏ thay đổi của form đó. Input đang có thay đổi được giữ qua refetch metadata thông thường. Lưu thành công xóa dirty state tương ứng. Lưu thất bại giữ dirty state. Input bị vô hiệu hóa trong khi ghi. Editor chặn gửi duyệt khi còn dữ liệu chưa lưu hoặc thao tác ghi đang chờ.

Draft chỉ được giữ trong memory. Mốc này chưa có autosave bền vững hoặc gộp draft của nhiều tác giả. Trình duyệt quyết định hành vi beforeunload. Xác thực và vô hiệu hóa phiên vẫn có hiệu lực và có thể unmount editor private. Editor cũng có thể bị unmount nếu tài nguyên bị xóa từ xa hoặc người dùng mất quyền. Draft private không lưu trong localStorage. Archive/restore không dùng điều kiện revision của approve/reject.

Admin Dashboard dùng các snapshot riêng cho tổng account/AI và bộ đếm trạng thái khóa. Course response theo nhóm trả tổng và số theo trạng thái. Trước khi có dữ liệu Course, UI dùng tổng khóa từ Account response. Query mutations mặc định có 0 lần retry tự động. Course command thành công invalidate nhóm `course`. Khi actor là Admin, command còn invalidate các key `admin-course-analytics` và `course-audit` theo tài khoản. Key `admin-analytics` chung được quản lý riêng. [Course hooks](../../../frontend/src/features/course/course-hooks.ts) · [Admin Dashboard](../../../frontend/src/features/account/AdminPages.tsx) · [Query defaults](../../../frontend/src/app/providers/query-client.ts)

## Điều kiện kiểm tra

- Định dạng TypeScript/Markdown đã chỉnh bằng Prettier đã cài trong repository. Chạy gate `npm run check` hiện có ở Backend và Frontend.
- Theo [Implementation Guide](../../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) để chạy suite thật trên `brainspace_test` cô lập. Runner M2-B lịch sử yêu cầu branch milestone M2.
- Kiểm revision cũ/hiện tại, timestamp thiếu/sai và các quyết định Admin đồng thời. Quyết định stale không tạo audit log.
- Kiểm hồi quy route/role/session, điều hướng bằng link, Back/Forward hoặc chương trình, reload, hủy/bỏ thay đổi, dirty metadata và bài học độc lập, bỏ form bài/chương mới, refetch, lưu thất bại/thành công và khóa input khi mutation đang chạy.
- Kiểm Admin Dashboard và course audit ngay sau mutation. Ghi PASS/FAIL/BLOCKED thực tế. Chỉ merge khi các gate bắt buộc đạt.

Bằng chứng tự động trong source gồm [Course integration](../../../backend/tests/course.integration.test.ts), [schema tests](../../../backend/tests/course.schemas.test.ts), [transaction retry tests](../../../backend/tests/course.transaction.test.ts), [review component](../../../frontend/src/features/course/CourseAdminPages.test.tsx), [editor component](../../../frontend/src/features/course/CourseTeachingPages.test.tsx), [draft state](../../../frontend/src/features/course/course-draft.test.tsx) và [router](../../../frontend/src/app/router/AppRouter.test.tsx). Dùng trình duyệt thật cho native prompt/focus, viewport và các luồng role/session end-to-end. Đợt Documentation Reconciliation chưa chạy các kiểm tra runtime đó.
