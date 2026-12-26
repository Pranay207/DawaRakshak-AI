import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Upload, ArrowRight, Download } from 'lucide-react'
import type { AppliedImport, ImportPreview, Medicine, Mode, Summary, Workspace } from './api'
import { importData, post, request, workspacePath } from './api'
import { Notice } from './components'

interface Inspection { headers: string[]; row_count: number; suggested: Record<string,string>; fields: string[] }
interface Profile { id: number; name: string; mapping: Record<string,string> }
export function fieldLabel(field: string) { return ({ medicine_name: 'Medicine / brand name', item_code: 'Item code', dosage_form: 'Dosage form', package_photo: 'Package photo', package_version: 'Package version' } as Record<string,string>)[field] || field.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase()) }
export interface Difference { field: string; before: string; after: string; item_code?: string }
export function ChangeList({ changes }: { changes: { item_code: string; fields: Difference[] }[] }) {
  return <div className="changes-list">{changes.map((change,i) => <div className="change-record" key={i}><strong>{change.item_code}</strong>{change.fields.map((f,j) => <p key={j}><span>{fieldLabel(f.field)}</span> <del>{f.before || 'Not recorded'}</del><ArrowRight size={13} aria-label="changed to" /><ins>{f.after || 'Not recorded'}</ins></p>)}</div>)}</div>
}
export function ImportPanel({ workspace, summary, onApplied }: { workspace: Workspace; summary: Summary; onApplied: () => void }) {
  const client = useQueryClient()
  const [file, setFile] = useState<File|null>(null)
  const [mode, setMode] = useState<Mode>('merge')
  const [inspection, setInspection] = useState<Inspection|null>(null)
  const [mapping, setMapping] = useState<Record<string,string>>({})
  const [preview, setPreview] = useState<ImportPreview|null>(null)
  const [confirm, setConfirm] = useState(false)
  const [profileName, setProfileName] = useState('')
  const [completion, setCompletion] = useState<AppliedImport|null>(null)
  const [error, setError] = useState('')
  const profiles = useQuery({ queryKey: [workspace, 'mapping-profiles'], queryFn: () => request<Profile[]>('/api/'+workspace+'/mapping-profiles') })
  const inspect = useMutation({
    mutationFn: (stock: File) => { const form = new FormData(); form.set('file',stock); return request<Inspection>('/api/'+workspace+'/imports/inspect',{ method:'POST', body:form }) },
    onSuccess: data => { setInspection(data); setMapping(data.suggested) },
  })
  const check = useMutation({ mutationFn: () => request<ImportPreview>('/api/'+workspace+'/imports/preview',{ method:'POST', body:importData(file!,mode,undefined,false,mapping) }), onSuccess: setPreview })
  const apply = useMutation({
    mutationFn: () => request<AppliedImport>('/api/'+workspace+'/imports/apply',{ method:'POST',body:importData(file!,mode,preview!,confirm,mapping) }),
    onSuccess: async data => { setCompletion(data);setPreview(null);setInspection(null);setFile(null);setConfirm(false);onApplied();await client.invalidateQueries({queryKey:[workspace]}) },
  })
  const saveProfile = useMutation({ mutationFn: () => post('/api/'+workspace+'/mapping-profiles',{name:profileName,mapping}), onSuccess: () => client.invalidateQueries({queryKey:[workspace,'mapping-profiles']}) })
  const busy = inspect.isPending || check.isPending || apply.isPending
  function changed() { setPreview(null);setConfirm(false);setCompletion(null);check.reset();apply.reset();saveProfile.reset() }
  const hasChanges = preview && !!(preview.summary.added || preview.summary.updated || preview.summary.removed)
  return <section className="paper import-panel">
    <div className="import-panel-heading"><span className="feature-icon"><Upload size={22}/></span><div><h2>Import stock</h2><p>Choose an inventory export, match the columns, then review the changes. Do not upload patient records.</p></div></div>
    <fieldset className="import-modes" disabled={busy}><legend>How should the file update your stock?</legend>
      {(['merge','replace'] as const).map(value=><label className={'mode-option'+(mode===value?' mode-selected':'')} key={value}><input type="radio" name="mode" checked={mode===value} onChange={()=>{changed();setMode(value)}}/><span><strong>{value==='merge'?'Add or update items':'Replace the full list'}</strong><small>{value==='merge'?'Keep items absent from this file.':'Remove items absent from this file.'}</small></span></label>)}
    </fieldset>
    <div className="file-picker"><div className="file-description"><span><strong>{file?.name || 'Choose your inventory CSV'}</strong><small>CSV UTF-8 · up to 2 MB · 2,000 items</small></span></div>
      <label className="button button-secondary file-button">{file?'Change file':'Choose CSV'}<input className="file-input" aria-label="Choose inventory CSV" type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>{
        const f=e.target.files?.[0];e.target.value='';if(!f)return;changed();setInspection(null);setError('');inspect.reset();
        if(!f.name.toLowerCase().endsWith('.csv')||f.size>2*1024*1024){setFile(null);setError('Choose a CSV UTF-8 file under 2 MB.');return}setFile(f);inspect.mutate(f)
      }}/></label>
      {workspace==='practice'&&<a href="/api/files/practice-stock-update" className="inline-link"><Download size={15}/>Sample update</a>}
    </div>
    {inspection&&<div className="mapping-panel">
      <div className="section-top compact"><div><h3>Match your columns</h3><p>{inspection.row_count} stock rows. Unmapped columns are ignored and never saved.</p></div>
        <label className="field"><span>Saved mapping</span><select aria-label="Saved mapping" defaultValue="" onChange={e=>{const p=profiles.data?.find(p=>String(p.id)===e.target.value);if(p){changed();setMapping(Object.fromEntries(inspection.headers.map(h=>[h,p.mapping[h]||''])))}}}><option value="">Choose a saved mapping</option>{profiles.data?.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label></div>
      <div className="mapping-grid">{inspection.headers.map(h=><label className="field" key={h}><span>{h}</span><select aria-label={'Map '+h} value={mapping[h]||''} disabled={busy} onChange={e=>{changed();setMapping({...mapping,[h]:e.target.value})}}><option value="">Ignore this column</option>{inspection.fields.map(f=><option value={f} key={f}>{fieldLabel(f)}{f==='item_code'||f==='medicine_name'?' (required)':''}</option>)}</select></label>)}</div>
      <p className="muted small">Use a stable item code for each product or bin. Missing columns keep existing details; blank cells in mapped columns clear them.</p>
      <div className="inline-form"><label className="field"><span>Mapping name</span><input maxLength={80} value={profileName} onChange={e=>{setProfileName(e.target.value);saveProfile.reset()}} placeholder="For example, Main pharmacy export"/></label><button type="button" className="button button-secondary" disabled={!profileName.trim()||saveProfile.isPending||busy} onClick={()=>saveProfile.mutate()}>Save mapping</button><button type="button" className="button button-primary" disabled={busy} onClick={()=>{setPreview(null);setConfirm(false);check.mutate()}}>{check.isPending?'Checking…':'Preview import'}<ArrowRight size={16}/></button></div>
      {saveProfile.isSuccess&&<Notice tone="success">Column mapping saved.</Notice>}
    </div>}
    {inspect.isPending&&<p className="muted">Reading column headings…</p>}
    {error&&<Notice tone="error">{error}</Notice>}
    {[inspect,check,apply,saveProfile,profiles].map((m,i)=>m.isError&&<Notice tone="error" key={i}>{m.error?.message}</Notice>)}
    {preview&&<div className="preview">
      <h3>Import preview</h3><p className="muted">{preview.filename} · {preview.summary.current_total} items after import</p>
      <div className="preview-counts">{(['added','updated','removed','unchanged'] as const).map(key=><div key={key}><strong>{preview.summary[key]}</strong><span>{key}</span></div>)}</div>
      {preview.summary.changes&&<ChangeList changes={preview.summary.changes}/>}
      <ul className="change-examples">{preview.summary.examples.map((item,i)=><li key={i}><span>{item.type}</span><strong>{item.medicine_name}</strong><small>{item.item_code}</small></li>)}</ul>
      {preview.rows&&<details className="sample-rows"><summary>Check mapped rows (first five)</summary><div className="scroll-table"><table><thead><tr><th>Code</th><th>Name</th><th>Ingredient</th><th>Strength</th><th>Manufacturer</th><th>Shelf</th></tr></thead><tbody>{preview.rows.map((m:Medicine)=><tr key={m.item_code}><td>{m.item_code}</td><td>{m.medicine_name}</td><td>{m.ingredient||'—'}</td><td>{m.strength||'—'}</td><td>{m.manufacturer||'—'}</td><td>{m.shelf||'—'}</td></tr>)}</tbody></table></div></details>}
      {!!preview.summary.incomplete&&<Notice tone="warning">{preview.summary.incomplete} items have missing ingredient, strength or dosage form. Check these details during review.</Notice>}
      {!!preview.summary.removed&&<label className="confirm-checkbox"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>I confirm that this is the full stock list and {preview.summary.removed} items can be removed. Review history will be retained.</label>}
      {!hasChanges&&<Notice>This file makes no changes to the current stock.</Notice>}
      {preview.revision!==summary.revision&&<Notice tone="warning">Stock changed since this preview. Preview the file again.</Notice>}
      <div className="preview-actions"><button className="button button-secondary" disabled={busy} onClick={()=>setPreview(null)}>Cancel preview</button><button className="button button-primary" disabled={busy||!hasChanges||preview.revision!==summary.revision||!!preview.summary.removed&&!confirm} onClick={()=>apply.mutate()}>{apply.isPending?'Screening…':'Apply import and screen stock'}</button></div>
    </div>}
    {completion&&<Notice tone="success"><strong>Stock import applied.</strong> {completion.summary.new_flags||0} new flags; {completion.summary.reopened_flags||0} returned for review. <Link className="inline-link" to={workspacePath(workspace,'review')}>Open review queue</Link></Notice>}
  </section>
}
