import { useState } from 'react'
import { Link } from 'react-router'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import {
  Alert,
  Button,
  LoadingState,
  PageHeader,
  Panel,
  SelectInput,
} from '../../components/ui/primitives'
import {
  cx,
  focusRing,
  learningProgressClass,
  primaryLinkClass,
  secondaryLinkClass,
} from '../../components/ui/styles'
import { useOwnProfile } from '../account/profile-data'
import { useAuth } from '../auth/auth.context'
import { DueEntry } from '../flashcard/DueEntry'
import { learningLabels, learningStatus } from './course-data'
import { useCourseQuery } from './course-hooks'
import { CourseProgress } from './CourseProgress'
import { overviewPath, overviewSchema, type LearningOverview } from './learning-overview'
import { StudyIllustration } from './StudyIllustration'

const textLink = cx(
  'inline-flex min-h-11 items-center gap-1 rounded text-sm font-semibold text-indigo-700 hover:underline',
  focusRing,
)
const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' })

export function LearnerHome() {
  const { user } = useAuth()
  const name = useOwnProfile().data?.displayName.trim()
  const catalog = user?.role === 'INSTRUCTOR' ? '/courses?workspace=learning' : '/courses'
  const overview = useCourseQuery(overviewPath, overviewSchema, 'private', true, true)
  // Do not offer cached lesson links before the current session has rechecked access.
  const data =
    overview.isSuccess && overview.isFetchedAfterMount && !overview.isPaused
      ? overview.data
      : undefined
  return (
    <div className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <PageHeader
          title="Tổng quan học tập"
          description={name ? `Xin chào, ${name}!` : undefined}
        />
        <nav
          aria-label="Thao tác nhanh"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:gap-x-5"
        >
          <Link to="/app/paths" className={textLink}>
            <LayoutIcon name="path" className="hidden size-5 min-[390px]:block" /> Lộ trình của tôi
          </Link>
          <Link to="/app/library" className={textLink}>
            <LayoutIcon name="library" className="hidden size-5 min-[390px]:block" /> Thư viện của
            tôi
          </Link>
          <Link to="/app/enrollments" className={textLink}>
            <LayoutIcon name="book" className="hidden size-5 min-[390px]:block" /> Khóa học của tôi
          </Link>
          {data?.stats.enrolled !== 0 && (
            <Link to={catalog} className={cx(secondaryLinkClass, 'max-[390px]:px-2')}>
              <LayoutIcon name="globe" className="hidden size-5 min-[390px]:block" /> Khám phá khóa
              học
            </Link>
          )}
        </nav>
      </div>
      {overview.isPaused || overview.isError ? (
        <Alert tone="error">
          {overview.isPaused
            ? 'Hãy kết nối lại mạng để xem tiến độ.'
            : 'Chưa thể tải tổng quan học tập.'}{' '}
          <Button
            variant="secondary"
            busy={overview.isFetching}
            onClick={() => void overview.refetch()}
          >
            Thử lại
          </Button>
        </Alert>
      ) : !data ? (
        <LoadingState label="Đang tải tổng quan học tập…" />
      ) : (
        <>
          <NextLesson data={data} catalog={catalog} />
          <Statistics stats={data.stats} />
        </>
      )}
      <DueEntry />
      {data && (
        <>
          {data.stats.unavailable > 0 && (
            <p className="text-sm text-slate-600">
              Có {data.stats.unavailable.toLocaleString('vi-VN')} khóa học tạm thời không khả dụng.
              Tiến độ của các khóa này vẫn được lưu và sẽ được tính lại khi bạn có thể vào học.
            </p>
          )}
          {data.stats.enrolled > 0 && (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <CourseSummary data={data} />
              <RecentActivity data={data} />
            </div>
          )}
        </>
      )}
    </div>
  )
}

