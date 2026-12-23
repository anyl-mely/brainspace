# Tài liệu dự án BrainSpace

## Bắt đầu với BrainSpace

- **Chạy thử** · [README](../README.md) → [cài đặt từ clone sạch](../IMPLEMENTATION_GUIDE.md) → [kiểm tra DB và CI](../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates). AI tắt mặc định.
- **Đọc mã** · [Trạng thái module](development/MODULE_STATUS.md) → [Backend](../backend/README.md) hoặc [Frontend](../frontend/README.md) → [hợp đồng API](design/API_SPECIFICATION.md) → [ERD](design/DATABASE_DESIGN.md).
- **Kiểm chứng** · [Testing Guide](development/TESTING_GUIDE.md) → [bằng chứng #37](development/E2E_TEST_REPORT.md) → [giới hạn và nợ kỹ thuật](quality/TECHNICAL_DEBT.md).
- **Đóng góp** · [Quy ước nhóm](../CONTRIBUTING.md) · [AGENTS.md](../AGENTS.md) · [mẫu PR](../.github/pull_request_template.md).

## Kiến trúc hệ thống

| Tài liệu | Dùng để tra cứu |
|---|---|
| [Tổng quan hệ thống](architecture/SYSTEM_OVERVIEW.md) | Cấu trúc repository, ranh giới runtime, dữ liệu và tích hợp hiện hành |
| [Shared AI Service](architecture/AI_SERVICE.md) | Contract nội bộ AI-03, kiểm phiên, quota, Gemini, structured output và giới hạn dữ liệu |
| [Quyết định kiến trúc](architecture/ARCHITECTURE_DECISIONS.md) | Quyết định đã ghi nhận, căn cứ, giới hạn và liên kết tới mã |

## Đặc tả và thiết kế

| Tài liệu | Dùng để tra cứu |
|---|---|
| [Đặc tả chức năng](../FUNCTIONAL_SPECIFICATION.md) | Yêu cầu, phạm vi sản phẩm và baseline để đối chiếu |
| [Đặc tả API](design/API_SPECIFICATION.md) | Hợp đồng theo module và ví dụ lịch sử tách riêng |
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

## Quản lý dự án

[Lộ trình ba tuần](project-management/PROJECT_ROADMAP.md) và [phụ thuộc](project-management/DEPENDENCY_ANALYSIS.md) lưu mốc kế hoạch. Tra tiến độ qua [Issues](https://github.com/anyl-mely/brainspace/issues) và [Development Board](https://github.com/users/anyl-mely/projects/1) nếu có quyền.

## Lịch sử dự án

| Mốc | Hồ sơ | Dùng cùng |
|---|---|---|
| Khởi động M1 | [Kickoff Checklist](project-management/KICKOFF_CHECKLIST.md) | [Quy trình Git hiện hành](development/GIT_WORKFLOW.md) |
| Sau M2 | [Documentation Audit](quality/DOCUMENTATION_AUDIT.md) | [Nợ kỹ thuật](quality/TECHNICAL_DEBT.md) |
| Trước triển khai M3 | [M3 Discovery](project-management/M3_DISCOVERY.md) | [Trạng thái module](development/MODULE_STATUS.md) và [AI Service](architecture/AI_SERVICE.md) |
| #37 ngày 17/12/2026 | [Hành trình tích hợp](development/E2E_TEST_REPORT.md) | [Cách tái hiện](development/TESTING_GUIDE.md#hành-trình-tích-hợp-e01e07) |

### Milestone và nghiệm thu

Các hồ sơ M2 giữ nguyên ngày và kết quả. Khi sửa hành vi, tra [API](design/API_SPECIFICATION.md), [DB](design/DATABASE_DESIGN.md) và [UI](design/UI_DESIGN.md) hiện hành trước.

| Tài liệu M2 | Dùng để tra cứu |
|---|---|
| [Auth và Account](milestones/m2/M2_AUTH.md) · [Hồ sơ và lưu trữ avatar](milestones/m2/M2_PROFILE_STORAGE.md) | Hợp đồng, triển khai và các tinh chỉnh M2-A về xác thực, hồ sơ, storage |
| [Quản trị và audit](milestones/m2/M2_ADMIN.md) · [Layout và điều hướng](milestones/m2/M2_LAYOUT.md) | Quyền Admin, nhật ký và các mốc tinh chỉnh giao diện |
| [Course và ghi danh](milestones/m2/M2_COURSES.md) | Triển khai M2-B, vòng đời khóa học, quy tắc ghi danh và tiến độ |
| [Hardening kỹ thuật hợp nhất](milestones/m2/M2_UNIFIED_TECHNICAL_HARDENING.md) | Kiểm revision, điều hướng editor, invalidate cache và điều kiện hồi quy |
| [Nghiệm thu M2-A](milestones/m2/M2_A_ACCEPTANCE.md) · [Nghiệm thu M2-B](milestones/m2/M2_B_ACCEPTANCE.md) | Bằng chứng lịch sử, kết quả CI và các mục runtime/local cần ghi nhận riêng |

## Chất lượng và Technical Debt

[Chất lượng sản phẩm](development/PRODUCT_QUALITY.md) · [Nợ kỹ thuật và các phép đo còn thiếu](quality/TECHNICAL_DEBT.md). Hai trang `docs/TESTING_GUIDE.md` và `docs/DATABASE_DESIGN.md` được giữ cho tham chiếu cũ trong Issue.
