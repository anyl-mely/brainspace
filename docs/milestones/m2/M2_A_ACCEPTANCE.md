# M2-A v4.6 — Hồi quy, tài liệu và nghiệm thu local

**Checkpoint repository.** PR #52 đã được duyệt và merge tại `1cd243d`. GitHub ghi nhận CI ở PR và merge commit đều thành công, gồm bước PostgreSQL cô lập. Hồ sơ local bên dưới còn chờ kiểm tra trình duyệt, SMTP thật và quyết định AC của Issue #13/#14. [Testing Guide](../../development/TESTING_GUIDE.md#bằng-chứng-ci-m2)

Trạng thái hồ sơ local là **đã chuẩn bị, còn chờ bằng chứng chạy cuối cùng**. Phạm vi gồm #13 CORE-01, #14 CORE-02, #15 CORE-03 và AUTH-01..06. Baseline lịch sử trên `milestone/m2-core-crud` ghi trưởng nhóm nghiệm thu v4.1–v4.5 (v4.5 báo cáo 47/47 PASS).

## Hợp đồng hiện hành và thay đổi nghiệm thu

- Đăng ký yêu cầu email OTP rồi grant riêng dùng một lần để hoàn tất tạo tài khoản. *Yêu cầu* lặp cho email đã xác thực trả cùng HTTP 202 chung (hợp đồng gốc trả 409) và không tạo user trùng. Server từ chối grant tái sử dụng hoặc không hợp lệ. Email vẫn unique. STUDENT legacy chưa xác thực lấy lại tài khoản theo chính sách v3. Thay đổi này hạn chế dò tài khoản. Điều chỉnh AC Issue #13 và T01 trước khi đóng issue.
- User DTO vẫn có `avatarUrl` do server quản lý. PATCH `/users/me` chỉ nhận displayName, bio, preferences. Các route POST/GET/DELETE avatar của chính user xử lý bytes và tham chiếu. PATCH chung từ chối avatarUrl tùy ý, kể cả null. Điều chỉnh AC Issue #14 trước khi đóng issue.
- Admin chỉ cấp STUDENT/INSTRUCTOR. Server kiểm việc tự khóa/hạ quyền và bảo toàn admin hoạt động cuối cùng, vô hiệu hóa phiên/challenge liên quan và ghi một log cùng transaction cho mỗi thay đổi role/status thực tế. `expectedUpdatedAt` tùy chọn để tương thích. UI gửi giá trị này và xử lý 409 khi revision cũ. Audit log append-only ở tầng ứng dụng. Mức chống sửa ở tầng DB chưa được bảo đảm.
- Các tài liệu tham chiếu hợp đồng triển khai gồm [Tài khoản và phiên](M2_AUTH.md), [Hồ sơ và storage](M2_PROFILE_STORAGE.md), [Admin và audit](M2_ADMIN.md), [API](../../design/API_SPECIFICATION.md) và [Testing Guide](../../development/TESTING_GUIDE.md). Mốc này không chỉnh migrations.

## Cách chạy (Windows Git Bash, repository root)

Với branch phát triển hiện tại, dùng package scripts và DB cô lập trong [Implementation Guide](../../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates). Các lệnh lịch sử dưới đây tái hiện lần chạy M2. Preflight yêu cầu `milestone/m2-core-crud`.

Dừng các process development. Kiểm dependencies đã review được cài và container DB test đang chạy. `.env.test-db` ở backend phải có NODE_ENV=test, role app/migrator và loopback 127.0.0.1:5434 / brainspace_test. Giữ kín nội dung file. DB test cần đủ migration/grant đến v4.5. Nếu còn thiếu, dừng để theo quy trình migrate riêng cho test. Lần chạy này không cần seed, reset hoặc truy cập DB development.

```
(cd backend && npm run format)
(cd frontend && npm run format)
python scripts/m2a_regression.py --preflight
python scripts/m2a_regression.py --run
```

Runner kiểm URL đích và đường dẫn bắt buộc, chạy `npm run check` ở backend/frontend, rồi bật rõ `BRAINSPACE_RUN_DB_TESTS=1` để chạy Account DB integration hiện có. Runner kiểm assertion Vitest thực sự đã chạy, ngoài exit code. Integration test tự xác minh định danh DB thực tế. Runner viết tóm tắt đã lọc bên ngoài repo, gồm HEAD, cờ dirty, source fingerprint, exit codes và các DB tests đã chạy. Runner không cài dependency, migrate, seed, reset, thay đổi Git hoặc xác nhận CI. Các lệnh npm có thể tạo generated/build outputs đã được ignore. Test chỉ ghi fixture cô lập. Kiểm terminal log và bỏ secret trước khi chia sẻ. Nếu preflight thất bại, giữ nguyên guard và kiểm cấu hình riêng. Runner nhận file env test theo dạng key=value trực tiếp, có thể quote cả giá trị. Shell expansion không được hỗ trợ. Chạy lại sau khi xử lý lỗi. Source fingerprint dùng để nhận diện bằng chứng local. Chữ ký commit là bằng chứng riêng.

