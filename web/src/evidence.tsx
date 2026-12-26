import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { request } from './api'
import type { Workspace } from './api'
import { Heading, Loading, Notice } from './components'
interface Evidence { version:string;references:{a:string;b:string;label:string;url:string}[];metrics:Record<string,number>;validation:string }
interface Benchmark {total:number;true_positive:number;false_positive:number;true_negative:number;false_negative:number;precision:number|null;recall:number|null;rows:{name_a:string;name_b:string;expected:boolean;flagged:boolean}[]}
export function EvidencePage({workspace}:{workspace:Workspace}){
  const data=useQuery({queryKey:[workspace,'evidence'],queryFn:()=>request<Evidence>('/api/'+workspace+'/evidence')})
  const [file,setFile]=useState<File|null>(null)
  const run=useMutation({mutationFn:()=>{const body=new FormData();body.set('file',file!);return request<Benchmark>('/api/'+workspace+'/benchmark',{method:'POST',body})}})
  return <><Heading title="Evidence & screening" description="See the reference coverage, local review outcomes and measured screening results."/>
    {data.isPending&&<Loading/>}{data.isError&&<Notice tone="error">{data.error.message}</Notice>}
    {data.data&&<>
      <div className="paper padded"><h2>Local outcomes</h2><div className="outcomes-grid">{Object.entries(data.data.metrics).map(([k,v])=><div key={k}><strong>{v}</strong><span>{k.replaceAll('_',' ')}</span></div>)}</div><Notice>{data.data.validation}</Notice><p className="muted">Name screening combines sourced pairs, spelling similarity and Latin-name phonetics, then surfaces strength, ingredient, dosage form and shelf context. Queue order is a review aid, not a clinical probability. A reference pair absent from this library can still be flagged by name similarity.</p></div>
      <section className="paper padded settings-section"><h2>Starter reference library</h2><p className="muted">{data.data.references.length} documented pairs · {data.data.version}. This is a limited starting library, including one published Indian brand example. It is not a complete Indian medicine dictionary.</p><div className="scroll-table"><table><thead><tr><th>Name A</th><th>Name B</th><th>Source</th></tr></thead><tbody>{data.data.references.map((r,i)=><tr key={i}><td>{r.a}</td><td>{r.b}</td><td><a href={r.url} target="_blank" rel="noreferrer" className="inline-link">{r.label}</a></td></tr>)}</tbody></table></div></section>
    </>}
    <section className="paper padded settings-section"><h2>Test against a labelled pair set</h2><p className="muted">Upload a CSV labelled by a pharmacist. Required columns: <code>name_a,name_b,expected</code>. Use 1 for a pair that should be flagged and 0 otherwise. Optional stock fields can be supplied as <code>ingredient_a,strength_a,dosage_form_a,shelf_a</code> and the corresponding <code>_b</code> fields. This test does not alter inventory.</p>
      <form className="inline-form" onSubmit={e=>{e.preventDefault();run.mutate()}}><label className="field"><span>Labelled pair CSV</span><input required type="file" accept=".csv" onChange={e=>{setFile(e.target.files?.[0]||null);run.reset()}}/></label><button className="button button-primary" disabled={!file||run.isPending}>{run.isPending?'Testing…':'Run screening test'}</button></form>
      {run.isError&&<Notice tone="error">{run.error.message}</Notice>}
      {run.data&&<><div className="outcomes-grid">{[['Pairs',run.data.total],['True positives',run.data.true_positive],['False positives',run.data.false_positive],['False negatives',run.data.false_negative],['Precision',run.data.precision===null?'N/A':(run.data.precision*100).toFixed(1)+'%'],['Recall',run.data.recall===null?'N/A':(run.data.recall*100).toFixed(1)+'%']].map(([k,v])=><div key={k}><strong>{v}</strong><span>{k}</span></div>)}</div><Notice>These results apply only to the uploaded labels. No clinical performance claim follows from a small or synthetic test set.</Notice><div className="scroll-table"><table><thead><tr><th>Pair</th><th>Expected</th><th>Screened</th></tr></thead><tbody>{run.data.rows.map((r,i)=><tr key={i}><td>{r.name_a} / {r.name_b}</td><td>{r.expected?'Flag':'No flag'}</td><td>{r.flagged?'Flagged':'Not flagged'}</td></tr>)}</tbody></table></div></>}
    </section>
  </>
}
