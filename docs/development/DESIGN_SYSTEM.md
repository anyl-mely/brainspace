# BrainSpace — Design System 1.0

## Thành phần hiện hành sau M2

Tailwind theme và CSS trong [index.css](../../frontend/src/index.css) cùng với [styles](../../frontend/src/components/ui/styles.ts) và [primitives](../../frontend/src/components/ui/primitives.tsx) là nguồn thực thi. [ActionMenu](../../frontend/src/components/ui/ActionMenu.tsx) dùng chung cho bảng quản trị và Course editor. [ConfirmationDialog](../../frontend/src/components/ui/ConfirmationDialog.tsx) phục vụ xác nhận thao tác và cảnh báo bỏ draft. [ProfileAvatar](../../frontend/src/features/account/ProfileAvatar.tsx) lấy ảnh private qua API trước khi render và dùng initials nếu ảnh thiếu. Test jsdom kiểm tra hành vi component. Bố cục responsive, focus của native dialog và khả năng truy cập cần bằng chứng trình duyệt.

## Phạm vi v4.2

Dùng React + TypeScript + Tailwind hiện có. Không đổi API, schema, quyền hoặc dữ liệu. Tiếng Việt là ngôn ngữ mặc định. Mục tiêu là các module tái sử dụng cùng primitives thay vì tự tạo UI tương tự. Chưa phải bộ UI hoàn chỉnh; layout/auth composition thuộc v4.3, avatar upload thuộc v4.4, dialog quản trị và audit log thuộc v4.5.

## Quy chuẩn

