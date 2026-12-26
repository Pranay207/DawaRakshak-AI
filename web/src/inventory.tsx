import { useState } from 'react'
import { Download, History, Search } from 'lucide-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ImportEntry, Medicine, Page, Summary, Workspace } from './api'
import { dateLabel, request } from './api'
import { DetailValue, EmptyState, Heading, Loading, Notice, Pager } from './components'

import { ImportPanel } from './import-stock'

const PAGE_SIZE = 25

export function Inventory({ workspace, summary }: { workspace: Workspace; summary: Summary }) {
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const stock = useQuery({
    queryKey: [workspace, 'inventory', search, offset],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ q: search, offset: String(offset), limit: String(PAGE_SIZE) })
      return request<Page<Medicine> & { history: ImportEntry[] }>('/api/' + workspace + '/inventory?' + params, { signal })
    },
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <Heading
        title="Inventory"
        description="Import a stock file and check what will change before applying it."
        action={<a className="button button-secondary" href="/api/files/template"><Download size={17} aria-hidden="true" /> CSV template</a>}
      />

      <ImportPanel workspace={workspace} summary={summary} onApplied={() => setOffset(0)} />

      <section className="paper inventory-list" aria-labelledby="stock-heading">
        <div className="section-top">
          <div><h2 id="stock-heading">Current stock</h2><p>{summary.inventory_count.toLocaleString('en-IN')} inventory items</p></div>
          <label className="search-field">
            <Search size={17} aria-hidden="true" />
            <input type="search" aria-label="Search inventory" value={search} maxLength={160} placeholder="Find an item" onChange={event => { setSearch(event.target.value); setOffset(0) }} />
          </label>
        </div>
        {stock.isError && <Notice tone="error">{stock.error.message} <button className="text-button" onClick={() => stock.refetch()}>Retry</button></Notice>}
        {stock.isPending && <Loading text="Loading stock…" />}
        {stock.data && (
          stock.data.items.length > 0
            ? (
              <>
                <div className="scroll-table" role="region" aria-label="Current stock table" tabIndex={0} aria-busy={stock.isFetching}>
                  <table>
                    <thead><tr><th scope="col">Medicine</th><th scope="col">Ingredient</th><th scope="col">Strength</th><th scope="col">Dosage form</th><th scope="col">Shelf / bin</th><th scope="col">Manufacturer / pack</th></tr></thead>
                    <tbody>
                      {stock.data.items.map(item => (
                        <tr key={item.item_code}>
                          <th scope="row"><strong>{item.medicine_name}</strong><small>{item.item_code}</small></th>
                          <td><DetailValue value={item.ingredient} /></td>
                          <td><DetailValue value={item.strength} /></td>
                          <td><DetailValue value={item.dosage_form} /></td>
                          <td><DetailValue value={item.shelf} /></td><td><DetailValue value={item.manufacturer || ""}/><small>{item.package_version}</small></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager total={stock.data.total} offset={offset} limit={PAGE_SIZE} setOffset={setOffset} />
              </>
            )
            : <EmptyState title={search ? 'No matching stock items' : offset > 0 ? 'No items on this page' : 'No stock imported'} description={search ? 'Try a medicine name, ingredient, item code, or shelf.' : offset > 0 ? 'The stock list has changed. You can return to the first page.' : 'Use the import form above to add this dispensary’s stock.'} action={offset > 0 ? <button className="button button-secondary" onClick={() => setOffset(0)}>First page</button> : undefined} />
        )}
      </section>

      {stock.data && stock.data.history.length > 0 && (
        <details className="paper disclosure">
          <summary><History size={18} aria-hidden="true" /> Recent imports</summary>
          <div className="scroll-table" role="region" aria-label="Recent imports table" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Stock file</th><th scope="col">Applied on</th><th scope="col">Added</th><th scope="col">Updated</th><th scope="col">Removed</th></tr></thead>
              <tbody>
                {stock.data.history.map(entry => (
                  <tr key={entry.revision}>
                    <th scope="row"><strong>{entry.filename}</strong><small>Version {entry.revision}</small></th>
                    <td>{dateLabel(entry.imported_at)}</td>
                    <td>{entry.summary.added}</td>
                    <td>{entry.summary.updated}</td>
                    <td>{entry.summary.removed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  )
}
