import { Link } from 'react-router'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { PageHeader, Panel } from '../../components/ui/primitives'
import { primaryLinkClass, secondaryLinkClass } from '../../components/ui/styles'
import { useAuth } from '../auth/auth.context'

export function LearnerHome() {
  const { user } = useAuth()
  return (
    <div className="space-y-6">
      <PageHeader
        title="Tổng quan học tập"
        description="Chào mừng bạn đến với BrainSpace. Hôm nay bạn muốn học gì?"
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="flex min-w-0 flex-col items-start">
          <span className="rounded-lg bg-indigo-50 p-3 text-indigo-700">
            <LayoutIcon name="book" className="size-6" />
          </span>
          <h2 className="text-xl font-semibold">Tiếp tục hành trình</h2>
          <p className="flex-1 text-slate-600">
            Theo dõi tiến độ, học bài chưa hoàn thành hoặc xem lại nội dung đã học.
          </p>
          <Link to="/app/enrollments" className={primaryLinkClass}>
            Khóa học của tôi
          </Link>
        </Panel>
        <Panel className="flex min-w-0 flex-col items-start">
          <span className="rounded-lg bg-indigo-50 p-3 text-indigo-700">
            <LayoutIcon name="globe" className="size-6" />
          </span>
          <h2 className="text-xl font-semibold">Tìm khóa học mới</h2>
          <p className="flex-1 text-slate-600">
            Tìm theo tên, danh mục hoặc trình độ và ghi danh miễn phí.
          </p>
          <Link
            to={user?.role === 'INSTRUCTOR' ? '/courses?workspace=learning' : '/courses'}
            className={secondaryLinkClass}
          >
            Khám phá khóa học
          </Link>
        </Panel>
      </div>
    </div>
  )
}
