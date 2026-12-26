import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode, FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldPlus } from 'lucide-react'
import { post, request } from './api'
import { Loading, Notice } from './components'

export interface User { id: number; username: string; name: string; role: 'admin' | 'reviewer' | 'staff'; active: boolean }
const UserContext = createContext<User | null>(null)
export function useUser() { return useContext(UserContext)! }

export function AuthGate({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const status = useQuery({ queryKey: ['auth'], queryFn: () => request<{ setup_required: boolean; user: User | null }>('/api/auth/status'), staleTime: 0 })
  useEffect(() => {
    const expired = () => { client.setQueryData(['auth'], {setup_required:false,user:null}); client.removeQueries({predicate:q=>q.queryKey[0]!=='auth'}); void client.invalidateQueries({ queryKey: ['auth'] }) }
    window.addEventListener('dawa-session-expired', expired)
    return () => window.removeEventListener('dawa-session-expired', expired)
  }, [client])
  if (status.isPending) return <div className="auth-wrap"><Loading text="Opening your workspace…" /></div>
  if (status.isError) return <div className="auth-wrap"><Notice tone="error">{status.error.message} <button className="text-button" onClick={() => status.refetch()}>Retry</button></Notice></div>
  if (!status.data.user) return <SignIn setup={status.data.setup_required} done={(user) => { client.removeQueries({predicate:q=>q.queryKey[0]!=='auth'}); client.setQueryData(['auth'], {setup_required:false,user}) }} />
  return <UserContext.Provider value={status.data.user}>{children}</UserContext.Provider>
}

function SignIn({ setup, done }: { setup: boolean; done: (user:User) => void }) {
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const save = useMutation({ mutationFn: () => post<User>('/api/auth/' + (setup ? 'setup' : 'login'), { username, password, ...(setup ? { name, role: 'admin' } : {}) }), onSuccess: done })
  function submit(event: FormEvent) { event.preventDefault(); save.mutate() }
  return <main className="auth-wrap">
    <form className="paper auth-card" onSubmit={submit}>
      <div className="auth-brand"><ShieldPlus size={30} /><strong>DawaRakshak</strong></div>
      <p className="eyebrow">LOCAL PHARMACY WORKSPACE</p>
      <h1>{setup ? 'Set up your workspace' : 'Welcome back'}</h1>
      <p className="muted">{setup ? 'Create the administrator account for this computer. Your existing stock and reviews will be kept.' : 'Sign in to review stock, manage actions and maintain your LASA register.'}</p>
      {setup && <label className="field"><span>Your full name</span><input required minLength={2} maxLength={100} value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></label>}
      <label className="field"><span>Username</span><input required minLength={3} maxLength={64} value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,63}" /></label>
      <label className="field"><span>Password</span><input aria-label="Password" required type="password" minLength={setup ? 12 : 1} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} autoComplete={setup ? 'new-password' : 'current-password'} />{setup && <small>Use at least 12 characters. Keep this password somewhere you can recover it.</small>}</label>
      {save.isError && <Notice tone="error">{save.error.message}</Notice>}
      <button className="button button-primary" disabled={save.isPending}>{save.isPending ? 'Please wait…' : setup ? 'Create workspace' : 'Sign in'}</button>
      <p className="muted small">Stock screening supports pharmacist review. It does not authorise dispensing or establish that a medicine is safe.</p>
    </form>
  </main>
}

export function AccountMenu() {
  const user = useUser()
  const client = useQueryClient()
  const logout = useMutation({ mutationFn: () => post('/api/auth/logout', {}), onSuccess: () => {client.setQueryData(['auth'],{setup_required:false,user:null}); client.removeQueries({predicate:q=>q.queryKey[0]!=='auth'})} })
  return <div className="account-menu"><strong>{user.name}</strong><small>{user.role === 'reviewer' ? 'Pharmacist reviewer' : user.role === 'staff' ? 'Pharmacy staff' : 'Administrator'}</small><button className="text-button" disabled={logout.isPending} onClick={() => logout.mutate()}>Sign out</button>{logout.isError && <small role="alert">{logout.error.message}</small>}</div>
}
