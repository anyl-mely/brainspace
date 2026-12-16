import { useState } from 'react'
import { Button, TextInput } from '../../components/ui/primitives'

export function useFilter() {
  const [page, setPage] = useState(1)
  const [input, set] = useState('')
  const [search, find] = useState('')
  return {
    page,
    setPage,
    search,
    params: new URLSearchParams({ search, page: String(page) }),
    field: (label: string) => (
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          find(input.trim())
          setPage(1)
        }}
      >
        <label className="min-w-0 flex-1 basis-40 text-sm font-medium">
          {label}
          <TextInput
            type="search"
            maxLength={150}
            value={input}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <Button type="submit" variant="secondary">
          Tìm
        </Button>
      </form>
    ),
  }
}
