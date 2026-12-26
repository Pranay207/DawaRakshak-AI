import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import type { Medicine, Page, Summary, Workspace } from './api'
import { dateLabel, request } from './api'
import { EmptyState, Heading, Loading, Notice } from './components'

interface Photo {id:number;item_code:string;manufacturer:string;package_version:string;captured_on:string;note:string;uploaded_by:string;uploaded_at:string}
export function PackageViewer({workspace,code}:{workspace:Workspace;code:string}) {
  const photos=useQuery({queryKey:[workspace,'photos',code],queryFn:()=>request<Photo[]>('/api/'+workspace+'/photos?item_code='+encodeURIComponent(code))})
  const [choice,setChoice]=useState('')
  if(photos.isPending)return <Loading text="Loading package photos…"/>
  if(photos.isError)return <Notice tone="error">{photos.error.message}</Notice>
  if(!photos.data.length)return <p className="photo-empty"><Camera size={17}/>No package photo for {code}.</p>
  const photo=photos.data.find(p=>String(p.id)===choice)||photos.data[0]
  return <figure className="package-viewer">
    <label className="field"><span>Package version · {code}</span><select aria-label={'Package photo '+code} value={photo.id} onChange={e=>setChoice(e.target.value)}>{photos.data.map((p,i)=><option key={p.id} value={p.id}>{p.package_version} · {p.captured_on}{i===0?' (latest)':''}</option>)}</select></label>
    <a href={'/api/'+workspace+'/photos/'+photo.id+'/image'} target="_blank" rel="noreferrer"><img src={'/api/'+workspace+'/photos/'+photo.id+'/image'} alt={'Package photo for '+code+', '+photo.package_version}/></a>
    <figcaption><strong>{photo.manufacturer}</strong> · {photo.package_version}<br/>Captured {photo.captured_on} · Added by {photo.uploaded_by}<p>{photo.note}</p><small>{dateLabel(photo.uploaded_at)}</small></figcaption>
  </figure>
}
export function Photos({workspace,summary}:{workspace:Workspace;summary:Summary}) {
  const client=useQueryClient()
  const [search,setSearch]=useState('')
  const [code,setCode]=useState('')
  const [manufacturer,setManufacturer]=useState('')
  const [version,setVersion]=useState('')
  const [captured,setCaptured]=useState(()=>new Date().toLocaleDateString('en-CA'))
  const [note,setNote]=useState('')
  const [file,setFile]=useState<File|null>(null)
  const items=useQuery({queryKey:[workspace,'inventory','photos',search],queryFn:()=>request<Page<Medicine>>('/api/'+workspace+'/inventory?limit=100&q='+encodeURIComponent(search))})
  const photos=useQuery({queryKey:[workspace,'photos',code],queryFn:()=>request<Photo[]>('/api/'+workspace+'/photos?item_code='+encodeURIComponent(code)),enabled:!!code})
  const save=useMutation({mutationFn:()=>{
    const f=new FormData();f.set('file',file!);f.set('item_code',code);f.set('revision',String(summary.revision));f.set('manufacturer',manufacturer);f.set('package_version',version);f.set('captured_on',captured);f.set('note',note);
    return request<Photo>('/api/'+workspace+'/photos',{method:'POST',body:f})
  },onSuccess:async()=>{setFile(null);setNote('');await client.invalidateQueries({queryKey:[workspace]})}})
  const choose=(value:string)=>{setCode(value);const m=items.data?.items.find(m=>m.item_code===value);setManufacturer(m?.manufacturer||'');setVersion(m?.package_version||'');save.reset()}
  const current=photos.data?.[0],previous=photos.data?.[1]
  return <>
    <Heading title="Package photos" description="Keep dated package versions and compare the actual stock by eye."/>
    <div className="paper padded">
      <p className="muted">Use clear photos of the medicine package. The app stores the images and their history; a pharmacist makes the comparison.</p>
      <div className="form-grid"><label className="field"><span>Find a stock item</span><input type="search" maxLength={160} value={search} placeholder="Medicine name or item code" onChange={e=>setSearch(e.target.value)}/></label><label className="field"><span>Stock item</span><select aria-label="Photo stock item" value={code} onChange={e=>choose(e.target.value)}><option value="">Choose an item</option>{code&&!items.data?.items.some(m=>m.item_code===code)&&<option value={code}>{code}</option>}{items.data?.items.map(m=><option key={m.item_code} value={m.item_code}>{m.medicine_name} · {m.item_code}</option>)}</select></label></div>
      {items.isError&&<Notice tone="error">{items.error.message}</Notice>}
      {code&&<form className="photo-form" onSubmit={e=>{e.preventDefault();save.mutate()}}>
        <h2>Add a package version</h2><p className="muted small">Adding a new photo returns affected pairs and actions for review.</p>
        <div className="form-grid"><label className="field"><span>Manufacturer</span><input required maxLength={160} value={manufacturer} onChange={e=>setManufacturer(e.target.value)}/></label><label className="field"><span>Package version / identifier</span><input required maxLength={80} value={version} onChange={e=>setVersion(e.target.value)} placeholder="For example, carton received 12 Nov"/></label><label className="field"><span>Date photographed</span><input required type="date" value={captured} onChange={e=>setCaptured(e.target.value)}/></label><label className="field"><span>Package image</span><input aria-label="Upload package photo" type="file" accept="image/jpeg,image/png" required={!file} onChange={e=>setFile(e.target.files?.[0]||null)}/><small>JPEG or PNG · up to 5 MB · up to 20 megapixels</small></label></div>
        <label className="field"><span>Package notes <small>Optional</small></span><textarea maxLength={1000} rows={2} value={note} onChange={e=>setNote(e.target.value)} placeholder="Describe a changed label, carton colour, manufacturer or presentation."/></label>
        {save.isError&&<Notice tone="error">{save.error.message}</Notice>}{save.isSuccess&&<Notice tone="success">Package photo saved. Affected pairs and actions have returned for review.</Notice>}
        <button className="button button-primary" disabled={!file||save.isPending}>{save.isPending?'Saving photo…':'Save package photo'}</button>
      </form>}
    </div>
    {code&&<section className="paper padded photo-comparison"><h2>Compare package versions</h2><p className="muted">Click an image to open it at full size.</p>{photos.isPending&&<Loading/>}{photos.isError&&<Notice tone="error">{photos.error.message}</Notice>}
      {current?<div className="photo-grid">{[current,previous].map((p,i)=>p?<figure className="package-viewer" key={p.id}><h3>{i===0?'Latest version':'Previous version'}</h3><a href={'/api/'+workspace+'/photos/'+p.id+'/image'} target="_blank" rel="noreferrer"><img src={'/api/'+workspace+'/photos/'+p.id+'/image'} alt={p.package_version}/></a><figcaption><strong>{p.package_version}</strong> · {p.manufacturer}<br/>{p.captured_on} · {p.uploaded_by}<p>{p.note}</p></figcaption></figure>:<div className="photo-empty" key={i}>No previous version recorded.</div>)}</div>:<EmptyState title="No package photos yet" description="Add the first dated package image using the form above."/>}
      {!!photos.data?.length&&<details className="event-history"><summary>All recorded versions ({photos.data.length})</summary>{photos.data.map(p=><div key={p.id}><a className="inline-link" target="_blank" rel="noreferrer" href={'/api/'+workspace+'/photos/'+p.id+'/image'}>{p.package_version}</a> · {p.manufacturer} · {p.captured_on} · {p.uploaded_by}<p>{p.note}</p></div>)}</details>}
    </section>}
  </>
}
