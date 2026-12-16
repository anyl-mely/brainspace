import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { Alert, Button, LoadingState, PageHeader, Panel } from '../../components/ui/primitives'
import {
  cx,
  focusRing,
  learningProgressClass,
  secondaryLinkClass,
} from '../../components/ui/styles'
import { due, root, useRead, useScope, useUpdates } from './flashcard-data'
import { FlashcardFace } from './FlashcardFace'
import { Retry } from './Shared'
import {
  hasPending,
  reviewError,
  useRating,
  type Receipt,
  type StudyCard,
  type Rating,
} from './review-data'

const options = {
  AGAIN: [
    'Học lại',
    'Again',
    'Cuối phiên',
    'border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100',
  ],
  HARD: ['Khó', 'Hard', '1 ngày', 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'],
  GOOD: [
    'Tốt',
    'Good',
    '3 ngày',
    'border-indigo-200 bg-indigo-50 text-indigo-900 hover:bg-indigo-100',
  ],
  EASY: ['Dễ', 'Easy', '7 ngày', 'border-teal-200 bg-teal-50 text-teal-900 hover:bg-teal-100'],
} as const
const time = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' })

export function Review() {
  const scope = useScope()
  return <Workspace key={scope.join(':')} />
}

function Workspace() {
  useUpdates()
  const scope = useScope()
  const [recover, setRecover] = useState(() => hasPending(scope))
  const [notice, setNotice] = useState('')
  const [batch, setBatch] = useState(0)
  function restart(message = '') {
    setNotice(message)
    setRecover(false)
    setBatch((n) => n + 1)
  }
  return (
    <div className="mx-auto max-w-3xl space-y-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <PageHeader title="Ôn tập thẻ ghi nhớ" />
        <Link className={cx(secondaryLinkClass, 'max-sm:order-first')} to={root}>
          ← Về bộ thẻ
        </Link>
      </div>
      {notice && <Alert>{notice}</Alert>}
      {recover ? (
        <Turn
          restart={restart}
          advance={({ review, current }) =>
            restart(
              current.updatedAt === review.updatedAt
                ? 'Đã xác nhận đánh giá ' +
                    options[review.rating][0] +
                    '. Lần ôn tiếp theo lúc ' +
                    time.format(new Date(review.nextDueAt)) +
                    '.'
                : 'Đã xác nhận đánh giá trước đó. Thẻ đã thay đổi sau lần này.',
            )
          }
        />
      ) : (
        <Session key={batch} restart={restart} />
      )}
    </div>
  )
}

type Restart = (message?: string) => void
type Batch = { queue: StudyCard[]; size: number; total: number }
function Session({ restart }: { restart: Restart }) {
  const [batch, setBatch] = useState<Batch>()
  const query = useRead('/flashcards/due', due, !batch, !batch)
  if (!batch) {
    if (query.isError) return <Retry error={query.error} reload={query.refetch} />
    if (!query.data || !query.isFetchedAfterMount)
      return <LoadingState label="Đang tìm thẻ đến hạn…" />
    const { items, pagination } = query.data
    if (!items.length) return <Finish total={0} restart={restart} />
    // Freeze the first page for this session. An invalidation must never move its cursor.
    setBatch({
      queue: items.map((c, i) => ({ ...c, number: i + 1 })),
      size: items.length,
      total: pagination.total,
    })
    return null
  }
  const { queue, size, total } = batch
  const [card, ...rest] = queue
  if (!card) return <Finish total={size} restart={restart} />
  function advance({ review, current }: Receipt) {
    if (review.updatedAt !== current.updatedAt) {
      restart('Đánh giá đã được ghi nhận. Thẻ đã thay đổi sau đó nên danh sách được tải lại.')
      return
    }
    const next =
      review.rating === 'AGAIN'
        ? [...rest, { ...card, ...current, repeatOfReviewId: review.id }]
        : rest
    setBatch({ size, total, queue: next })
  }
  return (
    <>
      <div className="space-y-2 text-sm text-slate-600">
        <div aria-live="polite" className="flex flex-wrap justify-between gap-x-3 gap-y-1">
          <strong className="text-indigo-700">
            Hoàn thành {size - queue.length}/{size} thẻ
          </strong>
          <span>Còn {queue.length} thẻ trong phiên</span>
        </div>
        <progress
          className={cx(learningProgressClass, 'h-2 w-full')}
          aria-label="Tiến độ phiên ôn"
          value={size - queue.length}
          max={size}
        />
        {total > size && (
          <p>
            Phiên này gồm {size} trong {total} thẻ đến hạn. Bạn có thể ôn tiếp khi hoàn thành.
          </p>
        )}
      </div>
      <Turn key={card.id + card.updatedAt} card={card} advance={advance} restart={restart} />
    </>
  )
}

function Finish({ total, restart }: { total: number; restart: Restart }) {
  const query = useRead('/flashcards/due?limit=1', due, total > 0, true)
  const remaining =
    total === 0 ? 0 : query.isFetchedAfterMount ? query.data?.pagination.total : undefined
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <Panel className="text-center">
      <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-teal-50 text-teal-700">
        <LayoutIcon name={total ? 'quiz' : 'cards'} className="size-7" />
      </div>
      <h2 tabIndex={-1} ref={heading} className="text-xl font-bold outline-none">
        {total ? 'Hoàn thành phiên ôn' : 'Chưa có thẻ đến hạn'}
      </h2>
      {!!total && (
        <p>
          Bạn đã hoàn thành {total}/{total} thẻ.
        </p>
      )}
      {query.isError ? (
        <Retry error={query.error} reload={query.refetch} />
      ) : remaining === undefined ? (
        <LoadingState label="Đang kiểm tra số thẻ còn lại…" />
      ) : remaining > 0 ? (
        <>
          <p>Còn {remaining} thẻ đến hạn.</p>
          <Button onClick={() => restart()}>Ôn tiếp</Button>
        </>
      ) : (
        <p className="text-slate-600">
          {total
            ? 'Không còn thẻ đến hạn.'
            : 'Bạn có thể quay lại sau hoặc thêm thẻ mới vào bộ thẻ.'}
        </p>
      )}
      {!total && (
        <Link to={root + '/new'} className={secondaryLinkClass}>
          Tạo bộ thẻ
        </Link>
      )}
    </Panel>
  )
}

