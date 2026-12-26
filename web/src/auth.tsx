import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode, FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, ShieldPlus } from 'lucide-react'
import { post, request } from './api'
import { Loading, Notice } from './components'

export interface User { id: number; username: string; name: string; role: 'admin' | 'reviewer' | 'staff' | 'pending'; active: boolean }
interface AuthStatus { setup_required: boolean; user: User | null }
interface RegistrationResult { created: boolean; requires_approval: boolean; username: string; name: string }
type AccessMode = 'login' | 'setup' | 'register'
type SignInPortal = 'admin' | 'team'
const UserContext = createContext<User | null>(null)
export function useUser() { return useContext(UserContext)! }

function returnPath(value: string | null): string {
  // Only recognised, local workspace routes can be a post-login destination.
  if (value && !/[\r\n\\]/.test(value) &&
    /^\/(practice|pharmacy)\/(inventory|review|register|actions|photos|evidence|settings)(\?[^#]*)?$/.test(value)) return value
  return '/practice/review'
}

function authPath(page: AccessMode, destination: string | null): string {
  return '/' + page + (destination ? '?next=' + encodeURIComponent(returnPath(destination)) : '')
}

export function AuthGate({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const location = useLocation()
  const status = useQuery({
    queryKey: ['auth'],
    queryFn: () => request<AuthStatus>('/api/auth/status'),
    staleTime: 0,
  })
  const isLogin = location.pathname === '/login'
  const isSetup = location.pathname === '/setup'
  const isRegister = location.pathname === '/register'
  const destination = new URLSearchParams(location.search).get('next')

  useEffect(() => {
    const expired = () => {
      client.setQueryData(['auth'], { setup_required: false, user: null })
      client.removeQueries({ predicate: query => query.queryKey[0] !== 'auth' })
      void client.invalidateQueries({ queryKey: ['auth'] })
    }
    window.addEventListener('dawa-session-expired', expired)
    return () => window.removeEventListener('dawa-session-expired', expired)
  }, [client])

  useEffect(() => {
    if (isLogin || isSetup || isRegister) document.title = (isSetup ? 'Set up workspace' : isRegister ? 'Create account' : 'Sign in') + ' | DawaRakshak'
  }, [isLogin, isSetup, isRegister])

  if (status.isPending) return <div className="auth-wrap"><Loading text="Opening your workspace…" /></div>
  if (status.isError) return <div className="auth-wrap"><Notice tone="error">{status.error.message} <button className="text-button" onClick={() => status.refetch()}>Retry</button></Notice></div>

  if (!status.data.user) {
    if (!isLogin && !isSetup && !isRegister) {
      const requested = location.pathname === '/' ? null : location.pathname + location.search
      return <Navigate replace to={authPath('login', requested)} />
    }
    if (isRegister && status.data.setup_required) return <Navigate replace to={authPath('setup', destination)} />
    if (isSetup && !status.data.setup_required) return <Navigate replace to={authPath('login', destination)} />
    return <AccessForm
      key={isSetup ? 'setup' : isRegister ? 'register' : 'login'}
      mode={isSetup ? 'setup' : isRegister ? 'register' : 'login'}
      setupAvailable={status.data.setup_required}
      destination={destination}
      done={user => {
        client.removeQueries({ predicate: query => query.queryKey[0] !== 'auth' })
        client.setQueryData(['auth'], { setup_required: false, user })
      }}
    />
  }

  if (isLogin || isSetup || isRegister) return <Navigate replace to={returnPath(destination)} />
  return <UserContext.Provider value={status.data.user}>{children}</UserContext.Provider>
}

function AccessForm({ mode, setupAvailable, destination, done }: {
  mode: AccessMode; setupAvailable: boolean; destination: string | null; done: (user: User) => void;
}) {
  const setup = mode === 'setup'
  const registering = mode === 'register'
  const creating = setup || registering
  const previous = useLocation().state as { registeredUsername?: string } | null
  const [username, setUsername] = useState(!creating && typeof previous?.registeredUsername === 'string' ? previous.registeredUsername : '')
  const [portal, setPortal] = useState<SignInPortal>('team')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [visible, setVisible] = useState(false)
  const [help, setHelp] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<RegistrationResult | null>(null)
  const save = useMutation({
    mutationFn: () => post<User>('/api/auth/' + (setup ? 'setup' : 'login'), {
      username, password, ...(setup ? { name, role: 'admin' } : { portal }),
    }),
    onSuccess: done,
  })

  const registration = useMutation({
    mutationFn: () => post<RegistrationResult>('/api/auth/register', { name, username, password, confirm_password: confirmation }),
    onSuccess: setCreated,
  })
  const busy = save.isPending || registration.isPending

  function choosePortal(value: SignInPortal) {
    setPortal(value)
    setPassword('')
    setVisible(false)
    setError('')
    save.reset()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (creating && password !== confirmation) {
      setError('The passwords do not match. Please enter them again.')
      return
    }
    setError('')
    if (registering) registration.mutate()
    else save.mutate()
  }

  return <main className="auth-wrap">
    <section className="paper auth-card" aria-labelledby="access-heading">
      <div className="auth-brand"><ShieldPlus size={30} aria-hidden="true" /><strong>DawaRakshak</strong></div>
      <p className="eyebrow">LOCAL PHARMACY WORKSPACE</p>
      <h1 id="access-heading">{created ? 'Account created' : setup ? 'Set up your workspace' : registering ? 'Create your account' : 'Sign in to DawaRakshak'}</h1>
      <p className="muted">{created
        ? 'Your personal account has been registered. An administrator needs to approve your access before you can sign in.'
        : setup ? 'Create the first administrator account for this computer. Your existing stock and reviews will be kept.'
        : registering ? 'Register with your own details. Your workspace administrator will review your request and assign the appropriate access.'
        : portal === 'admin' ? 'Sign in as an administrator to approve users, manage accounts and oversee your workspace.'
        : 'Sign in as pharmacy staff or a pharmacist reviewer to work with inventory, medicine pairs and follow-up actions.'}</p>

      {created
        ? <div className="registration-success">
          <Notice tone="success"><strong>{created.name}</strong>, your account <strong>{created.username}</strong> has been created.</Notice>
          <p className="muted small">Ask your workspace administrator to approve your account in Settings. You will then use your own username and password.</p>
          <Link className="button button-primary access-submit" to={authPath('login', destination)}
            state={{ registeredUsername: created.username }}>Go to sign in<ArrowRight size={17} aria-hidden="true" /></Link>
        </div>
        : <form onSubmit={submit} aria-label={setup ? 'Create administrator account' : registering ? 'Create account' : 'Sign in'}>
        <fieldset className="access-fields" disabled={busy}>
          <legend className="sr-only">{creating ? 'Account details' : 'Sign-in details'}</legend>
          {!creating && <fieldset className="login-role-choice" aria-describedby="login-role-hint">
            <legend>Sign in as</legend>
            <label className={'login-role-option' + (portal === 'admin' ? ' selected' : '')}>
              <input type="radio" name="sign-in-portal" value="admin" aria-label="Administrator" checked={portal === 'admin'}
                onChange={() => choosePortal('admin')} />
              <span><strong>Administrator</strong><small>User approvals &amp; access</small></span>
            </label>
            <label className={'login-role-option' + (portal === 'team' ? ' selected' : '')}>
              <input type="radio" name="sign-in-portal" value="team" aria-label="Pharmacy team" checked={portal === 'team'}
                onChange={() => choosePortal('team')} />
              <span><strong>Pharmacy team</strong><small>Staff &amp; reviewers</small></span>
            </label>
          </fieldset>}
          {!creating && <p id="login-role-hint" className="login-role-hint">Use the access assigned to your account by your workspace administrator.</p>}
          {creating && <label className="field">
            <span>Your full name</span>
            <input required minLength={2} maxLength={100} value={name} onChange={e => setName(e.target.value)} autoComplete="name" />
          </label>}
          <label className="field">
            <span>Username</span>
            <input required minLength={3} maxLength={64} value={username} onChange={e => setUsername(e.target.value)}
              autoComplete="username" autoCapitalize="none" spellCheck={false}
              pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,63}" placeholder="Your username" />
          </label>
          <div className="field">
            <label htmlFor="access-password" className="access-label">Password</label>
            <div className="password-control">
              <input id="access-password" required type={visible ? 'text' : 'password'} minLength={creating ? 12 : 1}
                maxLength={128} value={password} onChange={e => { setPassword(e.target.value); setError('') }}
                autoComplete={creating ? 'new-password' : 'current-password'} placeholder={creating ? 'At least 12 characters' : 'Enter your password'}
                aria-describedby={creating ? 'password-hint' : undefined} />
              <button type="button" className="password-toggle" aria-label={visible ? 'Hide password' : 'Show password'}
                aria-pressed={visible} onClick={() => setVisible(!visible)}>
                {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </div>
            {creating && <small id="password-hint">Use at least 12 characters and keep the password somewhere you can recover it.</small>}
          </div>
          {creating && <label className="field">
            <span>Confirm password</span>
            <input required type={visible ? 'text' : 'password'} minLength={12} maxLength={128} autoComplete="new-password"
              value={confirmation} onChange={e => { setConfirmation(e.target.value); setError('') }} />
          </label>}
          {error && <Notice tone="error">{error}</Notice>}
          {save.isError && <Notice tone="error">{save.error.message}</Notice>}
          {registration.isError && <Notice tone="error">{registration.error.message}</Notice>}
          <button className="button button-primary access-submit" disabled={busy}>
            {busy ? 'Please wait…' : setup ? 'Create workspace' : registering ? 'Create account' : 'Sign in'}<ArrowRight size={17} aria-hidden="true" />
          </button>
        </fieldset>
      </form>}

      {!created && (creating
        ? <Link className="inline-link access-back" to={authPath('login', destination)}><ArrowLeft size={15} aria-hidden="true" />Back to sign in</Link>
        : <>
          <div className="login-support">
            <span>Use your assigned workspace account.</span>
            <button type="button" className="text-button" aria-expanded={help} onClick={() => setHelp(!help)}>Trouble signing in?</button>
          </div>
          {help && <Notice>Contact your workspace administrator to check your username or reset your password.</Notice>}
          <div className="registration-entry">
            <span>New to DawaRakshak?</span>
            <Link className="button button-secondary" to={authPath('register', destination)}>Create account<ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          {setupAvailable && <div className="first-time-setup">
            <strong>First time on this computer?</strong>
            <p>Create the administrator account once, then add staff accounts from Settings.</p>
            <Link className="inline-link" to={authPath('setup', destination)}>Set up workspace<ArrowRight size={15} aria-hidden="true" /></Link>
          </div>}
        </>)}
      <p className="auth-local"><LockKeyhole size={14} aria-hidden="true" />Local workspace on this computer</p>
      <p className="muted small auth-safety">Stock screening supports pharmacist review. It does not authorise dispensing or establish that a medicine is safe.</p>
    </section>
  </main>
}

export function AccountMenu() {
  const user = useUser()
  const client = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const logout = useMutation({
    mutationFn: () => post('/api/auth/logout', {}),
    onSuccess: () => {
      client.setQueryData(['auth'], { setup_required: false, user: null })
      client.removeQueries({ predicate: query => query.queryKey[0] !== 'auth' })
      navigate(authPath('login', location.pathname + location.search), { replace: true })
    },
  })
  return <div className="account-menu">
    <strong>{user.name}</strong>
    <small>{user.role === 'reviewer' ? 'Pharmacist reviewer' : user.role === 'staff' ? 'Pharmacy staff' : 'Administrator'}</small>
    <button className="text-button" disabled={logout.isPending} onClick={() => logout.mutate()}>Sign out</button>
    {logout.isError && <small role="alert">{logout.error.message}</small>}
  </div>
}
