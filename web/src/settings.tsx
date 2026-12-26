import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { User } from './auth'
import { useUser } from './auth'
import { dateLabel, post, request } from './api'
import { Heading, Loading, Notice } from './components'

interface Backup { name:string;bytes:number }
export function Settings() {
  const user=useUser()
  return <><Heading title="Workspace settings" description="Manage access, recovery copies and the record of changes."/>
    <PasswordForm/>
    {user.role==='admin'?<><Users/><Backups/><Audit/></>:<div className="paper padded"><h2>Account permissions</h2><p className="muted">Staff can import stock, add photos and complete their assigned actions. Reviewers also record pair decisions and verify actions. Administrators manage accounts and backups.</p></div>}
  </>
}
function PasswordForm(){
  const client=useQueryClient()
  const [current,setCurrent]=useState(''),[password,setPassword]=useState('')
  const save=useMutation({mutationFn:()=>post('/api/auth/password',{current_password:current,new_password:password}),onSuccess:()=>client.setQueryData(['auth'],{setup_required:false,user:null})})
  return <form className="paper padded settings-section" onSubmit={e=>{e.preventDefault();save.mutate()}}><h2>Change your password</h2><p className="muted">Changing a password signs out all sessions for this account.</p><div className="form-grid"><label className="field"><span>Current password</span><input required type="password" autoComplete="current-password" maxLength={128} value={current} onChange={e=>setCurrent(e.target.value)}/></label><label className="field"><span>New password</span><input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label></div>{save.isError&&<Notice tone="error">{save.error.message}</Notice>}<button className="button button-secondary" disabled={save.isPending}>{save.isPending?'Updating…':'Change password and sign out'}</button></form>
}
function Users(){
  const client=useQueryClient()
  const users=useQuery({queryKey:['users'],queryFn:()=>request<User[]>('/api/users')})
  const [name,setName]=useState(''),[username,setUsername]=useState(''),[password,setPassword]=useState(''),[role,setRole]=useState('staff')
  const add=useMutation({mutationFn:()=>post('/api/admin/users',{name,username,password,role}),onSuccess:()=>{setName('');setUsername('');setPassword('');void client.invalidateQueries({queryKey:['users']});void client.invalidateQueries({queryKey:['audit']})}})
  return <section className="paper padded settings-section"><h2>Staff accounts</h2><p className="muted">Use a separate account for each person. Approve new account requests below and assign the appropriate role. A second reviewer is needed to verify someone else’s completed action.</p>
    <form onSubmit={e=>{e.preventDefault();add.mutate()}}><div className="form-grid"><label className="field"><span>Full name</span><input required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><label className="field"><span>Username</span><input required minLength={3} maxLength={64} value={username} onChange={e=>setUsername(e.target.value)} autoComplete="off"/></label><label className="field"><span>Initial password</span><input required type="password" minLength={12} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password"/></label><label className="field"><span>Account role</span><select aria-label="Account role" value={role} onChange={e=>setRole(e.target.value)}><option value="staff">Pharmacy staff</option><option value="reviewer">Pharmacist reviewer</option><option value="admin">Administrator</option></select></label></div>
      {add.isError&&<Notice tone="error">{add.error.message}</Notice>}{add.isSuccess&&<Notice tone="success">Account created.</Notice>}<button className="button button-primary" disabled={add.isPending}>{add.isPending?'Creating…':'Create account'}</button>
    </form>
    {users.isPending&&<Loading/>}{users.isError&&<Notice tone="error">{users.error.message}</Notice>}
    <div className="users-list">{users.data?.map(u=><UserRow key={JSON.stringify(u)} user={u}/>)}</div>
  </section>
}
function UserRow({user}:{user:User}){
  const client=useQueryClient(),self=useUser()
  const pending=user.role==='pending'
  const [role,setRole]=useState<Exclude<User['role'],'pending'>>(pending?'staff':user.role as Exclude<User['role'],'pending'>),[active,setActive]=useState(pending?true:user.active),[password,setPassword]=useState('')
  const save=useMutation({mutationFn:()=>post('/api/admin/users/'+user.id,{role,active,password}),onSuccess:()=>{setPassword('');void client.invalidateQueries({queryKey:['users']});void client.invalidateQueries({queryKey:['audit']});if(self.id===user.id)client.setQueryData(['auth'],{setup_required:false,user:null})}})
  return <form className="user-row" onSubmit={e=>{e.preventDefault();save.mutate()}}><div><strong>{user.name}</strong><small>{user.username}{pending?' · Awaiting approval':''}{user.id===self.id?' · Your account':''}</small></div><label className="field"><span className="sr-only">Role for {user.username}</span><select aria-label={'Role for '+user.username} value={role} onChange={e=>setRole(e.target.value as Exclude<User['role'],'pending'>)}><option value="staff">Staff</option><option value="reviewer">Reviewer</option><option value="admin">Administrator</option></select></label><label className="check-label"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/>Active</label><label className="field"><span className="sr-only">Reset password for {user.username}</span><input aria-label={'Reset password for '+user.username} type="password" minLength={12} maxLength={128} placeholder="New password (optional)" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="button button-secondary" disabled={save.isPending}>{pending?'Approve account':'Save access'}</button>{save.isError&&<Notice tone="error">{save.error.message}</Notice>}{save.isSuccess&&<Notice tone="success">{pending?'Account approved.':'Account updated.'}</Notice>}</form>
}
function Backups(){
  const client=useQueryClient()
  const backups=useQuery({queryKey:['backups'],queryFn:()=>request<Backup[]>('/api/admin/backups')})
  const create=useMutation({mutationFn:()=>post('/api/admin/backups',{}),onSuccess:()=>{void client.invalidateQueries({queryKey:['backups']});void client.invalidateQueries({queryKey:['audit']})}})
  const [file,setFile]=useState<File|null>(null),[confirm,setConfirm]=useState(''),[password,setPassword]=useState('')
  const restore=useMutation({mutationFn:()=>{const form=new FormData();form.set('file',file!);form.set('confirm',confirm);form.set('password',password);return request('/api/admin/restore',{method:'POST',body:form})},onSuccess:()=>{client.clear();window.location.assign('/practice/review')}})
  return <section className="paper padded settings-section"><div className="section-top compact"><div><h2>Backups & recovery</h2><p>Stock, reviews, actions, account data and photos are kept together.</p></div><button className="button button-primary" disabled={create.isPending} onClick={()=>create.mutate()}>{create.isPending?'Creating…':'Create backup'}</button></div>
    <p className="muted small">One automatic backup is taken at startup and on the first change each UTC day; the latest seven automatic days are kept. Manual and pre-restore copies are retained. Download a copy to another secure location. Backups include account password hashes and are not encrypted.</p>
    {create.isError&&<Notice tone="error">{create.error.message}</Notice>}{create.isSuccess&&<Notice tone="success">Backup created. Download it below.</Notice>}{backups.isError&&<Notice tone="error">{backups.error.message}</Notice>}
    <div className="backup-list">{backups.data?.map(b=><div key={b.name}><span><strong>{b.name}</strong><small>{(b.bytes/1024/1024).toFixed(2)} MB</small></span><a className="inline-link" href={'/api/admin/backups/'+encodeURIComponent(b.name)}>Download</a></div>)}</div>
    <details className="restore-panel"><summary>Restore a downloaded backup</summary><Notice tone="warning">Restoring replaces both workspaces, accounts, photos and history with the backup. A recovery copy of the current workspace is saved first. Everyone is signed out; sign in with an account from the restored backup.</Notice>
      <form onSubmit={e=>{e.preventDefault();restore.mutate()}}><label className="field"><span>DawaRakshak backup</span><input required type="file" accept=".sqlite3" onChange={e=>setFile(e.target.files?.[0]||null)}/><small>Compatible .sqlite3 backup · up to 128 MB</small></label><div className="form-grid"><label className="field"><span>Type RESTORE to confirm</span><input required value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="off"/></label><label className="field"><span>Your administrator password</span><input required type="password" maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password"/></label></div>{restore.isError&&<Notice tone="error">{restore.error.message}</Notice>}<button className="button button-danger" disabled={!file||confirm!=='RESTORE'||!password||restore.isPending}>{restore.isPending?'Restoring…':'Restore backup and sign out'}</button></form>
    </details>
  </section>
}
function Audit(){
  const rows=useQuery({queryKey:['audit'],queryFn:()=>request<{id:number;workspace:string;kind:string;actor:string;at:string;details:unknown}[]>('/api/admin/audit')})
  return <section className="paper padded settings-section"><h2>Activity history</h2><p className="muted">Latest 300 recorded events. Existing reviews from before accounts were introduced retain their original reviewer names.</p>{rows.isError&&<Notice tone="error">{rows.error.message}</Notice>}<div className="audit-list">{rows.data?.map(r=><details key={r.id}><summary><strong>{r.kind.replaceAll('_',' ')}</strong><span>{r.actor} · {r.workspace} · {dateLabel(r.at)}</span></summary><pre>{JSON.stringify(r.details,null,2)}</pre></details>)}</div></section>
}
