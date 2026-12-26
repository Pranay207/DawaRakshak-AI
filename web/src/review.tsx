import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight, ArrowUpRight, BookCheck, Check, ChevronRight, ClipboardList,
  Download, FileUp, History, MapPin, MessageSquare, Search,
} from 'lucide-react'
import type { Decision, Filter, Medicine, Page, Pair, ReviewEntry, Summary, Workspace } from './api'
import { dateLabel, decisionLabel, request, RequestError, workspacePath } from './api'
import { DetailValue, EmptyState, Heading, Loading, Notice, Pager, PairTitle, StatusTag } from './components'

import { useUser } from './auth'
import { PackageViewer } from './photos'
import { ChangeList } from './import-stock'

const REVIEW_LIMIT = 12
const REGISTER_LIMIT = 25
const filters: { value: Filter; label: string }[] = [
  { value: 'open', label: 'Open reviews' },
  { value: 'pending', label: 'To review' },
  { value: 'needs_info', label: 'Needs information' },
  { value: 'confirmed', label: 'Confirmed pairs' },
  { value: 'dismissed', label: 'Dismissed pairs' },
  { value: 'archived', label: 'Archived pairs' },
  { value: 'all', label: 'All current pairs' },
]

export function PairWorkspace({ workspace, summary, register }: { workspace: Workspace; summary: Summary; register: boolean }) {
  return register
    ? <Register workspace={workspace} summary={summary} />
    : <ReviewQueue workspace={workspace} summary={summary} />
}

function usePairs(workspace: Workspace, filter: Filter, search: string, offset: number, limit: number) {
  return useQuery({
    queryKey: [workspace, 'pairs', filter, search, offset, limit],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ status: filter, q: search, offset: String(offset), limit: String(limit) })
      return request<Page<Pair>>('/api/' + workspace + '/pairs?' + params, { signal })
    },
    placeholderData: keepPreviousData,
  })
}

function SearchBox({ value, change, label }: { value: string; change: (value: string) => void; label: string }) {
  return (
    <label className="search-field">
      <Search size={17} aria-hidden="true" />
      <input type="search" aria-label={label} placeholder="Name, ingredient or item code" value={value} maxLength={160} onChange={event => change(event.target.value)} />
    </label>
  )
}

