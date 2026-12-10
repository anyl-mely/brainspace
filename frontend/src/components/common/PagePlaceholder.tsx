type PagePlaceholderProps = {
  title: string
  description?: string
}

export default function PagePlaceholder({
  title,
  description = 'Tính năng này hiện chưa khả dụng.',
}: PagePlaceholderProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <h1 className="mt-3 text-3xl font-bold">{title}</h1>

      <p className="mt-4 leading-relaxed text-slate-600">{description}</p>
    </section>
  )
}
