"use client"

import * as React from "react"
import { ChevronDown, Search, X } from "lucide-react"
import { cn } from "@/lib/utils"

export interface PickOption {
  readonly id: string
  /** What the user recognises: a name, not an identifier. */
  readonly label: string
  /** Shown muted beside the label — a date of birth, a district, a code. */
  readonly hint?: string | null
}

interface PersonPickerProps {
  value: string
  onChange: (id: string) => void
  placeholder?: string
  /** Endpoint that returns `{ people: [{ id, fullName, dateOfBirth }] }`. */
  endpoint?: string
  disabled?: boolean
  invalid?: boolean
}

interface Loaded {
  id: string
  fullName: string
  dateOfBirth: string | null
}

/** Formats a date of birth for the muted hint, or nothing when it is unknown. */
const bornHint = (iso: string | null): string | null => {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : `b. ${date.getFullYear()}`
}

/**
 * A searchable list of people.
 *
 * Replaces a field that asked for an opaque database identifier. The list loads on focus rather
 * than on mount, so opening a form does not fetch the register nobody has asked for yet, and it
 * narrows server-side as the user types so a register of five thousand people is still usable.
 */
export function PersonPicker({
  value,
  onChange,
  placeholder = "Start typing a name…",
  endpoint = "/api/persons",
  disabled = false,
  invalid = false,
}: PersonPickerProps) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [options, setOptions] = React.useState<PickOption[]>([])
  const [loading, setLoading] = React.useState(false)
  const [failure, setFailure] = React.useState<string | null>(null)
  const [loaded, setLoaded] = React.useState(false)
  const container = React.useRef<HTMLDivElement>(null)

  const selected = options.find((option) => option.id === value) ?? null

  const load = React.useCallback(async (term: string) => {
    setLoading(true)
    setFailure(null)
    try {
      const url = term ? `${endpoint}?q=${encodeURIComponent(term)}` : endpoint
      const response = await fetch(url, { cache: "no-store" })
      const body = await response.json()
      if (!response.ok || !body.success) throw new Error(body.error ?? "Could not load people")
      setOptions((body.people as Loaded[]).map((person) => ({
        id: person.id,
        label: person.fullName,
        hint: bornHint(person.dateOfBirth),
      })))
      setLoaded(true)
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Could not load people")
    } finally {
      setLoading(false)
    }
  }, [endpoint])

  // Debounced, so typing a name is one request rather than one per keystroke.
  React.useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => { void load(query) }, 220)
    return () => clearTimeout(timer)
  }, [open, query, load])

  // Close on an outside click, the way any other dropdown behaves.
  React.useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (container.current && !container.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [open])

  return (
    <div className="relative" ref={container}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => { setOpen((wasOpen) => !wasOpen); if (!loaded) void load("") }}
        className={cn(
          "flex h-10 w-full items-center justify-between rounded-md border border-input bg-transparent px-3 py-2 text-sm",
          "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          invalid && "border-destructive",
          disabled && "cursor-not-allowed opacity-50",
        )}
      >
        <span className={selected ? "truncate" : "text-muted-foreground truncate"}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
      </button>

      {open ? (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover text-popover-foreground shadow-md">
          <div className="flex items-center gap-2 border-b px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 opacity-50" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by name"
              className="h-7 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
                <X className="h-3.5 w-3.5 opacity-50 hover:opacity-100" />
              </button>
            ) : null}
          </div>

          <div role="listbox" className="max-h-56 overflow-y-auto py-1">
            {loading && options.length === 0 ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">Loading…</p>
            ) : failure ? (
              <p className="px-3 py-2 text-sm text-destructive">{failure}</p>
            ) : options.length === 0 ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">
                {query ? `No one matches “${query}”.` : "No people recorded yet."}
              </p>
            ) : (
              options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={option.id === value}
                  onClick={() => { onChange(option.id); setOpen(false); setQuery("") }}
                  className={cn(
                    "flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent",
                    option.id === value && "bg-accent",
                  )}
                >
                  <span className="truncate">{option.label}</span>
                  {option.hint ? <span className="ml-2 shrink-0 text-xs text-muted-foreground">{option.hint}</span> : null}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

interface OptionSelectProps {
  value: string
  onChange: (id: string) => void
  options: readonly PickOption[]
  placeholder?: string
  emptyLabel?: string
  disabled?: boolean
  invalid?: boolean
}

/** A plain dropdown for lists small enough to show whole — units, venues, positions. */
export function OptionSelect({
  value,
  onChange,
  options,
  placeholder = "Choose…",
  emptyLabel = "Nothing to choose from yet.",
  disabled = false,
  invalid = false,
}: OptionSelectProps) {
  const chosen = options.find((option) => option.id === value) ?? null
  return (
    <div className="relative">
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          "flex h-10 w-full appearance-none rounded-md border border-input bg-transparent px-3 py-2 pr-8 text-sm",
          "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          invalid && "border-destructive",
          disabled && "cursor-not-allowed opacity-50",
        )}
      >
        <option value="">{chosen ? chosen.label : placeholder}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>{option.label}</option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 top-3 h-4 w-4 opacity-50" />
      {options.length === 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">{emptyLabel}</p>
      ) : null}
    </div>
  )
}