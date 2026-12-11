# M2-A v4.5 — Quản trị tài khoản & nhật ký

**Đối chiếu tại `1cd243d`.** `/admin/audit-logs` trên Frontend có hai tab Account và Course. Account Audit đọc API `/admin/audit-logs`. Course Audit đọc `/admin/course-audit-logs`, cũng có trang riêng ở đường dẫn đó. Dashboard đọc bộ đếm tài khoản, tài nguyên và bản ghi usage AI từ `/admin/analytics`. `/admin/course-analytics` nhóm các khóa học theo trạng thái và trả tổng từ cùng kết quả nhóm. UI dùng tổng khóa học từ endpoint Account khi chưa có kết quả Course và tính số tài khoản bị khóa bằng `users - activeUsers`. Đây là thống kê quản trị. [Admin UI](../../../frontend/src/features/account/AdminPages.tsx) · [Account service](../../../backend/src/modules/account/account.service.ts) · [Course service](../../../backend/src/modules/course/course-content.service.ts)

## Phạm vi

- Dashboard chia nhóm số liệu hiện có; ACTIVE là trạng thái tài khoản, không phải đang online. `locked = users - activeUsers`; không có dữ liệu giả. Không thay đổi định nghĩa số liệu backend, không cấp quyền truy cập dữ liệu học tập riêng tư.
- User Management: tìm kiếm theo tên/email bằng submit, lọc vai trò/trạng thái, sắp xếp và phân trang server (20/trang), xem chi tiết từ DTO của danh sách, xác nhận thao tác bằng native dialog dùng chung; có trạng thái loading/empty/error/success. Admin không tự thao tác tài khoản mình; không có cấp quyền ADMIN qua API; bảo toàn chính sách Admin khác và bảo vệ Admin hoạt động cuối cùng. `emailVerifiedAt` bổ sung vào DTO quản trị; không trả hash, OTP, token, preferences, avatar hay bio.
- PATCH `/admin/users/:id`: giữ các trường role/status và thêm optional `expectedUpdatedAt` (ISO UTC, lấy từ DTO). UI luôn gửi precondition; dữ liệu cũ trả 409. Backend vẫn hỗ trợ client cũ không gửi precondition. Role/status không đổi trả DTO hiện tại, không ghi log, không thu hồi phiên. Mọi thay đổi thật tiếp tục sử dụng transaction Serializable và kiểm tra phiên/quyền hiện có, giữ vô hiệu hóa token/registration request.

## Nhật ký kiểm toán

- Migration `20261208_m2a_admin_audit`: bảng `admin_audit_logs`, enum `AdminAuditAction`, CHECK transition và index cho thời gian, actor, target, action. Không sửa migration cũ, không xóa dữ liệu, không backfill lịch sử giả.
- Mỗi thay đổi thành công ghi một bản ghi trong cùng transaction với user update và session/token invalidation. Nếu transaction rollback, không ghi sự kiện thành công. Không ghi lần đọc, thao tác từ chối, no-op, đăng nhập hay thay đổi hồ sơ. Đây là lịch sử quản trị tài khoản, không phải security event logging toàn hệ thống.
- Chỉ lưu UUID người thực hiện/đích, thời điểm và role/status trước/sau. Không FK có chủ đích để lịch sử không bị xóa cascade khi xóa tài khoản. Tên hiện tại được bổ sung khi đọc (nullable nếu tài khoản không còn), không phải tên lịch sử. Không lưu email, IP, nội dung học tập hay bí mật trong bảng audit.
- GET `/admin/audit-logs` yêu cầu Bearer ADMIN, recheck session/role trong transaction RepeatableRead. Query strict: `page` mặc định 1, `limit` mặc định 20 tối đa 100, optional `action` ROLE_CHANGED / STATUS_CHANGED / ROLE_AND_STATUS_CHANGED, `actorId`, `targetId` (UUID), `from` (inclusive), `to` (exclusive) ISO UTC; from < to nếu cả hai có mặt. Trả `{items,pagination:{page,limit,total}}`; sort createdAt desc, id desc, tên hiện tại actorDisplayName/targetDisplayName nullable. Không có endpoint sửa/xóa log. Local DB grants hiện cho phép UPDATE/DELETE trên bảng; append-only ở tầng ứng dụng, chưa phải tamper-proof. Phân quyền DB tối thiểu, retention/backup và đối soát log thuộc M5 trước release. Integration test dọn log chỉ theo actor UUID tạm trên DB test.
- UI `/admin/audit-logs` nằm trong guard Admin hiện có; có lọc hành động, actor/target ID, ngày, phân trang; ngày hiển thị theo múi giờ browser. Link từ chi tiết tài khoản truyền targetId.