- Màu chủ đạo indigo (tham chiếu #4F46E5); văn bản slate-900 (#0F172A); nền sáng slate; success/danger dùng màu xanh/đỏ đủ dễ đọc. Tailwind theme đang dùng là nguồn thực thi, mã HEX chỉ định hướng nhận diện.
- Giữ font hệ thống hiện có có hỗ trợ tiếng Việt; không thêm font/CDN ở v4.2. Khoảng cách dựa trên bội số 4px. Border mảnh, radius 8–12px, shadow nhẹ.
- Button mặc định type=button; mọi thao tác submit phải khai báo type=submit. Busy ngăn click, hiển thị trạng thái và aria-busy. Không ghi dữ liệu chỉ vì người dùng mở màn hình.
- Input có label, native autocomplete, required, disabled; lỗi có thông báo bằng chữ. PasswordField mặc định ẩn, hiện/ẩn độc lập. Không ngăn paste mật khẩu/OTP.
- Focus rõ ràng; không chỉ dựa vào màu cho trạng thái; reduced motion; bố cục responsive; kiểm tra bàn phím và zoom. Hướng tới WCAG AA, chưa tuyên bố đạt chứng nhận.
- Alert dùng role=alert cho lỗi; LoadingState và thông báo trạng thái dùng role=status. Không tạo toast giả hoặc thao tác không hoạt động. EmptyState có lời giải thích phù hợp.
- Enum, API và code tiếng Anh; dùng nhãn tiếng Việt trong locales/vi-labels.ts. Số hiển thị theo vi-VN, dữ liệu số gốc không đổi.
- Avatar dùng tên viết tắt dự phòng, chưa tải ảnh từ URL bên thứ ba trong component này. V4.4 sẽ nối Storage Service.
- Không hiển thị raw JSON, secret, OTP/token trong log, lỗi kỹ thuật hoặc chỗ giữ chỗ Foundation trên giao diện người dùng.

## Cấu trúc

- frontend/src/components/ui/styles.ts: token dạng Tailwind class, cx.
- frontend/src/components/ui/primitives.tsx: Button, TextInput, SelectInput, TextArea, Panel, PageHeader, Alert, LoadingState, EmptyState, RoleBadge, StatusBadge, Avatar, MetricCard.
- frontend/src/components/common/PasswordField.tsx: shared password input.
- frontend/src/components/ui/primitives.test.tsx: 8 test về hành vi native, nhãn, trạng thái và định dạng.

## Cách dùng

```tsx
import { Button, Panel, TextInput, Alert } from '../components/ui/primitives'

// Ví dụ cấu trúc; truyền handler thực tế trong feature.
<Panel>
  <label>Tiêu đề<TextInput name="title" required /></label>
  <Button type="submit" busy={isSaving}>Lưu thay đổi</Button>
  {errorMessage && <Alert tone="error">{errorMessage}</Alert>}
</Panel>
```

Không nhét business logic vào primitives. Feature quyết định quyền, dữ liệu, validation và API. Khi thêm primitive, bổ sung test và cập nhật tài liệu. Modal/action menu, table pagination dùng chung sẽ triển khai khi v4.5/M2-B có nhu cầu cụ thể; không thêm component giả.

## Kiểm chứng

Chạy frontend npm run format, npm run check. Kiểm tra lại đăng nhập, OTP, khôi phục mật khẩu, hồ sơ, quản trị, submit bằng Enter, hiện/ẩn mật khẩu, bộ lọc và trạng thái loading/error/empty. Kiểm tra ở desktop và viewport nhỏ. Không đánh dấu PASS khi chưa có bằng chứng.


## v4.6.2 — Bảng dữ liệu và trường mật khẩu

- Bảng quản trị người dùng: cột tài khoản căn trái; tiêu đề và ô Vai trò, Trạng thái, Ngày tạo, Thao tác căn giữa ngang/dọc. Ngày `dd/MM/yyyy` và giờ `HH:mm` trên hai dòng theo múi giờ trình duyệt. Giữ bảng cuộn ngang và ActionMenu portal trên mobile.
- Badge Bạn nhận diện tài khoản hiện tại; ô thao tác hiển thị dấu gạch ngang với thông tin hỗ trợ trình đọc màn hình, không có Dropdown. Hồ sơ riêng vẫn ở Cài đặt tài khoản.
- PasswordField có hint tùy chọn, liên kết aria-describedby; không dùng hint tạo mật khẩu mới ở login. Dùng chung policy 8–72 byte UTF-8; không cắt mật khẩu khi paste; giữ nút hiện/ẩn.

## Ngữ nghĩa thao tác Admin

| Button | Cách dùng |
| --- | --- |
| `primary` | Hành động chính, như phê duyệt hoặc khôi phục khóa học về bản nháp |
| `secondary` | Thao tác trung tính, như hủy, quay lại hoặc làm mới |
| `warning` | Thay đổi có tác động và có thể khôi phục, như lưu trữ khóa học |
| `danger` | Thao tác có hậu quả nghiêm trọng, như từ chối khóa học hoặc khóa tài khoản |
| `ghost` | Thao tác phụ, như chuyển focus đến nội dung xem trước |

- `ConfirmationDialog` nhận `tone` là `primary`, `warning` hoặc `destructive`. Các caller dùng `danger` hiện có vẫn giữ màu xác nhận cũ. Dialog ưu tiên focus vào **Hủy**, hỗ trợ Escape và trả focus về nút mở hoặc điểm dự phòng nếu nút không còn khả dụng.
- Điều hướng Admin dạng link dùng cùng chiều cao và focus ring với Button. Viền trường nhập Admin dùng token đậm hơn. Các màn hình khác kế thừa token mặc định.
- Bảng Admin giữ cấu trúc bảng và cuộn ngang trong vùng có nhãn và focus riêng. ActionMenu tiếp tục dùng portal. Tab Nhật ký dùng mũi tên hoặc Home/End để chuyển focus, Enter hoặc Space để mở panel.

## Mặt thẻ và thao tác với bộ thẻ

- [FlashcardFace](../../frontend/src/features/flashcard/FlashcardFace.tsx) dùng một nút HTML cho toàn bộ mặt thẻ. Nút có tên gồm số thẻ, mặt đang hiện và hành động tiếp theo. Nội dung đang hiện là mô tả của nút và được thông báo qua `aria-live="polite"`. Chỉ mặt đang hiện có trong DOM. Nhãn **Mặt trước** và **Mặt sau** đi kèm màu indigo và teal. Hiệu ứng chuyển mặt chỉ áp dụng khi `prefers-reduced-motion` cho phép.
- [Chi tiết bộ thẻ](../../frontend/src/features/flashcard/Decks.tsx) dùng một cột trên màn hình hẹp và hai cột từ 768 px. Nội dung giữ xuống dòng và tự ngắt chuỗi dài. Nút sửa và xóa đặt riêng ngoài vùng lật. [Biến thể nút](../../frontend/src/components/ui/styles.ts) `destructive` có chữ đỏ đậm, nền và viền đỏ nhạt cho thao tác mở hộp thoại xóa. Nút xác nhận vẫn dùng `danger`.
- [Phiên ôn](../../frontend/src/features/flashcard/Review.tsx) dùng một mặt thẻ mỗi lượt, focus vào câu hỏi mới, hiển thị tiến độ bằng chữ và progress. Sau khi lật, nhóm bốn nút có nhãn Việt/Anh và thời lượng, hai cột ở màn hình nhỏ, bốn cột từ 640 px. Không phân biệt mức đánh giá chỉ bằng màu. Khi đang gửi, khóa lật, hiển thị lựa chọn và trạng thái xác nhận.

## Điều hướng và nội dung trang học

- [Menu Learner](../../frontend/src/layouts/WorkspaceLayouts.tsx) giữ link của các màn hình chờ và thêm nhãn **Chưa mở** kèm mô tả cho công cụ hỗ trợ. Mục đang chọn vẫn dùng `aria-current`.
- [Danh sách bài](../../frontend/src/features/course/Curriculum.tsx) dùng nút có `aria-expanded`, `aria-controls` dưới breakpoint `xl`. Bài đang học có `aria-current="page"`. Dấu hoàn thành đi kèm văn bản cho trình đọc màn hình. Người dùng bàn phím có thể bỏ qua danh sách dài để đến tiêu đề bài.
- [Markdown bài học](../../frontend/src/features/course/CourseMarkdown.tsx) cho phép ngắt chuỗi dài trong đoạn và danh sách. Khối mã cuộn ngang trong vùng có nhãn và focus riêng. Link video HTTPS mở trang ngoài với `noopener noreferrer`. Giữ nguyên tập cú pháp Markdown giới hạn.

## Hồ sơ giảng viên

[Biểu mẫu và trạng thái](../../frontend/src/features/instructor-application/Common.tsx) dùng Panel, Alert và trường nhập có nhãn, bộ đếm và hướng dẫn riêng tư. Thẻ trạng thái luôn có chữ. Danh sách dùng thẻ co giãn và xuống dòng cho nội dung dài. Nút đang chờ khóa thao tác trùng. Hộp xác nhận gửi tóm tắt hồ sơ. Duyệt nêu rõ ảnh hưởng tới phiên, từ chối nêu rõ lý do người nộp sẽ thấy. Dùng ConfirmationDialog, hỗ trợ bàn phím và cuộn trong màn hình nhỏ.
