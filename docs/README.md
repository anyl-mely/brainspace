# Tài liệu dự án BrainSpace 1.0

Mục lục tài liệu làm việc của nhóm. [Giới thiệu dự án](../README.md) · [Đặc tả chức năng](../FUNCTIONAL_SPECIFICATION.md) · [Hướng dẫn triển khai](../IMPLEMENTATION_GUIDE.md) · [Quy định đóng góp](../CONTRIBUTING.md).

## 1. Quản lý dự án

| Tài liệu | Công dụng |
| --- | --- |
| [Lộ trình dự án](project-management/PROJECT_ROADMAP.md) | Kế hoạch, phân công và mốc nghiệm thu |
| [Phân tích dependencies](project-management/DEPENDENCY_ANALYSIS.md) | Thứ tự ưu tiên, bàn giao và phối hợp song song |
| [Checklist khởi động và bàn giao](project-management/KICKOFF_CHECKLIST.md) | Kiểm tra đầu ra và bằng chứng nghiệm thu |

## 2. Phân tích và thiết kế

| Tài liệu | Công dụng |
| --- | --- |
| [Đặc tả API](design/API_SPECIFICATION.md) | Hợp đồng giao tiếp Frontend/Backend |
| [Thiết kế cơ sở dữ liệu](design/DATABASE_DESIGN.md) | Mô hình, quan hệ và ràng buộc dữ liệu |
| [Thiết kế giao diện](design/UI_DESIGN.md) | Sitemap, route, quyền truy cập và luồng sử dụng |
| [Danh mục wireframe](design/wireframes/README.md) | Bản thiết kế desktop/mobile |

## 3. Phát triển và chất lượng

| Tài liệu | Công dụng |
| --- | --- |
| [Quy chuẩn viết code](development/CODING_CONVENTIONS.md) | Cấu trúc và quy ước mã nguồn |
| [Quy trình Git/GitHub](development/GIT_WORKFLOW.md) | Branch, commit, PR, review và merge |
| [Hướng dẫn kiểm thử](development/TESTING_GUIDE.md) | Ma trận test, bằng chứng và điều kiện phát hành |

## 4. Cách sử dụng và cập nhật

- Xem [GitHub Issues](https://github.com/anyl-mely/brainspace/issues) và [Development Board](https://github.com/users/anyl-mely/projects/1) để biết trạng thái thực tế.
- Chọn tài liệu theo Issue đang thực hiện. Đối chiếu phạm vi, dependencies, AC/DoD và hợp đồng kỹ thuật trước khi triển khai.
- Cập nhật tài liệu qua PR khi thay đổi nghiệp vụ, thiết kế, API hoặc quy trình. Giữ tên file và định danh kỹ thuật theo quy ước của dự án.
- Hai file chỉ dẫn tại đường dẫn cũ của Testing Guide và Database Design được giữ để các Issue hiện có không bị mất liên kết; chỉ sửa nội dung tại file chính trong thư mục mới.
