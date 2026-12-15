# Tài liệu dự án BrainSpace

Mục lục cho nền tảng M1–M2 sau PR #53. Tra hợp đồng đã triển khai trong các tài liệu hiện hành, phạm vi dự kiến trong đặc tả và bằng chứng chạy trong hồ sơ nghiệm thu.

## Bắt đầu với BrainSpace

| Tài liệu | Dùng để tra cứu |
|---|---|
| [README BrainSpace](../README.md) | Mục tiêu sản phẩm, phần đã triển khai và trạng thái M3 |
| [Hướng dẫn triển khai](../IMPLEMENTATION_GUIDE.md) | Cài đặt, cấu hình và chạy Development, Test hoặc Production |
| [Backend](../backend/README.md) · [Frontend](../frontend/README.md) | Kiến trúc và lệnh của từng package |
| [Hướng dẫn đóng góp](../CONTRIBUTING.md) · [AGENTS.md](../AGENTS.md) | Quy ước nhóm và hướng dẫn làm việc cho agent |

## Kiến trúc hệ thống

| Tài liệu | Dùng để tra cứu |
|---|---|
| [Tổng quan hệ thống](architecture/SYSTEM_OVERVIEW.md) | Cấu trúc repository, ranh giới runtime, dữ liệu và tích hợp hiện hành |
| [Shared AI Service](architecture/AI_SERVICE.md) | Contract nội bộ AI-03, kiểm phiên, quota, Gemini, structured output và giới hạn dữ liệu |
| [Quyết định kiến trúc](architecture/ARCHITECTURE_DECISIONS.md) | Quyết định đã ghi nhận, căn cứ và ảnh hưởng kỹ thuật tại M1–M2 |

## Đặc tả và thiết kế

| Tài liệu | Dùng để tra cứu |
|---|---|
| [Đặc tả chức năng](../FUNCTIONAL_SPECIFICATION.md) | Yêu cầu, phạm vi sản phẩm và baseline để đối chiếu |
| [Đặc tả API](design/API_SPECIFICATION.md#hợp-đồng-hiện-hành-m1m2) | REST contract hiện hành ở M2 và phần thiết kế ban đầu được lưu riêng trong cùng tài liệu |
| [Thiết kế cơ sở dữ liệu](design/DATABASE_DESIGN.md) | Mô hình, quan hệ, ràng buộc và phiên bản đối chiếu với Prisma |
| [Thiết kế giao diện](design/UI_DESIGN.md) · [Wireframes](design/wireframes/README.md) | Sitemap, luồng sử dụng và thiết kế desktop/mobile |
| [RAG Provider Spike](design/RAG_PROVIDER_SPIKE.md) | Thiết kế thử nghiệm, phạm vi fixture và kết quả smoke lịch sử |

## Hướng dẫn phát triển

| Tài liệu | Dùng để tra cứu |
|---|---|
| [Quy chuẩn viết mã](development/CODING_CONVENTIONS.md) · [Quy trình Git/GitHub](development/GIT_WORKFLOW.md) | Cấu trúc source, branch, PR và review |
| [Design System](development/DESIGN_SYSTEM.md) | UI primitives và quy ước dùng chung |
| [Hướng dẫn kiểm thử](development/TESTING_GUIDE.md) | Ma trận test, CI, bằng chứng và điều kiện phát hành |
| [Chất lượng sản phẩm](development/PRODUCT_QUALITY.md) | Quy tắc chất lượng áp dụng khi phát triển |
| [Trạng thái module](development/MODULE_STATUS.md) | Tính năng hiện hành, placeholder, kế hoạch, test và dependencies |

## Milestone và nghiệm thu

| Tài liệu M2 | Dùng để tra cứu |
|---|---|
| [Auth và Account](milestones/m2/M2_AUTH.md) · [Hồ sơ và lưu trữ avatar](milestones/m2/M2_PROFILE_STORAGE.md) | Hợp đồng, triển khai và các tinh chỉnh M2-A về xác thực, hồ sơ, storage |
| [Quản trị và audit](milestones/m2/M2_ADMIN.md) · [Layout và điều hướng](milestones/m2/M2_LAYOUT.md) | Quyền Admin, nhật ký và các mốc tinh chỉnh giao diện |
| [Course và ghi danh](milestones/m2/M2_COURSES.md) | Triển khai M2-B, vòng đời khóa học, quy tắc ghi danh và tiến độ |
| [Hardening kỹ thuật hợp nhất](milestones/m2/M2_UNIFIED_TECHNICAL_HARDENING.md) | Kiểm revision, điều hướng editor, invalidate cache và điều kiện hồi quy |
| [Nghiệm thu M2-A](milestones/m2/M2_A_ACCEPTANCE.md) · [Nghiệm thu M2-B](milestones/m2/M2_B_ACCEPTANCE.md) | Bằng chứng lịch sử, kết quả CI và các mục runtime/local cần ghi nhận riêng |

## Quản lý dự án

| Tài liệu | Dùng để tra cứu |
|---|---|
| [Lộ trình dự án](project-management/PROJECT_ROADMAP.md) · [Phân tích dependencies](project-management/DEPENDENCY_ANALYSIS.md) | Baseline kế hoạch, phân công, phụ thuộc và thứ tự bàn giao |
| [Checklist khởi động và bàn giao](project-management/KICKOFF_CHECKLIST.md) | Điều kiện chuẩn bị và bằng chứng cần thu thập |
| [M3 Discovery](project-management/M3_DISCOVERY.md) | Phương án, rủi ro và quyết định M3 chờ phê duyệt |
| [GitHub Issues](https://github.com/anyl-mely/brainspace/issues) · [Development Board](https://github.com/users/anyl-mely/projects/1) | Trạng thái công việc, owner và quyết định của nhóm |

## Chất lượng và Technical Debt

| Tài liệu | Dùng để tra cứu |
|---|---|
| [Documentation Audit](quality/DOCUMENTATION_AUDIT.md) | Báo cáo lịch sử của Documentation Reconciliation và nguồn bằng chứng |
| [Technical Debt](quality/TECHNICAL_DEBT.md) | Giới hạn đã xác minh, đánh giá mức ưu tiên và hạng mục cần kiểm chứng |

Các đường dẫn [Testing Guide cũ](TESTING_GUIDE.md) và [Database Design cũ](DATABASE_DESIGN.md) được giữ để phục vụ liên kết đã có từ Issues và tài liệu cũ. Cập nhật nội dung tại tài liệu chính tương ứng.
