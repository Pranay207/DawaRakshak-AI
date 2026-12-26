import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, CheckCircle2, Clock3, ClipboardCheck } from 'lucide-react'
import type { Medicine, Page, Pair, Workspace } from './api'
import type { User } from './auth'
import { dateLabel, post, request, workspacePath } from './api'
import { useUser } from './auth'
import { EmptyState, Heading, Loading, Notice } from './components'

interface Task { id:number;pair_id:number;pair_active:boolean;pair_status:string;medicines:Medicine[];title:string;owner_id:number;owner:string;due_date:string;status:'open'|'completed'|'verified';version:number;evidence:string;completed_by:number|null;history:{at:string;actor:string;event:string;note:string}[] }
function today() { const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0') }
export function Actions({workspace}:{workspace:Workspace}) {
  const user=useUser()
  const [filter,setFilter]=useState('all')
  const tasks=useQuery({queryKey:[workspace,'tasks',filter],queryFn:()=>request<Task[]>('/api/'+workspace+'/tasks?status='+filter)})
  return <>
    <Heading title="Follow-up actions" description="Assign the work, record what was done, and ask a second reviewer to verify it." action={<a className="button button-secondary" href={'/api/'+workspace+'/tasks.csv'}><Download size={17}/>Download actions</a>}/>
    {user.role!=='staff'&&<AssignAction workspace={workspace}/>}
    <section className="paper task-list"><div className="section-top"><div><h2>Action register</h2><p>Stock or package changes reopen related actions for checking.</p></div><label className="field"><span className="sr-only">Filter actions</span><select aria-label="Filter actions" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All actions</option><option value="open">Open</option><option value="completed">Awaiting verification</option><option value="verified">Verified</option></select></label></div>
      {tasks.isPending&&<Loading/>}{tasks.isError&&<Notice tone="error">{tasks.error.message}</Notice>}
      {tasks.data?.length===0&&<EmptyState title="No actions in this view" description="Confirm a medicine pair, then assign a follow-up action above."/>}
      {tasks.data?.map(t=><TaskCard key={t.id+':'+t.version} workspace={workspace} task={t}/>)}
    </section>
  </>
}

function AssignAction({workspace}:{workspace:Workspace}) {
  const client=useQueryClient()
  const [params]=useSearchParams()
  const initial=Number(params.get('pair'))||0
  const [pairId,setPairId]=useState(initial)
  const [search,setSearch]=useState('')
  const [title,setTitle]=useState('')
  const [owner,setOwner]=useState('')
  const [due,setDue]=useState(today())
  const users=useQuery({queryKey:['users'],queryFn:()=>request<User[]>('/api/users')})
  const pairs=useQuery({queryKey:[workspace,'pairs','assign',search],queryFn:()=>request<Page<Pair>>('/api/'+workspace+'/pairs?status=confirmed&limit=100&q='+encodeURIComponent(search))})
  const selected=useQuery({queryKey:[workspace,'pair',pairId],queryFn:()=>request<Pair>('/api/'+workspace+'/pairs/'+pairId),enabled:pairId>0})
  const save=useMutation({
    mutationFn:()=>post('/api/'+workspace+'/tasks',{pair_id:pairId,pair_version:selected.data!.version,title,owner_id:Number(owner),due_date:due}),
    onSuccess:()=>{setTitle('');void client.invalidateQueries({queryKey:[workspace,'tasks']});void client.invalidateQueries({queryKey:[workspace,'evidence']})},
  })
  function submit(e:FormEvent){e.preventDefault();save.mutate()}
  const options=pairs.data?.items||[]
  return <form className="paper padded assign-form" onSubmit={submit}><h2>Assign an action</h2><p className="muted">Start with a confirmed pair. The assignee records completion; a different reviewer verifies it.</p>
    <div className="form-grid">
      <label className="field"><span>Find a confirmed pair</span><input type="search" maxLength={160} placeholder="Search by medicine name" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label className="field"><span>Medicine pair</span><select required aria-label="Action medicine pair" value={pairId||''} onChange={e=>{setPairId(Number(e.target.value));save.reset()}}><option value="">Choose a confirmed pair</option>{initial>0&&!options.some(p=>p.id===initial)&&<option value={initial}>Pair {initial}</option>}{options.map(p=><option key={p.id} value={p.id}>{p.medicines.map(m=>m.medicine_name).join(' / ')}</option>)}</select></label>
      <label className="field"><span>Assigned to</span><select aria-label="Assigned to" required value={owner} onChange={e=>setOwner(e.target.value)}><option value="">Choose an owner</option>{users.data?.filter(u=>u.active).map(u=><option value={u.id} key={u.id}>{u.name} · {u.role}</option>)}</select></label>
      <label className="field"><span>Due date</span><input required type="date" min={today()} value={due} onChange={e=>setDue(e.target.value)}/></label>
    </div>
    <label className="field"><span>Action to carry out</span><textarea required minLength={5} maxLength={500} rows={2} value={title} onChange={e=>{setTitle(e.target.value);save.reset()}} placeholder="Describe the specific shelf, label or package check required."/></label>
    {[users,pairs,selected,save].map((r,i)=>r.isError&&<Notice key={i} tone="error">{r.error?.message}</Notice>)}
    {save.isSuccess&&<Notice tone="success">Action assigned. It is listed in the register below.</Notice>}
    <button className="button button-primary" disabled={save.isPending||!selected.data||selected.data.status!=='confirmed'||!selected.data.active}>{save.isPending?'Assigning…':'Assign action'}</button>
  </form>
}

function TaskCard({workspace,task}:{workspace:Workspace;task:Task}) {
  const user=useUser(),client=useQueryClient()
  const [event,setEvent]=useState<'complete'|'verify'|'reopen'|''>('')
  const [note,setNote]=useState('')
  const save=useMutation({mutationFn:()=>post('/api/'+workspace+'/tasks/'+task.id,{version:task.version,event,note}),
    onSuccess:()=>{void client.invalidateQueries({queryKey:[workspace,'tasks']});void client.invalidateQueries({queryKey:[workspace,'evidence']})},
    onError:()=>{void client.invalidateQueries({queryKey:[workspace,'tasks']})}})
  const available=task.pair_active&&task.pair_status==='confirmed'
  const overdue=task.status==='open'&&task.due_date<today()
  const canComplete=task.status==='open'&&available&&(task.owner_id===user.id||user.role==='admin')
  const canVerify=task.status==='completed'&&available&&user.role!=='staff'&&task.completed_by!==user.id
  const Icon=task.status==='verified'?CheckCircle2:task.status==='completed'?ClipboardCheck:Clock3
  return <article className="task-card">
    <div className="task-top"><span className={'status-pill '+task.status}><Icon size={15}/>{task.status==='completed'?'Awaiting verification':task.status==='verified'?'Verified':'Open'}</span><span className={overdue?'overdue':'muted'}>{overdue?'Overdue · ':''}Due {task.due_date}</span></div>
    <h3>{task.title}</h3><p className="muted">{task.medicines.map(m=>m.medicine_name).join(' / ')} · Action {task.id}</p>
    <p><strong>Owner:</strong> {task.owner}</p>
    {!available&&<Notice tone="warning">The pair needs a current confirmed review before this action can be completed or verified.</Notice>}
    {task.evidence&&<p className="evidence-note"><strong>Completion evidence</strong><br/>{task.evidence}</p>}
    <div className="task-buttons"><Link className="inline-link" to={workspacePath(workspace,'review')+'?pair='+task.pair_id}>Review medicine pair</Link>
      {canComplete&&<button className="button button-secondary" onClick={()=>{setEvent('complete');setNote('')}}>Record completion</button>}
      {canVerify&&<button className="button button-primary" onClick={()=>{setEvent('verify');setNote('')}}>Verify action</button>}
      {user.role!=='staff'&&task.status!=='open'&&<button className="text-button" onClick={()=>{setEvent('reopen');setNote('')}}>Reopen</button>}
    </div>
    {task.status==='completed'&&task.completed_by===user.id&&<p className="muted small">Another reviewer must verify this action.</p>}
    {event&&<form className="action-note" onSubmit={e=>{e.preventDefault();save.mutate()}}><label className="field"><span>{event==='complete'?'What was done? Include the location and evidence.':event==='verify'?'What did you check independently?':'Why should this action reopen?'}</span><textarea required minLength={5} maxLength={1000} rows={2} value={note} onChange={e=>setNote(e.target.value)}/></label>
      {save.isError&&<Notice tone="error">{save.error.message}</Notice>}
      <div className="task-buttons"><button className="button button-primary" disabled={save.isPending}>{save.isPending?'Saving…':event==='complete'?'Save completion':event==='verify'?'Confirm verification':'Reopen action'}</button><button type="button" className="button button-secondary" onClick={()=>setEvent('')}>Cancel</button></div>
    </form>}
    <details className="event-history"><summary>Action history ({task.history.length})</summary>{task.history.map((h,i)=><div key={i}><strong>{h.actor}</strong> · {h.event} · {dateLabel(h.at)}<p>{h.note}</p></div>)}</details>
  </article>
}