function NextLesson({
  data: { nextLesson, stats },
  catalog,
}: {
  data: LearningOverview
  catalog: string
}) {
  const isNew = stats.enrolled === 0
  const finished = !isNew && stats.completedCourses === stats.enrolled
  return (
    <section
      aria-labelledby="next-title"
      className="flex items-center justify-between gap-4 rounded-xl border border-indigo-200 bg-linear-to-r from-indigo-50 to-indigo-100 p-5 sm:px-7 sm:py-6"
    >
      <div className="min-w-0">
        {nextLesson ? (
          <>
            <p className="mb-2 text-sm font-semibold text-indigo-700">Bài học tiếp theo</p>
            <h2
              id="next-title"
              className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl"
            >
              {nextLesson.title}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-700">
              {nextLesson.courseTitle} · {nextLesson.chapterTitle}
            </p>
            <Link
              className={cx(primaryLinkClass, 'mt-5')}
              to={`/app/enrollments/${nextLesson.courseId}/lessons/${nextLesson.id}`}
            >
              {stats.inProgress > 0 ? 'Tiếp tục học' : 'Bắt đầu học'}
              <LayoutIcon name="chevron" className="size-4 -rotate-90" />
            </Link>
          </>
        ) : (
          <>
            <h2 id="next-title" className="text-xl font-bold sm:text-2xl">
              {isNew
                ? 'Bạn chưa ghi danh khóa học nào.'
                : finished
                  ? 'Bạn đã hoàn thành tất cả khóa học!'
                  : 'Chưa có bài học tiếp theo'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">
              {isNew
                ? 'Chọn khóa học đầu tiên để bắt đầu học và theo dõi tiến độ tại đây.'
                : finished
                  ? 'Bạn có thể xem lại bài đã học hoặc khám phá khóa học mới.'
                  : 'Các khóa học còn lại chưa có bài học hoặc tạm thời không khả dụng.'}
            </p>
            {isNew && (
              <Link className={cx(primaryLinkClass, 'mt-5')} to={catalog}>
                Khám phá khóa học
              </Link>
            )}
          </>
        )}
      </div>
      <StudyIllustration />
    </section>
  )
}

function Statistics({ stats }: { stats: LearningOverview['stats'] }) {
  const metrics = [
    ['Khóa đã ghi danh', stats.enrolled, 'book'],
    ['Khóa đang học', stats.inProgress, 'chart'],
    ['Khóa đã hoàn thành', stats.completedCourses, 'quiz'],
    ['Bài đã hoàn thành', stats.completedLessons, 'note'],
  ] as const
  return (
    <dl
      aria-label="Thống kê học tập"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 shadow-sm md:grid-cols-4"
    >
      {metrics.map(([label, value, icon]) => (
        <div key={label} className="flex flex-col justify-between gap-2 bg-white p-4 sm:px-5">
          <dt className="flex items-center gap-2 text-sm font-medium text-slate-600">
            <LayoutIcon name={icon} className="hidden size-5 text-indigo-600 sm:block" />
            {label}
          </dt>
          <dd className="text-2xl font-bold tabular-nums text-slate-900">
            {value.toLocaleString('vi-VN')}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function CourseSummary({ data: { courses, stats } }: { data: LearningOverview }) {
  return (
    <Panel className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Tiến độ khóa học</h2>
        {stats.enrolled > courses.length && (
          <Link to="/app/enrollments" className={textLink}>
            Xem tất cả
          </Link>
        )}
      </div>
      <ul className="divide-y divide-slate-200">
        {courses.map(({ id, title, progress }) => {
          const status = progress ? learningStatus({ available: true, ...progress }) : 'UNAVAILABLE'
          const { label, action } = learningLabels[status]
          return (
            <li key={id} className="space-y-2 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <h3 className="font-semibold">{title}</h3>
                <span
                  className={cx(
                    'rounded-full px-2.5 py-1 text-xs font-medium',
                    status === 'COMPLETED'
                      ? 'bg-green-50 text-green-800'
                      : status === 'IN_PROGRESS'
                        ? 'bg-indigo-50 text-indigo-800'
                        : 'bg-slate-100 text-slate-700',
                  )}
                >
                  {label}
                </span>
              </div>
              {action && progress && (
                <>
                  <CourseProgress
                    completed={progress.completed}
                    total={progress.total}
                    value={progress.percent}
                    label={`Tiến độ ${title}`}
                    className={learningProgressClass}
                  />
                  <Link
                    className={textLink}
                    to={`/app/enrollments/${id}`}
                    aria-label={`${action} ${title}`}
                  >
                    {action}
                    <LayoutIcon name="chevron" className="size-4 -rotate-90" />
                  </Link>
                </>
              )}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

function RecentActivity({ data: { activity, asOf } }: { data: LearningOverview }) {
  const [days, setDays] = useState(0)
  const cutoff = Date.parse(asOf) - days * 86_400_000
  const events = activity.filter(({ at }) => !days || Date.parse(at) >= cutoff)
  return (
    <Panel className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Hoạt động gần đây</h2>
        <SelectInput
          aria-label="Thời gian hoạt động"
          className="mt-0! w-auto!"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          <option value={0}>Gần nhất</option>
          <option value={7}>7 ngày</option>
          <option value={30}>30 ngày</option>
        </SelectInput>
      </div>
      <div aria-live="polite">
        {!events.length ? (
          <p className="text-sm text-slate-600">
            {days
              ? 'Chưa có hoạt động trong khoảng thời gian này.'
              : 'Chưa có hoạt động để hiển thị.'}
          </p>
        ) : (
          <ol className="space-y-4">
            {events.map((item) => (
              <li key={item.lessonId ?? item.courseId} className="flex items-start gap-3 text-sm">
                <span
                  className={cx(
                    'rounded-full p-2',
                    item.lessonId ? 'bg-green-50 text-green-800' : 'bg-indigo-50 text-indigo-700',
                  )}
                >
                  <LayoutIcon name={item.lessonId ? 'quiz' : 'book'} className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="font-medium">
                    {item.lessonId ? 'Đã hoàn thành bài' : 'Đã ghi danh'}{' '}
                    <strong className="font-semibold">
                      {item.lessonTitle ?? item.courseTitle}
                    </strong>
                  </p>
                  {item.lessonId && <p className="mt-0.5 text-slate-600">{item.courseTitle}</p>}
                  <time className="mt-1 block text-xs text-slate-600" dateTime={item.at}>
                    {dateFormat.format(new Date(item.at))}
                  </time>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Panel>
  )
}
