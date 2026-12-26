import type { ReactNode } from 'react'
import { AlertCircle, ChevronLeft, ChevronRight, Inbox, LoaderCircle } from 'lucide-react'
import type { ImportEntry, Pair } from './api'
import { dateLabel, decisionLabel } from './api'

export function Heading({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <header className="page-heading">
      <div>
        <h1 id="page-title" tabIndex={-1}>{title}</h1>
        <p>{description}</p>
      </div>
      {action && <div className="heading-action">{action}</div>}
    </header>
  )
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' | 'success' | 'warning' }) {
  return (
    <div className={'notice notice-' + tone} role={tone === 'error' ? 'alert' : tone === 'success' ? 'status' : undefined}>
      <AlertCircle size={17} aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

export function Loading({ text = 'Loading the workspace…' }: { text?: string }) {
  return <div className="loading" role="status"><LoaderCircle className="animate-spin" size={18} aria-hidden="true" />{text}</div>
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-icon"><Inbox size={24} strokeWidth={1.65} aria-hidden="true" /></span>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  )
}

export function StatusTag({ pair }: { pair: Pair }) {
  const status = pair.active ? pair.status : 'archived'
  return <span className={'status-tag status-' + status}>{status === 'archived' ? 'Archived' : decisionLabel[status]}</span>
}

export function Pager({ total, offset, limit, setOffset }: { total: number; offset: number; limit: number; setOffset: (value: number) => void }) {
  if (!total) return null
  return (
    <div className="pager">
      <span>{offset + 1}–{Math.min(offset + limit, total)} of {total}</span>
      <div>
        <button className="icon-button" type="button" title="Previous page" aria-label="Previous page" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
          <ChevronLeft size={17} aria-hidden="true" />
        </button>
        <button className="icon-button" type="button" title="Next page" aria-label="Next page" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

export function LastImport({ entry }: { entry: ImportEntry | null }) {
  return <span>{entry ? 'Last stock import ' + dateLabel(entry.imported_at) : 'Waiting for first stock import'}</span>
}

export function DetailValue({ value }: { value: string }) {
  return value || <span className="missing-value">Unlisted</span>
}

export function PairTitle({ pair }: { pair: Pair }) {
  return (
    <>
      <span>{pair.medicines[0].medicine_name}</span>
      <span className="pair-separator" aria-hidden="true">/</span>
      <span className="sr-only"> and </span>
      <span>{pair.medicines[1].medicine_name}</span>
    </>
  )
}
