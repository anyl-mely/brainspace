type PagePlaceholderProps = {
  title: string
  description?: string
}

export default function PagePlaceholder({
  title,
  description = 'This feature will be implemented in an upcoming milestone.',
}: PagePlaceholderProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <p className="text-xs font-semibold tracking-widest text-indigo-600 uppercase">
        BrainSpace · Foundation
      </p>

      <h1 className="mt-3 text-3xl font-bold">{title}</h1>

      <p className="mt-4 leading-relaxed text-slate-600">{description}</p>

      <div className="mt-6 rounded-lg bg-indigo-50 p-4 text-sm text-indigo-700">
        Foundation placeholder — development in progress.
      </div>
    </section>
  )
}
