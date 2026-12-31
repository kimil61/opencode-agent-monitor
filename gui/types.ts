export type State = "running" | "approval" | "input" | "completed" | "failed" | "cancelled" | "unknown"
export interface Agent {
  id: string
  parent?: string
  title: string
  model?: string
  provider?: string
  variant?: string
  state: State
  error?: string
  start?: number
  end?: number
  input?: number
  output?: number
  total?: number
  cost?: number
}
export interface Row extends Agent { depth: number; branches: number }
export interface Tree { root: Agent; rows: Row[]; partial: boolean }
export interface Preferences {
  hideDone: boolean
  filter: State | "all"
  query: string
  settings: boolean
  stats: boolean
  history?: boolean
}
export interface Display {
  searchEditor?: Editor
  tree: Tree
  selected: string
  rows: Row[]
  collapsed: Set<string>
  now: number
  live: boolean
  syncing: boolean
  prefs: Preferences
  t: (key: string) => string
  date: (ms: number) => string
  refresh: () => void
  open: (id: string) => void
  toggle: (id: string) => void
  change: (patch: Partial<Preferences>) => void
}


