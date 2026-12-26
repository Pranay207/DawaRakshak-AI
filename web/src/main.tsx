import { StrictMode, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { ArrowRight, BookOpen, ClipboardCheck, FlaskConical, Layers3, Package, ShieldPlus, ListChecks, Camera, Settings2, BarChart3 } from 'lucide-react'
import '@fontsource-variable/inter'
import './styles.css'
import { request, workspaceName, workspacePath } from './api'
import type { Summary, Workspace } from './api'
import { LastImport, Loading, Notice } from './components'
import { Inventory } from './inventory'
import { PairWorkspace } from './review'

import { AuthGate, AccountMenu } from './auth'
import { Actions } from './actions'
import { Photos } from './photos'
import { Settings } from './settings'
import { EvidencePage } from './evidence'

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 } },
})

const links = [
  { area: 'inventory', label: 'Inventory', icon: Package },
  { area: 'review', label: 'Review queue', icon: ClipboardCheck },
  { area: 'register', label: 'LASA register', icon: BookOpen },
  { area: 'actions', label: 'Follow-up actions', icon: ListChecks },
  { area: 'photos', label: 'Package photos', icon: Camera },
  { area: 'evidence', label: 'Evidence & screening', icon: BarChart3 },
  { area: 'settings', label: 'Settings', icon: Settings2 },
]

const pageTitles = {
  inventory: 'Inventory',
  review: 'Review queue',
  register: 'LASA register',
  actions: 'Follow-up actions',
  photos: 'Package photos',
  evidence: 'Evidence & screening',
  settings: 'Settings',
}

type Area = keyof typeof pageTitles

function WorkspaceView() {
  const { workspace } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const pathArea = location.pathname.split('/')[2]
  const area: Area = pathArea in pageTitles ? pathArea as Area : 'review'
  const valid = workspace === 'practice' || workspace === 'pharmacy'
  const current: Workspace = valid ? workspace : 'practice'

  const state = useQuery({
    queryKey: [current, 'summary'],
    queryFn: ({ signal }) => request<Summary>('/api/' + current + '/summary', { signal }),
    enabled: valid,
  })
  const titleFocus = useRef(false)

  useEffect(() => {
    document.title = pageTitles[area] + ' | DawaRakshak'
    if (titleFocus.current) document.getElementById('page-title')?.focus({ preventScroll: true })
    titleFocus.current = true
  }, [area, current])

  if (!valid || !links.some(link => link.area === pathArea)) {
    return <Navigate replace to={workspacePath(current, 'review')} />
  }

  const openCount = (state.data?.counts.pending ?? 0) + (state.data?.counts.needs_info ?? 0)

  function switchWorkspace(next: Workspace) {
    if (next !== current) navigate(workspacePath(next, area))
  }

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <aside className="sidebar" aria-label="Workspace navigation">
        <Link to={workspacePath(current, 'review')} className="brand">
          <span className="brand-icon"><ShieldPlus size={25} strokeWidth={1.85} aria-hidden="true" /></span>
          <span><strong>DawaRakshak</strong><small>Pharmacy safety</small></span>
        </Link>

        <div className="sidebar-section">
          <p className="sidebar-label">Workspace</p>
          <div className="workspace-options" aria-label="Choose workspace">
            <button className={current === 'practice' ? 'workspace-option is-current' : 'workspace-option'} aria-pressed={current === 'practice'} type="button" onClick={() => switchWorkspace('practice')}>
              <FlaskConical size={16} strokeWidth={1.9} aria-hidden="true" /> Practice
            </button>
            <button className={current === 'pharmacy' ? 'workspace-option is-current' : 'workspace-option'} aria-pressed={current === 'pharmacy'} type="button" onClick={() => switchWorkspace('pharmacy')}>
              <Layers3 size={16} strokeWidth={1.9} aria-hidden="true" /> Pharmacy
            </button>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Main">
          {links.map(({ area: item, label, icon: Icon }) => (
            <NavLink to={workspacePath(current, item)} key={item} className={({ isActive }) => 'nav-link' + (isActive ? ' nav-current' : '')}>
              <Icon size={19} strokeWidth={1.75} aria-hidden="true" />
              <span>{label}</span>
              {item === 'review' && openCount > 0 && <span className="nav-count" aria-label={openCount + ' pairs to review'}>{openCount}</span>}
            </NavLink>
          ))}
        </nav>

        <AccountMenu />
        <div className="sidebar-footer">
          <div className="local-indicator"><span aria-hidden="true" /> Pharmacy workspace</div>
          <p>Inventory and reviews are stored on this computer.</p>
        </div>
      </aside>

      <main id="main-content" className="main-content" tabIndex={-1}>
        <div className="topbar">
          <div className="breadcrumb"><span>{workspaceName(current)}</span><ArrowRight size={13} aria-hidden="true" /><strong>{pageTitles[area]}</strong></div>
          {state.data && <div className="import-timestamp">{current === 'practice' ? 'Sample data' : <LastImport entry={state.data.last_import} />}</div>}
        </div>

        <div className="content-width">
          {current === 'practice' && (
            <div className="practice-strip">
              <FlaskConical size={17} strokeWidth={1.9} aria-hidden="true" />
              <p><strong>Sample stock.</strong> Choose Pharmacy to work with your dispensary’s inventory.</p>
              <Link to="/pharmacy/inventory" className="strip-link">Open pharmacy inventory <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          )}

          {state.isPending && <Loading />}
          {state.isError && <Notice tone="error">{state.error.message} <button className="text-button" onClick={() => state.refetch()}>Retry</button></Notice>}
          {state.data && (
            area === 'actions' ? <Actions key={current} workspace={current} />
              : area === 'photos' ? <Photos key={current} workspace={current} summary={state.data} />
              : area === 'settings' ? <Settings />
              : area === 'evidence' ? <EvidencePage key={current} workspace={current} />
              : area === 'inventory'
              ? <Inventory key={current} workspace={current} summary={state.data} />
              : <PairWorkspace key={current + area} workspace={current} summary={state.data} register={area === 'register'} />
          )}
        </div>
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter><AuthGate>
        <Routes>
          <Route path="/" element={<Navigate replace to="/practice/review" />} />
          <Route path="/:workspace/:area" element={<WorkspaceView />} />
          <Route path="*" element={<Navigate replace to="/practice/review" />} />
        </Routes>
      </AuthGate></BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
