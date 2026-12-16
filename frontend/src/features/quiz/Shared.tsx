import { Link } from 'react-router'
import { Alert, Button } from '../../components/ui/primitives'
import { cx, focusRing } from '../../components/ui/styles'
import { message, root } from './quiz-data'

export function Back() {
  return (
    <Link
      to={root}
      className={cx(
        'inline-flex min-h-11 items-center text-sm font-semibold text-indigo-700 hover:underline',
        focusRing,
      )}
    >
      ← Bài kiểm tra
    </Link>
  )
}
export function Retry({ error, reload }: { error: unknown; reload: () => void }) {
  return (
    <Alert tone="error">
      {message(error)}{' '}
      <Button variant="secondary" onClick={reload}>
        Tải lại
      </Button>
    </Alert>
  )
}