## Kiểm thử

- Backend `npm run db:generate`, `npm run format && npm run check`; `npm run test -- tests/admin-audit.test.ts` (8 tests). Chạy migration dev/test với migrator đúng database, grant-local theo cấu hình hiện có; không reset/seed lại DB. Chạy `BRAINSPACE_RUN_DB_TESTS=1 npm run test -- tests/account.integration.test.ts` với `.env.test-db` đã export. Integration test kiểm tra audit 401/403, chuyển vai trò, lock/unlock, no-op, stale precondition, lọc, metadata tối thiểu và combined change; kiểm thử session/OTP/avatar cũ giữ nguyên. CI hiện có chạy test DB này.
- Frontend `npm run format && npm run check`; `npm run test -- src/features/account/AdminExperience.test.tsx` (10 tests), plus four actual AppRouter guard cases. JSDOM stub native dialog; kiểm tra focus trap, Escape, restore focus trong browser thật.
- Manual: Student/Instructor/Guest bị chặn audit; Admin mở dashboard/chi tiết, đổi role/lock/unlock với confirm/cancel, phiên tài khoản đích bị thu hồi khi cần; kiểm tra audit đúng ID, trước/sau, không ghi khi cancel/denied/no-op, filter/date/page, reload; profile/avatar/navigation/OTP regression, mobile 390px và bàn phím. Kiểm duyệt khóa học chưa thuộc phạm vi này. Không coi test count là code coverage hay cam kết production-ready.

## v4.6.1 — Tinh chỉnh trải nghiệm sản phẩm

- Dashboard giữ nút Nhật ký quản trị và Sidebar, bỏ panel điều hướng trùng. Chú thích trạng thái tài khoản dùng tiếng Việt, không thay đổi công thức hay DTO thống kê; số tài khoản bị khóa và giảng viên đã có từ v4.5.
- Mỗi hàng dùng `AdminUserActions` và `ActionMenu` dùng chung: một trigger đồng nhất, xem chi tiết, promote/demote, lock/unlock theo trạng thái. Admin tự xem chi tiết nhưng không tự thay đổi quyền/trạng thái. Menu chọn thao tác chỉ chuyển vào `choose` và `ConfirmationDialog` hiện có; không trực tiếp gọi PATCH. Không thay đổi RBAC, expectedUpdatedAt, session, transaction hoặc audit log.
- ActionMenu dùng portal ngoài vùng cuộn bảng, mở lên khi gần đáy viewport, đóng khi chọn, Escape, Tab, click/focus bên ngoài hoặc cuộn/resize; hỗ trợ ArrowUp/Down, Home/End, trả focus về trigger trước khi xác nhận. Kiểm tra native Tab/Shift+Tab, viewport hẹp và modal focus trên trình duyệt thật (jsdom không kiểm chứng bố cục).
- Menu dùng 9 unit/component tests, policy hàng quản trị dùng 3 tests. Kiểm thử manual: các thao tác đúng tài khoản, hủy xác nhận không ghi audit, xác nhận thực hiện đúng một mutation, lọc/phân trang không giữ menu cũ, menu không bị cắt trên mobile.


## v4.6.2 — Nhất quán bảng dữ liệu

AdminUsersTable kế thừa truy vấn/phân trang và callback hiện có. Giữ tài khoản Admin hiện tại trong kết quả, badge Bạn, không hiển thị ActionMenu cho chính mình; dấu gạch ngang có mô tả trợ năng. Các tài khoản khác vẫn sử dụng ActionMenu và ConfirmationDialog. Không sửa quy tắc quản trị phía server.
