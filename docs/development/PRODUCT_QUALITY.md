# BrainSpace — Quy chuẩn chất lượng sản phẩm

Áp dụng từ M2-A v4. Phạm vi này không thay đổi deadline hoặc tự đóng issue.

Tại `1cd243d`, ưu tiên release và các giới hạn có bằng chứng được ghi ở [Technical Debt](../quality/TECHNICAL_DEBT.md). Theo [Module Status](MODULE_STATUS.md), Learning Path, Library/Notes, AI Tutor, Quiz/Flashcards và Learner Analytics có placeholder thay cho thao tác giả. Phân biệt implementation đã merge, kiểm thử tự động có mã nguồn, kết quả CI và biên bản nghiệm thu trình duyệt. Xem [Testing Guide](TESTING_GUIDE.md) và [CI](../../.github/workflows/ci.yml).

- P0: sai nghiệp vụ, bảo mật, mất dữ liệu, chức năng hỏng; sửa trước nghiệm thu.
- P1: trải nghiệm và khả năng tái sử dụng cần thiết cho các module tiếp theo.
- P2: tối ưu bổ sung sau khi chức năng cốt lõi ổn định.
- P3: roadmap 2.0/3.0.
- Vietnamese-first: UI, email, nhãn và phản hồi người dùng bằng tiếng Việt; API, schema, enum, code và Git bằng tiếng Anh. Không đổi API contract chỉ để dịch nhãn.
- Không hiển thị raw JSON, secret, stack trace, mã lỗi nội bộ hoặc thao tác giả. Chỉ hiển thị các thiết lập đã được hỗ trợ.
- Giữ STUDENT mặc định, cấp quyền server-side; không cho phép tự cấp ADMIN.
- Avatar upload và storage adapter: v4.4; quản trị và audit log: v4.5. Chưa xóa dữ liệu hay mở tính năng xóa tài khoản.
- Xóa/ẩn danh tài khoản và dữ liệu liên quan: thiết kế chính sách và triển khai trước public deployment tại M5.
- Dùng loading, empty, error, success, confirmation; hỗ trợ bàn phím, nhãn form, responsive và tương phản phù hợp.
- Definition of Done: nghiệp vụ, quyền và ownership, validation, tính toàn vẹn dữ liệu, UI states, tests, tài liệu, CI và review độc lập. Không ghi PASS nếu chưa có bằng chứng.
- PR #52 là checkpoint đã merge của M2. Tiếp tục theo [Git Workflow](GIT_WORKFLOW.md). Trạng thái deployment và quota cần xác nhận riêng.

## v4.1
Việt hóa nhãn hiện có, màn hình OTP, email hệ thống, role/status/metrics và lỗi hiển thị. Ẩn trường Preferences JSON; không gửi trường preferences trong PATCH hồ sơ, giữ nguyên giá trị lưu trữ. Avatar URL tạm thời giữ nguyên tới v4.4. Các module chưa triển khai hiển thị trạng thái chưa khả dụng. Không bổ sung hệ thống đa ngôn ngữ đầy đủ ở bước này.
