export type Workspace = 'practice' | 'pharmacy'
export type Mode = 'merge' | 'replace'
export type Decision = 'confirmed' | 'dismissed' | 'needs_info'
export type Status = Decision | 'pending'
export type Filter = Status | 'open' | 'all' | 'archived'

export interface Medicine {
  item_code: string
  medicine_name: string
  ingredient: string
  strength: string
  dosage_form: string
  manufacturer?: string
  package_version?: string
  route?: string
  shelf: string
}

export interface Changes {
  added: number
  updated: number
  removed: number
  unchanged: number
  current_total: number
  incomplete: number
  missing_shelf: number
  changes?: { item_code: string; medicine_name: string; fields: {field:string;before:string;after:string}[] }[]
  examples: { type: 'added' | 'updated' | 'removed'; item_code: string; medicine_name: string }[]
  new_flags?: number
  reopened_flags?: number
  archived_flags?: number
}

export interface ImportEntry {
  revision: number
  filename: string
  mode: Mode
  imported_at: string
  summary: Changes
}

export interface Summary {
  workspace: Workspace
  revision: number
  inventory_count: number
  counts: Record<Status | 'archived', number>
  last_import: ImportEntry | null
}

export interface ImportPreview {
  filename: string
  mode: Mode
  rows?: Medicine[]
  revision: number
  token: string
  summary: Changes
}

export interface AppliedImport {
  applied: boolean
  revision: number
  summary: Changes
}

export interface Reference {
  label: string
  url: string
}

export interface ReviewEntry {
  decision: Decision
  reviewer: string
  note: string
  action: string
  reviewed_at: string
  stock_revision: number
  medicines: [Medicine, Medicine]
  reasons: string[]
  reference: Reference | null
}

export interface Pair {
  id: number
  version: number
  status: Status
  active: boolean
  reopened: boolean
  medicines: [Medicine, Medicine]
  reasons: string[]
  stock_revision: number
  priority: number
  reference: Reference | null
  current_review: ReviewEntry | null
  changes?: {revision:number;at:string;fields:{item_code:string;field:string;before:string;after:string}[]}[]
  history?: ReviewEntry[]
}

export interface Page<T> {
  total: number
  items: T[]
}

export class RequestError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.method === 'POST') headers.set('X-DawaRakshak-Request', '1')

  let response: Response
  try {
    response = await fetch(url, { ...init, headers, cache: 'no-store' })
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new RequestError('DawaRakshak could not connect. Please check that the application is running and try again.', 0)
  }

  if (!response.ok) {
    if (response.status === 401 && !url.startsWith("/api/auth/")) window.dispatchEvent(new Event("dawa-session-expired"))
    const body = await response.json().catch(() => null)
    const message = typeof body?.detail === 'string'
      ? body.detail
      : 'The app could not complete this step. Please try again.'
    throw new RequestError(message, response.status)
  }
  return response.json() as Promise<T>
}

export function importData(file: File, mode: Mode, preview?: ImportPreview, confirm = false, mapping?: Record<string,string>): FormData {
  const body = new FormData()
  body.set('file', file)
  body.set('mode', mode)
  if(mapping) body.set('mapping', JSON.stringify(mapping))
  if (preview) {
    body.set('revision', String(preview.revision))
    body.set('token', preview.token)
    body.set('confirm_removals', String(confirm))
  }
  return body
}

export function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export function workspaceName(workspace: Workspace): string {
  return workspace === 'practice' ? 'Practice workspace' : 'Pharmacy workspace'
}

export function workspacePath(workspace: Workspace, area: string): string {
  return '/' + workspace + '/' + area
}

export const decisionLabel: Record<Status, string> = {
  pending: 'To review',
  confirmed: 'Confirmed pair',
  dismissed: 'Dismissed',
  needs_info: 'Needs information',
}

export function post<T = unknown>(url: string, body: unknown): Promise<T> {
  return request<T>(url, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)})
}
