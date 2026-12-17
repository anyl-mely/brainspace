import { useState } from 'react'
import { Link } from 'react-router'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import {
  Alert,
  Button,
  LoadingState,
  PageHeader,
  Panel,
  SelectInput,
  TextArea,
  TextInput,
} from '../../components/ui/primitives'
import { secondaryLinkClass } from '../../components/ui/styles'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { useCourseNavigation } from '../course/course-navigation'
import { levelLabel } from '../course/course-data'
import { usePathLinks } from './path-hooks'
import { Levels } from './PathShared'
import {
  bytes,
  goals,
  minutesText,
  toConfirmation,
  totalMinutes,
  type Fields,
  type Goals,
  type Task,
} from './draft-data'
import { useDraft } from './use-draft'
import { DraftTasks } from './DraftTasks'

export function CreationMode({
  ai,
  change,
  disabled,
}: {
  ai: boolean
  change: () => void
  disabled: boolean
}) {
  return (
    <div
      role="group"
      aria-label="Cách tạo lộ trình"
      className="grid grid-cols-1 gap-1 rounded-xl bg-slate-100 p-1 min-[380px]:grid-cols-2"
    >
      {['Tạo thủ công', 'Tạo bằng AI'].map((label, i) => {
        const selected = Number(ai) === i
        return (
          <Button
            key={label}
            variant="ghost"
            className={selected ? 'bg-white text-indigo-800 shadow-sm' : 'text-slate-700'}
            aria-pressed={selected}
            disabled={disabled}
            onClick={selected ? undefined : change}
          >
            {label}
          </Button>
        )
      })}
    </div>
  )
}
const example: Goals = {
  goal: 'Học ReactJS từ cơ bản để tự xây dựng một ứng dụng nhỏ.',
  level: 'BEGINNER',
  targetDays: 30,
  minutesPerDay: 120,
}

