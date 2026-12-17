import { useLayoutEffect, useRef, useState } from 'react'
import { Alert, Button, TextArea, TextInput } from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { TopicPicker } from './ItemEditor'
import { editTask, minutesText, type Task } from './draft-data'

function editorFields(task: Task) {
  const { title, description, topicLabel, estimatedMinutes } = task
  return { title, description, topicLabel, estimatedMinutes }
}
export function DraftTasks({ items, change }: { items: Task[]; change: (rows: Task[]) => void }) {
  const [editing, edit] = useState<string>()
  const [removing, remove] = useState<Task>()

  const addButton = useRef<HTMLButtonElement>(null)
  const [announcement, announce] = useState('')
  const moved = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    if (moved.current) {
      const button = moved.current
      const target = button.disabled
        ? button.closest('li')?.querySelector('button[aria-label^="Đưa"]:enabled')
        : button
      if (target instanceof HTMLElement) target.focus()
      moved.current = null
    }
  }, [items])
  function add() {
    const key = crypto.randomUUID()
    change([...items, { key, title: '', topicLabel: '', description: '', estimatedMinutes: 30 }])
    edit(key)
  }
  function move(index: number, delta: number, button: HTMLButtonElement) {
    const copy = [...items]
    const [row] = copy.splice(index, 1)
    copy.splice(index + delta, 0, row)
    moved.current = button
    announce('Đã chuyển nhiệm vụ đến vị trí ' + (index + delta + 1) + '.')
    change(copy)
  }
  return (
    <section className="space-y-4" aria-label="Nhiệm vụ trong bản nháp">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">Nhiệm vụ ({items.length}/50)</h2>
        <Button ref={addButton} variant="secondary" onClick={add} disabled={items.length >= 50}>
          + Thêm nhiệm vụ
        </Button>
      </div>
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
      <ol className="space-y-3">
        {items.map((row, i) => {
          const update = (patch: Partial<Task>) =>
            change(items.map((t) => (t.key === row.key ? { ...t, ...patch } : t)))
          const invalid = !editTask.safeParse(editorFields(row)).success
          return (
            <li
              key={row.key}
              className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 font-semibold text-indigo-800">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap justify-between gap-1 text-sm font-medium">
                    <span className="text-indigo-700">{row.topicLabel || 'Chưa chọn chủ đề'}</span>
                    <span className="text-slate-600">{minutesText(row.estimatedMinutes)}</span>
                  </div>
                  <h3 className="mt-1 font-semibold text-slate-900">
                    {row.title || 'Nhiệm vụ mới'}
                  </h3>
                  {row.description && (
                    <p className="mt-1 whitespace-pre-line text-sm text-slate-600">
                      {row.description}
                    </p>
                  )}
                </div>
              </div>
              {editing === row.key && (
                <div className="grid gap-4 border-t border-slate-100 pt-4 text-sm font-medium">
                  <label>
                    Tên nhiệm vụ
                    <TextInput
                      autoFocus
                      maxLength={150}
                      value={row.title}
                      onChange={(e) => update({ title: e.target.value })}
                    />
                  </label>
                  <TopicPicker
                    value={row.topicLabel}
                    subject="lộ trình"
                    choose={(topicLabel, topic) => update({ topicLabel, topicId: topic?.id })}
                  />
                  <label>
                    Mô tả
                    <TextArea
                      rows={3}
                      maxLength={1000}
                      value={row.description}
                      onChange={(e) => update({ description: e.target.value })}
                    />
                  </label>
                  <label>
                    Thời lượng (phút)
                    <TextInput
                      type="number"
                      min={1}
                      max={175200}
                      value={row.estimatedMinutes || ''}
                      onChange={(e) => update({ estimatedMinutes: Number(e.target.value) })}
                    />
                  </label>
                </div>
              )}
              {invalid && (
                <Alert tone="error">
                  Điền tên, chủ đề và số phút nguyên dương cho nhiệm vụ {i + 1}.
                </Alert>
              )}
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  className="px-3"
                  variant="ghost"
                  aria-label={'Đưa nhiệm vụ ' + (i + 1) + ' lên'}
                  disabled={i === 0}
                  onClick={(e) => move(i, -1, e.currentTarget)}
                >
                  ↑ Lên
                </Button>
                <Button
                  className="px-3"
                  variant="ghost"
                  aria-label={'Đưa nhiệm vụ ' + (i + 1) + ' xuống'}
                  disabled={i === items.length - 1}
                  onClick={(e) => move(i, 1, e.currentTarget)}
                >
                  ↓ Xuống
                </Button>
                <Button
                  variant="secondary"
                  aria-label={(editing === row.key ? 'Xong' : 'Sửa') + ' nhiệm vụ ' + (i + 1)}
                  onClick={() => edit(editing === row.key ? undefined : row.key)}
                >
                  {editing === row.key ? 'Xong' : 'Sửa'}
                </Button>
                <Button
                  variant="ghost"
                  className="text-red-700"
                  aria-label={'Xóa nhiệm vụ ' + (i + 1)}
                  onClick={() => remove(row)}
                >
                  Xóa
                </Button>
              </div>
            </li>
          )
        })}
      </ol>
      {removing && (
        <ConfirmationDialog
          title="Xóa nhiệm vụ khỏi bản nháp?"
          danger
          fallbackFocus={addButton}
          confirmLabel="Xóa nhiệm vụ"
          onCancel={() => remove(undefined)}
          onConfirm={() => {
            change(items.filter((row) => row.key !== removing.key))
            remove(undefined)
          }}
        >
          <p>{removing.title || 'Nhiệm vụ mới'} sẽ bị loại khỏi bản nháp.</p>
        </ConfirmationDialog>
      )}
    </section>
  )
}
