import type { AuthMode } from './layout-policy'
import type { ReactNode } from 'react'
import { LayoutIcon } from './LayoutChrome'

const content = {
  login: {
    eyebrow: 'Không gian học tập cá nhân',
    title: 'Học thông minh hơn, từng ngày.',
    description:
      'Đăng nhập để tiếp tục hành trình học tập và quản lý tài khoản BrainSpace của bạn.',
    steps: [
      'Tổ chức mục tiêu học tập',
      'Xây dựng thói quen học tập',
      'Chủ động cải thiện kiến thức',
    ],
  },
  registration: {
    eyebrow: 'Tạo tài khoản học viên',
    title: 'Bắt đầu hành trình của bạn.',
    description:
      'Xác thực địa chỉ email trước khi tạo tài khoản. Chỉ người sở hữu email mới có thể hoàn tất đăng ký.',
    steps: ['Nhập địa chỉ email', 'Xác thực mã OTP', 'Hoàn tất thông tin tài khoản'],
  },
  recovery: {
    eyebrow: 'Khôi phục tài khoản',
    title: 'Trở lại không gian học tập.',
    description:
      'Sử dụng email đã đăng ký để xác thực và đặt lại mật khẩu. Không chia sẻ mã xác thực với người khác.',
    steps: ['Nhập email tài khoản', 'Xác thực mã khôi phục', 'Thiết lập mật khẩu mới'],
  },
} as const

// Only composition: OTP stages, timers, inputs and handlers stay in the
// existing feature components. These steps describe the flow, not live progress.
export function AuthExperience({ mode, children }: { mode: AuthMode; children: ReactNode }) {
  const item = content[mode]
  return (
    <div className="mx-auto grid w-full max-w-6xl items-stretch gap-6 lg:min-h-[610px] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-10">
      <aside
        aria-label="Giới thiệu BrainSpace"
        className="relative hidden overflow-hidden rounded-2xl bg-linear-to-br from-indigo-700 via-indigo-800 to-slate-900 p-10 text-white lg:flex lg:flex-col lg:justify-between"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -right-24 size-80 rounded-full border border-white/15"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -bottom-40 size-96 rounded-full border-2 border-white/10"
        />
        <div className="relative space-y-6">
          <span className="inline-flex size-14 items-center justify-center rounded-2xl bg-white/15">
            <LayoutIcon name={mode === 'recovery' ? 'shield' : 'ai'} className="size-8" />
          </span>
          <p className="text-sm font-semibold tracking-wide text-indigo-100">{item.eyebrow}</p>
          <p className="max-w-sm text-4xl leading-tight font-bold tracking-tight">{item.title}</p>
          <p className="max-w-md text-sm leading-7 text-indigo-100">{item.description}</p>
          <ul className="space-y-3 border-t border-white/15 pt-6">
            {item.steps.map((step, index) => (
              <li key={step} className="flex items-center gap-3 text-sm font-medium text-white">
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/15"
                >
                  {mode === 'login' ? <LayoutIcon name="book" className="size-4" /> : index + 1}
                </span>
                {step}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-12 text-sm font-medium text-indigo-100">
          BrainSpace · Learn Smarter. Think Deeper.
        </p>
      </aside>
      <section
        aria-label="Biểu mẫu tài khoản"
        className="flex min-w-0 items-center justify-center rounded-2xl border border-slate-200 bg-white px-3 py-6 shadow-sm sm:px-8 sm:py-10"
      >
        <div className="w-full max-w-lg min-w-0">{children}</div>
      </section>
    </div>
  )
}
