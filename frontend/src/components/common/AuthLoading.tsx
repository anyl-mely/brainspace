export default function AuthLoading() {
  return (
    <div role="status" className="flex min-h-[40vh] items-center justify-center">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="size-6 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent"
        />

        <p className="text-sm font-medium text-slate-600">Đang kiểm tra phiên đăng nhập…</p>
      </div>
    </div>
  )
}
