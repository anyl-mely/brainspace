import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Button,
  LoadingState,
  Panel,
  SelectInput,
  TextArea,
  TextInput,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { focusRing, cx } from '../../components/ui/styles'
import { useCourseNavigation } from '../course/course-navigation'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import {
  changedFields,
  itemFields,
  itemSchema,
  normalizeLabel,
  topicsSchema,
  type PathItem,
  type Topic,
} from './path-data'
import { pathError, usePathMutation, usePathQuery } from './path-hooks'
import { Retry, Statuses } from './PathShared'

export function TopicPicker({
  value,
  choose,
  subject = 'nhiệm vụ',
}: {
  value: string
  choose: (label: string, topic?: Topic) => void
  subject?: string
}) {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(value)
      setPage(1)
    }, 220)
    return () => clearTimeout(timer)
  }, [value])
  const params = new URLSearchParams({
    search: normalizeLabel(search).slice(0, 150),
    limit: '5',
    page: String(page),
  })
  const query = usePathQuery('/topics?' + params, topicsSchema)
  const data = query.data
  return (
    <div className="space-y-2">
      <label>
        Chủ đề
        <TextInput
          required
          maxLength={150}
          name="topicLabel"
          value={value}
          onChange={(e) => choose(e.target.value)}
          autoComplete="off"
          placeholder="Tìm hoặc nhập tên chủ đề mới"
          aria-describedby="topic-hint"
        />
      </label>
      <p id="topic-hint" className="text-sm font-normal text-slate-600">
        Chọn một gợi ý hoặc nhập tên mới. Chủ đề sẽ được lưu cùng {subject}.
      </p>
      {query.isError || query.isPaused ? (
        <Retry error={query.error} retry={() => void query.refetch()} />
      ) : !data ? (
        <LoadingState label="Đang tìm chủ đề…" />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {data.items.map((topic) => (
            <button
              key={topic.id}
              type="button"
              aria-pressed={
                normalizeLabel(value).toLowerCase() === normalizeLabel(topic.label).toLowerCase()
              }
              onClick={() => choose(topic.label, topic)}
              className={cx(
                'min-h-10 max-w-full rounded-lg border border-indigo-200 px-3 py-1 text-left text-sm text-indigo-800 hover:bg-indigo-50 aria-pressed:bg-indigo-100 [overflow-wrap:anywhere]',
                focusRing,
              )}
            >
              {topic.label}
            </button>
          ))}
          {page > 1 && (
            <Button variant="ghost" onClick={() => setPage((p) => p - 1)}>
              Trước
            </Button>
          )}
          {data.pagination.total > page * data.pagination.limit && (
            <Button variant="ghost" onClick={() => setPage((p) => p + 1)}>
              Chủ đề khác
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

export function ItemEditor({
  pathId,
  item,
  close,
}: {
  pathId: string
  item?: PathItem
  close: () => void
}) {
  const [dirty, setDirty] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [topic, setTopic] = useState<Topic | undefined>(item?.topic)
  const [label, setLabel] = useState(item?.topic.label ?? '')
  const input = useRef<HTMLInputElement>(null)
  const save = usePathMutation()
  const { blocker } = useCourseNavigation(dirty, save.isPending)
  useEffect(() => {
    input.current?.focus()
  }, [])
  return (
    <Panel className="min-w-0 [overflow-wrap:anywhere]">
      <h3 className="text-lg font-semibold">{item ? 'Sửa nhiệm vụ' : 'Thêm nhiệm vụ'}</h3>
      <form
        noValidate
        onChange={() => {
          setDirty(true)
          setInvalid(false)
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (save.isPending) return
          const form = new FormData(e.currentTarget)
          const parsed = itemFields.safeParse({
            ...Object.fromEntries(form),
            estimatedMinutes:
              form.get('estimatedMinutes') === '' ? NaN : Number(form.get('estimatedMinutes')),
          })
          setInvalid(!parsed.success)
          if (!parsed.success) return
          const { topicLabel, ...fields } = parsed.data
          const json = changedFields(
            { ...fields, ...(topic ? { topicId: topic.id } : { topicLabel }) },
            item,
          )
          if (!Object.keys(json).length) return close()
          save.mutate(
            {
              method: item ? 'PATCH' : 'POST',
              path: item
                ? '/learning-path-items/' + item.id
                : '/learning-paths/' + pathId + '/items',
              schema: itemSchema,
              json,
            },
            { onSuccess: close },
          )
        }}
      >
        <fieldset disabled={save.isPending} className="grid min-w-0 gap-4 text-sm font-medium">
          <label>
            Tên nhiệm vụ
            <TextInput
              name="title"
              ref={input}
              defaultValue={item?.title}
              maxLength={150}
              required
            />
          </label>
          <TopicPicker
            value={label}
            choose={(next, selected) => {
              setLabel(next)
              setTopic(selected)
              setDirty(true)
              setInvalid(false)
            }}
          />
          <label>
            Mô tả (tùy chọn)
            <TextArea
              name="description"
              rows={3}
              maxLength={10000}
              defaultValue={item?.description}
            />
          </label>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label>
              Thời lượng (phút)
              <TextInput
                name="estimatedMinutes"
                type="number"
                required
                min={0}
                max={2147483647}
                defaultValue={item?.estimatedMinutes ?? 30}
              />
            </label>
            <label>
              Trạng thái
              <SelectInput name="status" defaultValue={item?.status ?? 'NOT_STARTED'}>
                <Statuses />
              </SelectInput>
            </label>
          </div>
          {invalid ? (
            <Alert tone="error">
              Điền tên nhiệm vụ và chủ đề (1–150 ký tự), thời lượng là số nguyên không âm.
            </Alert>
          ) : (
            save.error && <Alert tone="error">{pathError(save.error)}</Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={save.isPending}>
              {save.isPending ? 'Đang lưu…' : 'Lưu nhiệm vụ'}
            </Button>
            <Button variant="secondary" onClick={() => (dirty ? setDiscard(true) : close())}>
              Hủy
            </Button>
          </div>
        </fieldset>
      </form>
      {discard && (
        <ConfirmationDialog
          title="Bỏ thay đổi chưa lưu?"
          danger
          confirmLabel="Bỏ thay đổi"
          onCancel={() => setDiscard(false)}
          onConfirm={close}
        >
          Nội dung nhiệm vụ vừa nhập sẽ bị bỏ.
        </ConfirmationDialog>
      )}
      <CourseNavigationDialog blocker={blocker} busy={save.isPending} />
    </Panel>
  )
}
