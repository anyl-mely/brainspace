import { Button, TextArea } from '../../components/ui/primitives'
import { cx, focusRing } from '../../components/ui/styles'
import { TopicPicker } from '../learning-path/ItemEditor'
import { errors, letters, type Editable } from './quiz-data'

export function QuestionFields({
  q,
  issue,
  change,
}: {
  q: Editable
  issue?: ReturnType<typeof errors>
  change: (q: Editable) => void
}) {
  function swap(i: number) {
    const options = [...q.options]
    const prev = i - 1
    options.splice(prev, 2, q.options[i], q.options[prev])
    const correctIndex = q.correctIndex === i ? prev : q.correctIndex === prev ? i : q.correctIndex
    change({ ...q, options, correctIndex })
  }
  return (
    <div className="grid gap-4 text-sm font-medium">
      <div>
        <label htmlFor="question-prompt">Nội dung câu hỏi</label>
        <TextArea
          id="question-prompt"
          className="min-h-16 max-h-60 field-sizing-content"
          rows={2}
          required
          autoComplete="off"
          maxLength={500}
          value={q.prompt}
          placeholder="Nhập câu hỏi"
          aria-invalid={!!issue?.prompt}
          onChange={(e) => change({ ...q, prompt: e.target.value })}
        />
        {issue?.prompt && <p className="text-red-700">{issue.prompt}</p>}
      </div>
      <fieldset className="min-w-0 space-y-2">
        <legend className="font-semibold">Đáp án đúng</legend>
        <p className="font-normal text-slate-600">
          Nhập bốn lựa chọn khác nhau và đánh dấu một đáp án đúng.
        </p>
        {q.options.map((option, i) => (
          <div key={i}>
            <div
              className={cx(
                'flex min-w-0 items-center gap-2 rounded-xl border px-2 py-1.5',
                q.correctIndex === i ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200',
              )}
            >
              <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 px-1 text-slate-800">
                <input
                  type="radio"
                  name="correct-answer"
                  aria-label={'Đáp án đúng ' + letters[i]}
                  className={cx('size-4 accent-indigo-600', focusRing)}
                  checked={q.correctIndex === i}
                  onChange={() => change({ ...q, correctIndex: i })}
                />
                {letters[i]}
              </label>
              <TextArea
                rows={1}
                className="mt-0 max-h-60 min-w-0 flex-1 field-sizing-content"
                autoComplete="off"
                aria-label={'Lựa chọn ' + letters[i]}
                required
                maxLength={300}
                value={option}
                aria-invalid={!!issue?.options[i]}
                onChange={(e) =>
                  change({
                    ...q,
                    correctIndex:
                      q.correctIndex === i && !e.target.value.trim() ? null : q.correctIndex,
                    options: q.options.map((v, j) => (j === i ? e.target.value : v)),
                  })
                }
              />
              {i > 0 ? (
                <Button
                  className="w-11 px-1"
                  variant="ghost"
                  aria-label={'Đưa lựa chọn ' + letters[i] + ' lên'}
                  title="Đưa lên"
                  onClick={() => swap(i)}
                >
                  ↑
                </Button>
              ) : (
                <span className="w-11" />
              )}
            </div>
            {issue?.options[i] && <p className="text-red-700">{issue.options[i]}</p>}
          </div>
        ))}
        {issue?.answer && <p className="text-red-700">Chọn một đáp án đúng.</p>}
      </fieldset>
      <div>
        <label htmlFor="explanation">Lời giải</label>
        <TextArea
          id="explanation"
          className="min-h-20 max-h-80 field-sizing-content"
          rows={3}
          required
          maxLength={2000}
          autoComplete="off"
          aria-invalid={!!issue?.explanation}
          value={q.explanation}
          placeholder="Giải thích vì sao đáp án này đúng"
          onChange={(e) => change({ ...q, explanation: e.target.value })}
        />
        {issue?.explanation && <p className="text-red-700">Nhập lời giải từ 1 đến 2.000 ký tự.</p>}
      </div>
      <div>
        <TopicPicker
          subject="câu hỏi"
          value={q.topicLabel}
          choose={(topicLabel, t) => change({ ...q, topicLabel, topicId: t?.id })}
        />
        {issue?.topic && <p className="text-red-700">Chọn hoặc nhập chủ đề từ 1 đến 150 ký tự.</p>}
      </div>
    </div>
  )
}
