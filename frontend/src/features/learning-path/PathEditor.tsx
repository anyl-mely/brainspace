import { AiPathEditor, CreationMode } from './AiPathEditor'
import { storedReceipt } from './use-draft'
import type { Fields } from './draft-data'
import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  Alert,
  Button,
  PageHeader,
  Panel,
  SelectInput,
  TextArea,
  TextInput,
} from '../../components/ui/primitives'
import { secondaryLinkClass } from '../../components/ui/styles'
import { useCourseNavigation } from '../course/course-navigation'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { useAuth } from '../auth/auth.context'
import { changedFields, pathFields, pathSchema, type LearningPath } from './path-data'
import { pathError, usePathLinks, usePathMutation } from './path-hooks'
import { BackToPaths, Levels, ReadPath } from './PathShared'

export function PathEditor() {
  const { pathId } = useParams()
  const { user } = useAuth()
  return pathId ? (
    <ReadPath>{(path) => <PathForm path={path} />}</ReadPath>
  ) : (
    <div className="space-y-4">
      <BackToPaths />
      {user && (
        <NewPath
          key={user.id + user.role}
          name={JSON.stringify(['learning-path', user.id, user.role, 'create'])}
        />
      )}
    </div>
  )
}

function NewPath({ name }: { name: string }) {
  const [ai, select] = useState(() => !!storedReceipt(name))
  const [initial, setInitial] = useState<Fields>({
    goal: '',
    title: '',
    level: 'BEGINNER',
    targetDays: 30,
    minutesPerDay: 30,
  })
  function switchMode(fields: Fields) {
    setInitial(fields)
    select(!ai)
  }
  return ai ? (
    <AiPathEditor name={name} initial={initial} manual={switchMode} />
  ) : (
    <PathForm defaults={initial} chooseAi={switchMode} />
  )
}

function PathForm({
  path: initial,
  defaults,
  chooseAi,
}: {
  path?: LearningPath
  defaults?: Fields
  chooseAi?: (fields: Fields) => void
}) {
  const form = useRef<HTMLFormElement>(null)
  const [path] = useState(initial)
  const { detail, list } = usePathLinks()
  const save = usePathMutation()
  const [dirty, setDirty] = useState(!!defaults?.goal || !!defaults?.title)
  const [invalid, setInvalid] = useState(false)
  const { blocker, navigateAfterSave } = useCourseNavigation(dirty, save.isPending)
  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader
        title={path ? 'Chỉnh sửa lộ trình' : 'Tạo lộ trình'}
        description={
          path
            ? 'Cập nhật mục tiêu và thời gian học.'
            : 'Bạn có thể thêm nhiệm vụ sau khi tạo lộ trình.'
        }
      />
      {chooseAi && (
        <CreationMode
          ai={false}
          disabled={save.isPending}
          change={() => {
            const data = new FormData(form.current!)
            chooseAi({
              title: String(data.get('title')),
              goal: String(data.get('goal')),
              level: data.get('level') as Fields['level'],
              targetDays: Number(data.get('targetDays')),
              minutesPerDay: Number(data.get('minutesPerDay')),
            })
          }}
        />
      )}
      <Panel>
        <form
          ref={form}
          noValidate
          onChange={() => {
            setDirty(true)
            setInvalid(false)
          }}
          onSubmit={(e) => {
            e.preventDefault()
            if (save.isPending) return
            const data = new FormData(e.currentTarget)
            const parsed = pathFields.safeParse({
              ...Object.fromEntries(data),
              targetDays: Number(data.get('targetDays')),
              minutesPerDay: Number(data.get('minutesPerDay')),
            })
            setInvalid(!parsed.success)
            if (!parsed.success) return
            const json = changedFields(parsed.data, path)
            if (path && !Object.keys(json).length) return navigateAfterSave(detail(path.id))
            save.mutate(
              {
                method: path ? 'PATCH' : 'POST',
                path: path ? '/learning-paths/' + path.id : '/learning-paths',
                schema: pathSchema,
                json,
              },
              {
                onSuccess: (data) => navigateAfterSave(detail(pathSchema.parse(data).id)),
              },
            )
          }}
        >
          <fieldset disabled={save.isPending} className="grid min-w-0 gap-5 text-sm font-medium">
            <label>
              Tiêu đề
              <TextInput
                name="title"
                defaultValue={path?.title ?? defaults?.title}
                required
                maxLength={150}
                placeholder="Ví dụ: Học React trong 30 ngày"
              />
            </label>
            <label>
              Mục tiêu học tập
              <TextArea
                name="goal"
                rows={4}
                required
                maxLength={10000}
                defaultValue={path?.goal ?? defaults?.goal}
                placeholder="Bạn muốn làm được gì sau lộ trình này?"
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <label>
                Trình độ
                <SelectInput
                  name="level"
                  defaultValue={path?.level ?? defaults?.level ?? 'BEGINNER'}
                >
                  <Levels />
                </SelectInput>
              </label>
              <label>
                Số ngày (1–365)
                <TextInput
                  name="targetDays"
                  type="number"
                  required
                  min={1}
                  max={365}
                  defaultValue={path?.targetDays ?? defaults?.targetDays ?? 30}
                />
              </label>
              <label>
                Phút/ngày (15–480)
                <TextInput
                  name="minutesPerDay"
                  type="number"
                  required
                  min={15}
                  max={480}
                  defaultValue={path?.minutesPerDay ?? defaults?.minutesPerDay ?? 30}
                />
              </label>
            </div>
            {invalid ? (
              <Alert tone="error">
                Điền tiêu đề (1–150 ký tự), mục tiêu và số nguyên trong khoảng cho phép.
              </Alert>
            ) : (
              save.error && <Alert tone="error">{pathError(save.error)}</Alert>
            )}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" busy={save.isPending}>
                {save.isPending ? 'Đang lưu…' : path ? 'Lưu thay đổi' : 'Tạo lộ trình'}
              </Button>
              <Link className={secondaryLinkClass} to={path ? detail(path.id) : list}>
                Hủy
              </Link>
            </div>
          </fieldset>
        </form>
      </Panel>
      <CourseNavigationDialog blocker={blocker} busy={save.isPending} />
    </div>
  )
}