function Turn({
  card,
  advance,
  restart,
}: {
  card?: StudyCard
  advance: (data: Receipt) => void
  restart: Restart
}) {
  const [flipped, show] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const action = useRating(advance)
  const { selected, busy, error } = action
  useEffect(() => {
    ref.current?.focus()
    // On compact screens keep the face in view as the rating controls appear.
    if (flipped && window.innerWidth < 640) ref.current?.scrollIntoView?.({ block: 'start' })
  }, [flipped])
  return (
    <>
      {action.limited && (
        <Alert>
          Trình duyệt chặn lưu trữ. Nếu mất kết nối, hãy thử lại trong tab này trước khi tải lại
          hoặc đóng trang.
        </Alert>
      )}
      {card && !action.reauthenticate && (
        <>
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <FlashcardFace
              {...card}
              study={{ ref, flipped, locked: !!selected, flip: () => show(!flipped) }}
            />
            <div className="flex flex-wrap items-center justify-center gap-2 border-t border-slate-100 p-3 text-sm">
              <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-700">
                <LayoutIcon name="cards" className="size-4 shrink-0 text-indigo-600" />
                {card.deck.title}
              </span>
              <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700">
                {card.topic.label}
              </span>
              {card.repeatOfReviewId && (
                <span className="font-semibold text-rose-800">Học lại</span>
              )}
            </div>
          </div>
          {!flipped ? (
            <p className="text-center text-sm text-slate-600">
              Hãy nhớ lại câu trả lời rồi lật thẻ để tự đánh giá.
            </p>
          ) : (
            !selected && (
              <fieldset className="min-w-0 space-y-2">
                <legend className="w-full pb-2 text-center text-sm font-semibold">
                  Bạn nhớ câu trả lời ở mức nào?
                </legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
                  {ratingButtons(card, action.rate)}
                </div>
                <p className="text-center text-sm text-slate-600">
                  Học lại đưa thẻ về cuối phiên. Nếu thoát, thẻ sẽ đến hạn sau 10 phút kể từ lúc
                  đánh giá.
                </p>
              </fieldset>
            )
          )}
        </>
      )}
      {selected && (
        <Panel>
          <h2 className="font-semibold">
            {card ? 'Đánh giá' : 'Đánh giá cần xác nhận'} · {options[selected.rating][0]} (
            {options[selected.rating][1]})
          </h2>
          {busy ? (
            <LoadingState label="Đang xác nhận đánh giá…" />
          ) : (
            <>
              {action.checked ? (
                <Alert>
                  {action.checked === 'REPLAY'
                    ? 'Hãy gửi lại cùng đánh giá để nhận biên nhận.'
                    : action.checked === 'UNAVAILABLE'
                      ? 'Thẻ không còn khả dụng. Không thể xác minh lịch sử của thẻ này.'
                      : 'Thẻ đã thay đổi và không có đánh giá khớp với lần gửi này.'}
                </Alert>
              ) : (
                error && <Alert tone="error">{reviewError(error)}</Alert>
              )}
              {action.reauthenticate ? (
                <Button onClick={() => window.location.reload()}>Xác thực lại</Button>
              ) : action.rejected ? (
                <Button onClick={() => restart()}>Tải lại danh sách</Button>
              ) : (
                <>
                  <p className="text-sm">
                    Gửi lại cùng mã để xác nhận kết quả trước khi ôn tiếp. Bạn có thể về bộ thẻ và
                    quay lại trong tab này.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={action.retry}>Gửi lại đánh giá</Button>
                    {action.checkStatus && (
                      <Button variant="secondary" onClick={action.checkStatus}>
                        Kiểm tra trạng thái thẻ
                      </Button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </Panel>
      )}
    </>
  )
}

function ratingButtons(card: StudyCard, rate: (c: StudyCard, value: Rating) => void) {
  return (Object.keys(options) as Rating[]).map((value) => {
    const [label, english, interval, color] = options[value]
    return (
      <button
        key={value}
        type="button"
        className={cx(
          'flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border p-2 text-sm motion-safe:transition-colors',
          focusRing,
          color,
        )}
        onClick={() => rate(card, value)}
      >
        <span className="font-bold">
          {label} <span className="text-xs font-medium">({english})</span>
        </span>
        <span>{interval}</span>
      </button>
    )
  })
}