function focusMessage(node: HTMLElement | null) {
  node?.focus()
}
export function AiPathEditor({
  name,
  initial,
  manual,
}: {
  name: string
  initial: Fields
  manual: (value: Fields) => void
}) {
  const { list, detail } = usePathLinks()
  const flow = useDraft(name)
  const { capability, busy, pending, absent } = flow
  const [fields, setFields] = useState(initial)
  const [tasks, setTasks] = useState<Task[]>()
  const [dialog, setDialog] = useState<'manual' | 'save' | 'example' | Goals>()
  const [editingGoal, editGoal] = useState(false)
  const [dirty, setDirty] = useState(!!initial.goal || !!initial.title)
  const { blocker, navigateAfterSave } = useCourseNavigation(dirty && !flow.denied, !!busy)
  const preview = !!tasks && !editingGoal
  const enabled = capability.data?.generationEnabled
  const { goal, level, targetDays, minutesPerDay } = fields
  const input = goals.safeParse({ goal, level, targetDays, minutesPerDay })
  const remaining = targetDays * minutesPerDay - totalMinutes(tasks ?? [])
  const save = toConfirmation(fields, tasks ?? [])
  const budget =
    Number.isInteger(targetDays) &&
    targetDays >= 1 &&
    targetDays <= 365 &&
    Number.isInteger(minutesPerDay) &&
    minutesPerDay >= 15 &&
    minutesPerDay <= 480
      ? targetDays * minutesPerDay
      : 0
  function change(patch: Partial<Fields>) {
    setFields({ ...fields, ...patch })
    setDirty(true)
    flow.clear()
  }
  function expire() {
    setTasks(undefined)
    setFields({ ...initial, goal: '', title: '' })
    setDialog(undefined)
  }
  function done(id: string) {
    navigateAfterSave(detail(id))
  }
  function approve() {
    if (!dialog || busy) return
    setDialog(undefined)
    if (dialog === 'example') return change(example)
    if (dialog === 'manual') return manual(fields)
    if (dialog === 'save') {
      if (typeof save !== 'string') void flow.settle(save, done, expire)
      return
    }
    void flow.generate(
      dialog,
      ({ items, ...path }) => {
        setFields(path)
        setTasks(items.map((task) => ({ ...task, key: crypto.randomUUID() })))
        setDirty(true)
        editGoal(false)
      },
      expire,
    )
  }
  if (flow.denied)
    return (
      <Alert tone="error">
        {flow.error}{' '}
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Xác thực lại
        </Button>
      </Alert>
    )
  return (
    <div className="max-w-3xl space-y-5 [overflow-wrap:anywhere]">
      <PageHeader
        title={preview ? 'Xem lại lộ trình' : 'Tạo lộ trình'}
        description={
          preview
            ? 'Kiểm tra từng nhiệm vụ trước khi lưu.'
            : 'Đặt mục tiêu và chọn quỹ thời gian phù hợp với bạn.'
        }
      />
      <CreationMode
        ai
        disabled={!!busy}
        change={() => (tasks || pending ? setDialog('manual') : manual(fields))}
      />
      {flow.error && (
        <div
          ref={focusMessage}
          tabIndex={-1}
          className="rounded-lg focus-visible:outline-indigo-600"
        >
          <Alert tone="error">{flow.error}</Alert>
        </div>
      )}
      {pending && (
        <Panel>
          <h2 className="font-semibold text-amber-950">Chưa xác nhận được lần lưu trước</h2>
          <p className="text-sm text-slate-700">
            Hãy kiểm tra kết quả trước khi gửi lại. Nếu đã lưu, phiên bản đầu tiên được giữ nguyên.
            {!tasks && ' Nội dung bản nháp không được lưu trong trình duyệt.'}
          </p>
          <Button
            variant="secondary"
            busy={busy === 'lookup'}
            disabled={!!busy}
            onClick={() => void flow.settle(null, done, expire)}
          >
            Kiểm tra kết quả
          </Button>
        </Panel>
      )}
      {flow.blocked && (
        <Alert tone="error">
          Trình duyệt chặn lưu mã đối soát. Hãy giữ trang này mở để kiểm tra kết quả.
        </Alert>
      )}
      <fieldset disabled={!!busy} className="min-w-0 space-y-5">
        {preview && (
          <div
            className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-indigo-950"
            role="status"
          >
            <h2 className="font-semibold">Bản nháp do AI tạo — chưa lưu</h2>
            <p className="mt-1 text-sm">
              Mỗi nhiệm vụ có thể kéo dài nhiều ngày. Bạn có thể sửa nội dung và thứ tự.
            </p>
          </div>
        )}
        {!preview && capability.isPending && <LoadingState label="Đang kiểm tra tính năng AI…" />}
        {!preview && !capability.isPending && !enabled && (
          <Panel>
            <h2 className="font-semibold">AI hiện không khả dụng</h2>
            <p className="text-sm text-slate-600">
              Bạn vẫn có thể tạo thủ công với cùng mục tiêu và thời gian học.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => (pending || tasks ? setDialog('manual') : manual(fields))}>
                Chuyển sang thủ công
              </Button>
              <Button variant="secondary" onClick={() => void capability.refetch()}>
                Kiểm tra lại
              </Button>
            </div>
          </Panel>
        )}
        {(preview || enabled) && (
          <Panel>
            <div className="grid gap-4 text-sm font-medium">
              {preview && (
                <label>
                  Tiêu đề lộ trình
                  <TextInput
                    value={fields.title}
                    maxLength={150}
                    onChange={(e) => change({ title: e.target.value })}
                  />
                </label>
              )}
              <div>
                <label>
                  Mục tiêu học tập
                  <TextArea
                    rows={3}
                    value={goal}
                    placeholder="Bạn muốn làm được gì sau lộ trình này?"
                    onChange={(e) => change({ goal: e.target.value })}
                    aria-describedby="goal-size"
                  />
                </label>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
                  <span id="goal-size">
                    {goal.length}/{preview ? 10000 : 1000} ký tự
                    {!preview && ' · ' + bytes(goal.trim()) + '/2800 byte'}
                  </span>
                  {!preview && (
                    <Button
                      variant="ghost"
                      onClick={() => (dirty ? setDialog('example') : change(example))}
                    >
                      Dùng ví dụ ReactJS
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <label>
                  Trình độ
                  <SelectInput
                    value={level}
                    onChange={(e) => change({ level: e.target.value as Fields['level'] })}
                  >
                    <Levels />
                  </SelectInput>
                </label>
                <label>
                  Số ngày (1–365)
                  <TextInput
                    type="number"
                    min={1}
                    max={365}
                    value={targetDays || ''}
                    onChange={(e) => change({ targetDays: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Phút/ngày (15–480)
                  <TextInput
                    type="number"
                    min={15}
                    max={480}
                    value={minutesPerDay || ''}
                    onChange={(e) => change({ minutesPerDay: Number(e.target.value) })}
                  />
                </label>
              </div>
              <div
                aria-live="polite"
                className="space-y-1 rounded-xl bg-indigo-50 p-4 text-indigo-950"
              >
                <p>Thời gian dự kiến</p>
                {budget ? (
                  <p className="text-xl font-bold tabular-nums">
                    {minutesText(budget)}{' '}
                    <span className="text-base font-medium">
                      ({Math.floor(budget / 60)} giờ
                      {budget % 60 ? ' ' + (budget % 60) + ' phút' : ''})
                    </span>
                  </p>
                ) : (
                  <p>Nhập số ngày và phút nguyên trong khoảng cho phép.</p>
                )}
                {preview && budget > 0 && (
                  <p>
                    Đã phân bổ {minutesText(totalMinutes(tasks))} ·{' '}
                    {remaining >= 0
                      ? 'Còn ' + minutesText(remaining)
                      : 'Vượt ' + minutesText(-remaining)}
                  </p>
                )}
              </div>
              {!input.success && (!preview || enabled) && (
                <p className="text-sm text-amber-900">
                  Để tạo bằng AI, nhập mục tiêu từ 1 đến 1.000 ký tự (tối đa 2.800 byte) và thời
                  gian hợp lệ.
                </p>
              )}
            </div>
            {enabled && (
              <div className="flex flex-wrap gap-3">
                <Button
                  variant={preview ? 'secondary' : 'primary'}
                  disabled={!input.success}
                  busy={busy === 'generate'}
                  onClick={() => input.success && setDialog(input.data)}
                >
                  {busy === 'generate'
                    ? 'Đang tạo bản nháp…'
                    : tasks
                      ? 'Tạo lại bản nháp'
                      : 'Tạo bản nháp'}
                </Button>
                {preview && (
                  <Button variant="ghost" onClick={() => editGoal(true)}>
                    Quay lại chỉnh mục tiêu
                  </Button>
                )}
              </div>
            )}
          </Panel>
        )}
        {tasks && editingGoal && (
          <Button variant="secondary" onClick={() => editGoal(false)}>
            Quay lại bản nháp
          </Button>
        )}
        {preview && (
          <>
            <DraftTasks
              items={tasks}
              change={(items) => {
                setTasks(items)
                flow.clear()
              }}
            />
            <Panel>
              <p aria-live="polite" className="text-sm font-semibold text-slate-800">
                {tasks.length} nhiệm vụ · {minutesText(totalMinutes(tasks))} / {minutesText(budget)}
              </p>
              {typeof save === 'string' && <Alert tone="error">{save}</Alert>}
              <div className="flex flex-wrap gap-3">
                <Button
                  disabled={typeof save === 'string' || (pending && !absent)}
                  busy={busy === 'save'}
                  onClick={() => setDialog('save')}
                >
                  {busy === 'save' ? 'Đang lưu…' : pending ? 'Gửi lại yêu cầu lưu' : 'Lưu lộ trình'}
                </Button>
              </div>
            </Panel>
          </>
        )}
      </fieldset>
      {!busy && (
        <Link className={secondaryLinkClass} to={list}>
          Hủy
        </Link>
      )}
      {dialog === 'example' ? (
        <ConfirmationDialog
          title="Dùng ví dụ ReactJS?"
          confirmLabel="Thay thông tin"
          onCancel={() => setDialog(undefined)}
          onConfirm={approve}
        >
          <p>
            Thay mục tiêu, trình độ và thời gian đã nhập bằng ví dụ ReactJS trong 30 ngày, mỗi ngày
            120 phút. Chưa có dữ liệu nào được gửi đi trong bước này.
          </p>
        </ConfirmationDialog>
      ) : (
        dialog && (
          <ConfirmationDialog
            scrollableBody
            title={
              dialog === 'manual'
                ? 'Chuyển sang tạo thủ công?'
                : dialog === 'save'
                  ? 'Xác nhận lưu lộ trình?'
                  : 'Gửi mục tiêu đến Gemini?'
            }
            confirmLabel={
              dialog === 'manual'
                ? 'Chuyển sang thủ công'
                : dialog === 'save'
                  ? 'Xác nhận lưu'
                  : 'Đồng ý gửi'
            }
            onCancel={() => setDialog(undefined)}
            onConfirm={approve}
          >
            {dialog === 'manual' ? (
              <p>
                Danh sách nhiệm vụ chưa lưu sẽ bị bỏ. Tiêu đề, mục tiêu và thời gian được giữ lại.
                {pending &&
                  ' Lần lưu trước có thể vẫn đang xử lý. Tạo thủ công là một lộ trình khác.'}
              </p>
            ) : dialog === 'save' ? (
              <p>
                Lưu “{fields.title}” với {tasks?.length} nhiệm vụ theo thứ tự trên. Các chủ đề mới
                sẽ được tạo khi lưu.
                {pending && ' Nếu yêu cầu trước đã thành công, bản đã lưu sẽ được mở.'}
              </p>
            ) : (
              <div className="space-y-3 [overflow-wrap:anywhere]">
                <p>
                  BrainSpace gửi các thông tin sau để Gemini gợi ý nhiệm vụ học tập. Hồ sơ và tài
                  liệu của bạn không được gửi.
                </p>
                <p className="whitespace-pre-line rounded-lg bg-slate-100 p-3">{dialog.goal}</p>
                <p>
                  {levelLabel[dialog.level]} · {dialog.targetDays} ngày · {dialog.minutesPerDay}{' '}
                  phút/ngày
                </p>
                <p>
                  Không nhập thông tin nhạy cảm. Google có thể dùng dữ liệu để cải thiện dịch vụ và
                  cho phép con người xem xét. Hãy kiểm chứng kết quả AI.
                </p>
                <p>
                  Mỗi lần gửi có thể dùng thêm một lượt trong hạn mức AI.
                  {tasks && ' Bản nháp mới sẽ thay thế các nhiệm vụ hiện tại nếu tạo thành công.'}
                </p>
              </div>
            )}
          </ConfirmationDialog>
        )
      )}
      <CourseNavigationDialog blocker={blocker} busy={!!busy} />
    </div>
  )
}