## Đối chiếu yêu cầu (chờ chạy để xác nhận trạng thái cuối)

| Issue / test | Kỳ vọng | Bằng chứng |
|---|---|---|
| #13 AC1 / T01 | Email chuẩn hóa và unique, OTP + grant, bcrypt 8–72 byte UTF-8, STUDENT do server gán. Request trùng trả 202 chung, không tạo user trùng | Account integration, OTP tests và SMTP thủ công. Phê duyệt thay đổi AC |
| #13 AC2 / T02 | JWT ngắn hạn đối chiếu DB, xoay refresh token đã hash, origin/cookie policy và thu hồi phiên | Account integration, API/client và provider tests. Refresh/logout trên trình duyệt |
| #13 AC3 / T02/T03 | Sai credential trả 401, vượt rate limit trả 429, phiên cũ bị từ chối, UI và guard đúng | Account integration, router và kiểm thử thủ công |
| #14 AC1 / AUTH-03 | Chỉ hồ sơ của mình, đúng allowlist. Avatar dùng route riêng và chỉ owner truy cập | Account schema, integration, avatar-storage/ProfileExperience. Phê duyệt thay đổi AC |
| #14 AC2 / AUTH-04 | Kiểm mật khẩu cũ, tạo hash mới, thu hồi phiên. Reset grant dùng một lần | Account integration và kiểm thử thủ công |
| #14 AC3 / T23 | Validation, lỗi/trống/đang tải, từ chối trường cấm và dùng lại token | Backend/Frontend tests và kiểm thử thủ công |
| #15 AC1 / T03 | Tìm/lọc/phân trang, nâng/hạ quyền, khóa/mở khóa và thu hồi phiên đang hoạt động | Account integration và AdminExperience |
| #15 AC2 / T03 | Guest trả 401, sai role trả 403, bảo vệ chính admin/admin cuối, avatar khác owner trả 404 | Integration và route guards. Kịch bản admin cuối chỉ dùng fixture cô lập |
| #15 AC3 / AUTH-05/06 | Chỉ bộ đếm/usage, giữ riêng nội dung học tập, Admin guards và audit transaction | Integration, UI và hồi quy rollback theo DB constraint |

## Ma trận hồi quy thủ công

Dùng tài khoản thử nghiệm và ảnh có thể bỏ. Tránh tài khoản admin duy nhất và dữ liệu khách hàng thật. Ghi PASS/FAIL/BLOCKED/NOT RUN, môi trường/HEAD/fingerprint, kỳ vọng/kết quả và bằng chứng đã lọc. Nếu cần bằng chứng cuối của lần chạy hiện tại, cập nhật trạng thái dựa trên lần chạy đó.

| ID | Kịch bản | Kỳ vọng |
|---|---|---|
| R01 | Catalog Guest, đăng ký qua OTP, gửi lại/cooldown, OTP sai/hết hạn, grant hợp lệ và tái sử dụng | Nhập email trước, chưa tạo user trước khi hoàn tất, một STUDENT đã xác thực. Mã/grant không hợp lệ hoặc đã dùng bị từ chối |
| R02 | Login sai/đúng, refresh, reload, logout và token cũ | 401 chung, vào đúng workspace theo quyền, phiên bị thu hồi không truy cập được |
| R03 | Quên mật khẩu, reset grant, mật khẩu cũ/mới | Yêu cầu trả phản hồi chung, grant dùng một lần, mật khẩu và phiên cũ mất hiệu lực |
| R04 | Student/Instructor/Admin, URL trực tiếp gồm audit và role bị cấm | Đúng workspace, từ chối sai role, không lộ nội dung riêng |
| R05 | Tên/bio hợp lệ hoặc không hợp lệ, dirty draft và đổi mật khẩu | Lưu bền vững, lỗi dễ hiểu bằng ngôn ngữ giao diện, giữ preferences và thu hồi phiên |
| R06 | Avatar PNG/JPEG/WebP hợp lệ, preview/hủy, thay/xóa/tải lại | Ảnh hiện tại của mình đồng bộ với header, dùng initials khi cần, version cũ không truy cập được |
| R07 | Ảnh giả/SVG/quá cỡ, avatarUrl tùy ý và version của tài khoản khác | Chặn đọc/ghi trái phép, trả lỗi đúng và giữ avatar hiện tại |
| R08 | Admin tìm/lọc/phân trang/chi tiết/refresh và analytics thật | DTO tối thiểu, bộ đếm đúng và không dùng dữ liệu giả |
| R09 | Admin xác nhận/hủy, đổi role/khóa/mở khóa, 409 do revision cũ, lọc/phân trang audit | Một event cho mỗi thay đổi thực tế, không ghi khi hủy/no-op/bị từ chối và thu hồi phiên hiện tại |
| R10 | Profile giữ workspace, nhãn public theo role, nav active, ngữ cảnh Instructor sau reload | Điều hướng đúng và giữ nguyên quyền |
| R11 | Desktop/tablet/mobile (1440/768/390px), Tab, focus, Escape/dialog và skip link | Không bị cắt hoặc overflow ngoài dự kiến. Dùng được bằng bàn phím |
| R12 | Offline/lỗi/trống/đang tải, thiếu avatar và khôi phục | UI phù hợp, không lộ lỗi kỹ thuật thô hoặc secret |
| R13 | SMTP thật tại local với hộp thư dùng một lần, ngoài CI | Nhận OTP và hoàn thành cả hai luồng. OTP không xuất hiện trong log/response |
| R14 | Git diff, tên file tracked, migrations, package lock, docs | Không có secret hoặc uploads. Giữ migrations bổ sung, dependency nhất quán và AC khớp |