function ReviewQueue({ workspace, summary }: { workspace: Workspace; summary: Summary }) {
  const location = useLocation()
  const [selected, setSelected] = useState<number | null>(() => {
    const id = Number(new URLSearchParams(location.search).get('pair'))
    return Number.isSafeInteger(id) && id > 0 ? id : null
  })
  const [filter, setFilter] = useState<Filter>(() => new URLSearchParams(location.search).get('pair') ? 'all' : 'open')
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const user = useUser()
  const [reviewer, setReviewer] = useState(user.name)
  const panel = useRef<HTMLElement>(null)
  const results = usePairs(workspace, filter, search, offset, REVIEW_LIMIT)
  const items = results.isPlaceholderData ? [] : results.data?.items ?? []
  const selectedId = selected ?? items[0]?.id ?? null

  function chooseFilter(next: Filter) {
    setSelected(null)
    setOffset(0)
    setFilter(next)
  }

  function choosePair(id: number) {
    setSelected(id)
    if (window.matchMedia('(max-width: 900px)').matches) {
      panel.current?.focus({ preventScroll: true })
      panel.current?.scrollIntoView({ block: 'start' })
    }
  }

  const counts = [
    { key: 'pending', value: summary.counts.pending, label: 'To review', icon: ClipboardList },
    { key: 'needs_info', value: summary.counts.needs_info, label: 'Needs information', icon: MessageSquare },
    { key: 'confirmed', value: summary.counts.confirmed, label: 'Confirmed pairs', icon: BookCheck },
  ] as const

  return (
    <>
      <Heading
        title="Review queue"
        description="Review medicines with similar names and record your decision."
        action={<Link className="button button-primary" to={workspacePath(workspace, 'inventory')}><FileUp size={17} aria-hidden="true" /> Import stock</Link>}
      />

      {summary.inventory_count === 0
        ? <div className="paper"><EmptyState title="Import your first stock file" description="The review queue will show possible look-alike and sound-alike medicine pairs from this dispensary." action={<Link className="button button-primary" to={workspacePath(workspace, 'inventory')}>Go to inventory <ArrowRight size={17} aria-hidden="true" /></Link>} /></div>
        : (
          <>
            <div className="summary-metrics" aria-label="Review counts">
              {counts.map(({ key, value, label, icon: Icon }) => (
                <button key={key} type="button" className={'metric' + (filter === key ? ' metric-active' : '')} aria-pressed={filter === key} onClick={() => chooseFilter(filter === key ? 'open' : key)}>
                  <span className={'metric-icon metric-' + key}><Icon size={20} strokeWidth={1.75} aria-hidden="true" /></span>
                  <span><strong>{value.toLocaleString('en-IN')}</strong><span>{label}</span></span>
                  <ChevronRight size={17} className="metric-arrow" aria-hidden="true" />
                </button>
              ))}
            </div>

            <div className="review-layout">
              <section className="paper queue" aria-labelledby="queue-heading">
                <div className="queue-top">
                  <div className="queue-title"><h2 id="queue-heading">Medicine pairs</h2><span>{results.data && !results.isPlaceholderData ? results.data.total : '…'}</span></div>
                  <SearchBox value={search} change={value => { setSearch(value); setOffset(0); setSelected(null) }} label="Search medicine pairs" />
                  <label className="filter-label">
                    <span className="sr-only">Filter reviews</span>
                    <select aria-label="Filter reviews" value={filter} onChange={event => chooseFilter(event.target.value as Filter)}>
                      {filters.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </label>
                </div>
                {results.isError && <Notice tone="error">{results.error.message} <button className="text-button" onClick={() => results.refetch()}>Retry</button></Notice>}
                {(results.isPending || results.isPlaceholderData) && <Loading text="Finding medicine pairs…" />}
                {results.data && !results.isPlaceholderData && (items.length
                  ? (
                    <>
                      <ul className="queue-items">
                        {items.map(pair => (
                          <li key={pair.id}>
                            <button
                              type="button"
                              className={'queue-item' + (pair.id === selectedId ? ' queue-active' : '')}
                              aria-pressed={pair.id === selectedId}
                              onClick={() => choosePair(pair.id)}
                            >
                              <span className="queue-pair"><PairTitle pair={pair} /></span>
                              <span className="queue-sub">
                                <StatusTag pair={pair} />
                                {pair.reopened && <span>Stock changed</span>}
                              </span>
                              <ChevronRight size={17} className="queue-chevron" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                      <Pager total={results.data.total} offset={offset} limit={REVIEW_LIMIT} setOffset={next => { setOffset(next); setSelected(null) }} />
                    </>
                  )
                  : <EmptyState title={search ? 'No matches for that search' : 'No pairs in this view'} description={search ? 'Try another medicine name or change the filter.' : offset > 0 ? 'The queue has changed. You can return to the first page.' : 'You can change the filter to see other reviews.'} action={offset > 0 ? <button onClick={() => setOffset(0)} className="button button-secondary">First page</button> : undefined} />
                )}
              </section>

              <section className="paper detail" aria-label="Selected medicine pair" tabIndex={-1} ref={panel}>
                {selectedId
                  ? <PairDetails key={selectedId} workspace={workspace} pairId={selectedId} reviewer={reviewer} setReviewer={setReviewer} onSaved={() => setSelected(selectedId)} />
                  : <EmptyState title="Select a medicine pair" description="The medicine details, reasons, and review form will appear here." />}
              </section>
            </div>
          </>
        )}
    </>
  )
}

function MedicineRecord({ medicine, label }: { medicine: Medicine; label: string }) {
  return (
    <section className="medicine-record" aria-label={label + ': ' + medicine.medicine_name}>
      <p className="medicine-label">{label}<span>{medicine.item_code}</span></p>
      <h3>{medicine.medicine_name}</h3>
      <dl>
        <div><dt>Active ingredient</dt><dd><DetailValue value={medicine.ingredient} /></dd></div>
        <div><dt>Strength</dt><dd><DetailValue value={medicine.strength} /></dd></div>
        <div><dt>Dosage form</dt><dd><DetailValue value={medicine.dosage_form} /></dd></div>
        <div><dt>Manufacturer</dt><dd><DetailValue value={medicine.manufacturer || ""}/></dd></div>
        <div><dt>Package version</dt><dd><DetailValue value={medicine.package_version || ""}/></dd></div>
        <div><dt>Route</dt><dd><DetailValue value={medicine.route || ""}/></dd></div>
        <div className="shelf-row"><dt><MapPin size={15} aria-hidden="true" /> Shelf / bin</dt><dd><DetailValue value={medicine.shelf} /></dd></div>
      </dl>
    </section>
  )
}

function PairDetails({
  workspace, pairId, reviewer, setReviewer, onSaved,
}: {
  workspace: Workspace; pairId: number; reviewer: string; setReviewer: (name: string) => void; onSaved: () => void;
}) {
  const client = useQueryClient()
  const user = useUser()
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const pair = useQuery({
    queryKey: [workspace, 'pair', pairId],
    queryFn: ({ signal }) => request<Pair>('/api/' + workspace + '/pairs/' + pairId, { signal }),
  })

  if (pair.isPending) return <Loading text="Loading medicine details…" />
  if (pair.isError) return <Notice tone="error">{pair.error.message} <button className="text-button" onClick={() => pair.refetch()}>Retry</button></Notice>

  const item = pair.data
  const showForm = user.role !== 'staff' && item.active && (item.status === 'pending' || editing)
  return (
    <>
      <header className="detail-heading">
        <div className="detail-meta">
          <StatusTag pair={item} />
          {item.active && item.priority > 1 && <span className="priority-text"><span aria-hidden="true" /> Review first</span>}
          <span className="pair-id">Pair {item.id}</span>
        </div>
        <h2><PairTitle pair={item} /></h2>
        <p>Compare these records with the stock before deciding.</p>
      </header>

      {!item.active && <Notice>This pair is archived. Its review history remains available below.</Notice>}
      {item.active && item.reopened && <Notice tone="warning">The stock details have changed. Please review the pair again.</Notice>}

      {!!item.changes?.length && <details className="stock-changes" open={item.reopened}><summary>What changed in stock</summary>{item.changes.map((c,i)=><div key={i}><p className="muted small">Stock version {c.revision} · {dateLabel(c.at)}</p><ChangeList changes={c.fields.map(f=>({item_code:f.item_code,fields:[f]}))}/></div>)}</details>}
      {user.role === 'staff' && <Notice>A pharmacist reviewer records the decision. You can compare records, add package photos and complete your assigned actions.</Notice>}
      <div className="medicine-grid">
        <MedicineRecord medicine={item.medicines[0]} label="Medicine A" />
        <MedicineRecord medicine={item.medicines[1]} label="Medicine B" />
      </div>

      <details className="package-disclosure"><summary>Compare actual package photos</summary><div className="photo-grid"><PackageViewer workspace={workspace} code={item.medicines[0].item_code}/><PackageViewer workspace={workspace} code={item.medicines[1].item_code}/></div><Link className="inline-link" to={workspacePath(workspace,'photos')}>Add or update package photos</Link></details>
      {item.active && item.status === 'confirmed' && user.role !== 'staff' && <div className="assign-link"><Link className="button button-secondary" to={workspacePath(workspace,'actions')+'?pair='+item.id}>Assign a follow-up action</Link></div>}
      <section className="flag-reasons" aria-labelledby="reason-heading">
        <h3 id="reason-heading">Why this pair was flagged</h3>
        <ul>{item.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
        {item.reference && <a className="inline-link" href={item.reference.url} target="_blank" rel="noreferrer">{item.reference.label}<ArrowUpRight size={15} aria-hidden="true" /></a>}
      </section>

      {saved && <Notice tone="success"><strong>Review saved.</strong> {item.status === 'confirmed' ? 'This pair is now in the LASA register.' : 'Your decision is available in the review history.'}</Notice>}
      {showForm && (
        <ReviewForm
          pair={item} workspace={workspace} reviewer={reviewer} setReviewer={setReviewer} refresh={pair.refetch}
          cancel={editing ? () => setEditing(false) : undefined}
          onSaved={updated => {
            onSaved()
            client.setQueryData([workspace, 'pair', pairId], updated)
            setSaved(true)
            setEditing(false)
            void client.invalidateQueries({ queryKey: [workspace, 'summary'] })
            void client.invalidateQueries({ queryKey: [workspace, 'pairs'] })
          }}
        />
      )}
      {!showForm && item.active && item.current_review && (
        <section className="saved-review" aria-labelledby="saved-heading">
          <div><h3 id="saved-heading">Current decision</h3><ReviewSummary entry={item.current_review} /></div>
          {user.role !== "staff" && <button type="button" className="button button-secondary" onClick={() => { setEditing(true); setSaved(false) }}>Update decision</button>}
        </section>
      )}

      {(item.history?.length ?? 0) > 0 && (
        <details className="review-history">
          <summary><History size={17} aria-hidden="true" /> Review history <span>{item.history?.length}</span></summary>
          <ol>
            {item.history?.map((entry, index) => (
              <li key={entry.reviewed_at + index}>
                <ReviewSummary entry={entry} />
                <p className="history-stock">Stock version {entry.stock_revision} · {entry.medicines.map(med => [med.medicine_name, med.strength, med.shelf].filter(Boolean).join(' · ')).join(' / ')}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  )
}

function ReviewSummary({ entry }: { entry: ReviewEntry }) {
  return (
    <>
      <p><strong>{decisionLabel[entry.decision]}</strong> · {entry.reviewer} · {dateLabel(entry.reviewed_at)}</p>
      {entry.note && <p className="reviewed-note">{entry.note}</p>}
      {entry.action && <p className="reviewed-note"><strong>Follow-up:</strong> {entry.action}</p>}
    </>
  )
}

const choices = [
  { value: 'confirmed', label: 'Confirm pair', hint: 'Add to the LASA register.' },
  { value: 'dismissed', label: 'Dismiss flag', hint: 'Record why the pair was dismissed.' },
  { value: 'needs_info', label: 'Needs information', hint: 'Keep it open for follow-up.' },
] as const

function ReviewForm({ pair, workspace, reviewer, setReviewer, refresh, cancel, onSaved }: {
  pair: Pair; workspace: Workspace; reviewer: string; setReviewer: (name: string) => void;
  refresh: () => Promise<unknown>; cancel?: () => void; onSaved: (pair: Pair) => void;
}) {
  const [decision, setDecision] = useState<Decision | ''>(pair.current_review?.decision ?? '')
  const [note, setNote] = useState(pair.current_review?.note ?? '')
  const [action, setAction] = useState(pair.current_review?.action ?? '')
  const [version, setVersion] = useState(pair.version)
  const [localError, setLocalError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  void setReviewer
  const noteRequired = decision === 'dismissed' || decision === 'needs_info'
  const save = useMutation({
    mutationFn: (value: Decision) => request<Pair>('/api/' + workspace + '/pairs/' + pair.id + '/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, decision: value, reviewer: reviewer.trim(), note: note.trim(), action: action.trim() }),
    }),
    onSuccess: onSaved,
  })
  const stale = version !== pair.version || (save.error instanceof RequestError && save.error.status === 409)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (stale || save.isPending) return
    if (!decision) { setLocalError('Please choose a decision.'); return }
    if (reviewer.trim().length < 2) { setLocalError('Please enter your name before saving.'); return }
    if (noteRequired && !note.trim()) { setLocalError('Please add a short note for the next reviewer.'); return }
    setLocalError('')
    save.mutate(decision)
  }

  return (
    <form className="review-form" onSubmit={submit} aria-labelledby="record-heading">
      <h3 id="record-heading">Record your decision</h3>
      <p>Your decision and the stock details are saved together.</p>
      {stale && (
        <Notice tone="warning">
          This pair was updated. Check the current details before saving.
          {' '}<button className="text-button" type="button" disabled={refreshing} onClick={async () => {
            setRefreshing(true)
            try { await refresh(); save.reset() } finally { setRefreshing(false) }
          }}>{refreshing ? 'Refreshing…' : 'Refresh pair'}</button>
          {version !== pair.version && <button className="text-button confirm-updated" type="button" onClick={() => { setVersion(pair.version); save.reset() }}>I checked the updated details</button>}
        </Notice>
      )}
      <fieldset className="review-fields" disabled={save.isPending}>
        <legend className="sr-only">Review decision</legend>
        <div className="decision-options">
          {choices.map(choice => (
            <label key={choice.value} className={'decision-option' + (decision === choice.value ? ' decision-selected' : '')}>
              <input type="radio" name="decision" value={choice.value} checked={decision === choice.value} onChange={() => { setDecision(choice.value); setLocalError('') }} />
              <span><strong>{choice.label}</strong><small>{choice.hint}</small></span>
            </label>
          ))}
        </div>
        <div className="review-form-grid">
          <label><span>Reviewer name</span><input name="reviewer" readOnly value={reviewer} title="Recorded from your signed-in account" /></label>
          <label><span>Follow-up <small>Optional</small></span><input name="action" maxLength={500} placeholder="For example, check both shelves" value={action} onChange={event => setAction(event.target.value)} /></label>
        </div>
        <label className="note-field"><span>Review note <small>{noteRequired ? 'Required' : 'Optional'}</small></span><textarea name="note" rows={2} required={noteRequired} maxLength={1000} placeholder="Add the reason or details the next reviewer needs." value={note} onChange={event => setNote(event.target.value)} /></label>
      </fieldset>

      {localError && <Notice tone="error">{localError}</Notice>}
      {save.isError && !stale && <Notice tone="error">{save.error.message}</Notice>}
      <div className="review-submit">
        {cancel && <button type="button" className="button button-secondary" onClick={cancel} disabled={save.isPending}>Cancel</button>}
        <button type="submit" className="button button-primary" disabled={save.isPending || stale}><Check size={17} aria-hidden="true" />{save.isPending ? 'Saving…' : 'Save decision'}</button>
      </div>
    </form>
  )
}

function Register({ workspace, summary }: { workspace: Workspace; summary: Summary }) {
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const result = usePairs(workspace, 'confirmed', search, offset, REGISTER_LIMIT)

  return (
    <>
      <Heading
        title="LASA register"
        description="Pharmacist-confirmed look-alike and sound-alike pairs for the current stock."
        action={<a className="button button-primary" href={'/api/' + workspace + '/register.csv'}><Download size={17} aria-hidden="true" /> Download CSV</a>}
      />
      <section className="paper register-table" aria-labelledby="register-heading">
        <div className="section-top">
          <div><h2 id="register-heading">Confirmed pairs</h2><p>{summary.counts.confirmed.toLocaleString('en-IN')} in this workspace</p></div>
          <SearchBox value={search} change={value => { setSearch(value); setOffset(0) }} label="Search the register" />
        </div>
        {result.isError && <Notice tone="error">{result.error.message} <button className="text-button" onClick={() => result.refetch()}>Retry</button></Notice>}
        {result.isPending && <Loading text="Loading confirmed pairs…" />}
        {result.data && (result.data.items.length
          ? (
            <>
              <div className="scroll-table" role="region" aria-label="Confirmed medicine pairs" tabIndex={0} aria-busy={result.isFetching}>
                <table>
                  <thead><tr><th scope="col">Medicine pair</th><th scope="col">Shelf / bin</th><th scope="col">Confirmed by</th><th scope="col">Follow-up</th><th scope="col"><span className="sr-only">Details</span></th></tr></thead>
                  <tbody>
                    {result.data.items.map(pair => (
                      <tr key={pair.id}>
                        <th scope="row"><strong><PairTitle pair={pair} /></strong><small>Pair {pair.id}</small></th>
                        <td>{pair.medicines[0].shelf || 'Unlisted'} / {pair.medicines[1].shelf || 'Unlisted'}</td>
                        <td><strong>{pair.current_review?.reviewer}</strong>{pair.current_review && <small>{dateLabel(pair.current_review.reviewed_at)}</small>}</td>
                        <td><DetailValue value={pair.current_review?.action ?? ''} /></td>
                        <td><Link className="inline-link" to={workspacePath(workspace, 'review') + '?pair=' + pair.id} aria-label={'Open pair ' + pair.id}>Open <ChevronRight size={16} aria-hidden="true" /></Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager total={result.data.total} offset={offset} limit={REGISTER_LIMIT} setOffset={setOffset} />
            </>
          )
          : <EmptyState title={search ? 'No matching confirmed pairs' : 'No confirmed pairs yet'} description={search ? 'Try another medicine name or item code.' : offset > 0 ? 'The register has changed. You can return to the first page.' : 'Pairs appear here after a pharmacist confirms them in the review queue.'} action={offset > 0 ? <button onClick={() => setOffset(0)} className="button button-secondary">First page</button> : !search ? <Link className="button button-secondary" to={workspacePath(workspace, 'review')}>Open review queue <ArrowRight size={16} aria-hidden="true" /></Link> : undefined} />
        )}
      </section>
    </>
  )
}