## Phát hiện khi review và các điều kiện còn lại

- DB integration được tăng cường để kiểm token *đang hoạt động sau recovery* trước/sau khi nâng quyền. Test cũ kiểm token đã bị thu hồi. Request no-op hoặc revision cũ phải giữ trạng thái và phiên Instructor hiện tại. Chèn audit không hợp lệ có chủ đích trong transaction phải bị từ chối và rollback cập nhật của target tạm. Kịch bản kiểm DB constraint và rollback. Lỗi của audit call trong production service không được mô phỏng ở đây. Giữ các assertion hiện có.
- Tính tùy chọn của `expectedUpdatedAt` để tương thích và so sánh timestamp tới millisecond là giới hạn đã biết. Chưa cam kết idempotency tuyệt đối hay distributed locks. Xem lại nhu cầu version counter khi tăng mức cập nhật đồng thời.
- Các blocker phát hành M5 gồm private storage bền vững, backup/đối soát object mồ côi, rate limit phân tán/nhận biết proxy, giao nhận mail và rate policy, triển khai cookie same-site và xem xét CSRF, quyền/retention audit ở tầng DB, security event logs, smoke sau deploy và recovery. Audit log không ghi các thao tác bảo mật thất bại. MFA, xóa tài khoản và phân cấp admin ngoài phạm vi v1 khi chưa được duyệt. E2E toàn dự án và review CI vẫn là điều kiện sau đó.
- v4.6 chưa chứng minh WCAG đầy đủ, code coverage, penetration testing, production-readiness hoặc clean-clone CI. Kiểm dependency riêng, xem phát hiện từ `npm audit` mà không force-fix, rà secret trong Git rồi review PR/CI sau khi được phép. Việc đóng issue hoặc sửa board không tự động thực hiện.

## Hồ sơ nghiệm thu local cuối cùng (điền bằng chứng thực tế)

- Ngày, người chạy, branch, HEAD và source fingerprint
- Backend check, Frontend check và số DB integration test thực sự chạy
- Trạng thái và bằng chứng T01–T03, R01–R14
- Thay đổi hợp đồng Issue #13/#14 được trưởng nhóm duyệt
- Lỗi P0 còn lại (phải bằng 0 để nghiệm thu local)
- Việc P1 hoãn lại, owner và milestone
- CI, peer review và merge đã xác minh cho PR #52. Xem checkpoint repository ở đầu tài liệu

## v4.6.1 — Xử lý phản hồi trải nghiệm sản phẩm

Ba vấn đề được báo cáo gồm link audit trùng trên dashboard, lỗi credential gây hiểu nhầm và thao tác hàng user thiếu nhất quán. Đã sửa ở Frontend. DB migrations và hợp đồng API trước đó giữ nguyên. Mã ổn định `INVALID_CREDENTIALS` và `INVALID_CURRENT_PASSWORD` có thông báo tiếng Việt riêng. Lỗi 5xx chưa biết hiển thị thông báo hệ thống an toàn. Giữ cách xử lý rate limit, OTP và session hiện có.

Chạy lại `npm run format` ở frontend rồi chạy runner v4.6 trên DB test cô lập. Kỳ vọng thêm 9 ActionMenu tests dùng chung, 3 AdminUserActions tests và 4 error-label tests (117 + 16 = 133 frontend tests dự kiến, 15 file, còn chờ số đếm thực tế). Kiểm mật khẩu sai và email không tồn tại trả cùng thông báo, login hợp lệ thành công, dashboard chỉ có một link audit trong nội dung, các nút mở menu thẳng hàng, menu/hộp thoại xác nhận và audit hoạt động đúng ở desktop/mobile và bàn phím. Giữ riêng bằng chứng v4.6 trước đó. Tạo report.json mới cho source fingerprint đã tinh chỉnh. Mốc này không thêm dependency, migration DB hoặc đóng issue.

## v4.6.2 — Hồi quy có trọng tâm

- [ ] Kiểm tra bảng người dùng, căn ngang/dọc, badge Bạn, ngày giờ và menu các tài khoản khác.
- [ ] Kiểm tra độ dài 0/7/8/50/72/73 byte, Unicode và emoji ở FE/BE.
- [ ] Kiểm tra đăng nhập/đăng ký/đổi/đặt lại mật khẩu, thông báo trống, ngắn, dài và sai credential, không cắt mật khẩu.
- [ ] Frontend/Backend Quality Gate và DB integration thật PASS. Lưu evidence mới và rà soát git diff.

Chỉ đánh dấu PASS sau khi chạy ở local. Mốc này không có migration hoặc dependency mới.
