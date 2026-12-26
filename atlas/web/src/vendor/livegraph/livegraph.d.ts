// chronosptm atlas: types for the vendored livegraph 1.0.0 viewer (viewer.js; MIT, Copyright (c) 2026 Aditya Mishra),
// written from livegraph's docs/SCHEMA.md, the header of viewer.js and its exports (onPick's null is from its pick()
// code). Only what those state is typed here.

export type Theme = 'midnight' | 'graphite' | 'daylight'
export type Mode = 'orbit' | 'flow'
export type Labels = 'off' | 'tap' | 'all'
export type Shape = 'circle' | 'diamond' | 'square' | 'triangle' | 'hexagon' | 'pill' | 'ring' | 'star' | 'pentagon' | 'plus' | 'wedge'

export interface Group {
  id: string
  label?: string
  color?: string
  shape?: Shape
  order?: number
}

export interface Kind {
  label?: string
  /** hub: bright anchor; mover: small satellite */
  role?: 'hub' | 'node' | 'mover'
  size?: number
  shape?: Shape
}

export interface Node {
  id: string
  label?: string
  group?: string
  kind?: string
  size?: number
  shape?: Shape
  value?: number | null
  valueLabel?: string
  unit?: string
  info?: string
  attrs?: Record<string, string>
  /** false keeps the node's label off, except when it is selected */
  tag?: boolean
}

export interface Link {
  /** `source->target` when left out */
  id?: string
  source: string
  target: string
  /** 1 solid with an arrow, -1 dashed with a bar, 0 neutral */
  sign?: 1 | -1 | 0
  directed?: boolean
  /** kept in the file; the viewer does not draw them */
  weight?: number
  kind?: string
}

export interface Meta {
  title?: string
  subtitle?: string
  note?: string
  value?: {
    label?: string
    unit?: string
    scale?: 'level' | 'diverging'
    norm?: 'node' | 'range' | 'group' | 'global'
  }
  /** duration: seconds that one full playback takes */
  time?: { unit?: string; duration?: number }
  links?: { positive?: string; negative?: string }
  particleLabel?: string
  /** false hides the point in the middle */
  core?: boolean
}

export interface Measured {
  t: number[]
  y: number[]
  sd?: number[]
}

export interface Event {
  t?: number
  label?: string
  nodes?: string[]
  group?: string
}

/** a livegraph/1 graph */
export interface Graph {
  format?: 'livegraph/1'
  meta?: Meta
  groups?: Group[]
  kinds?: Record<string, Kind>
  nodes: Node[]
  links?: Link[]
  particles?: Record<string, number>
  time?: number[]
  /** one value per entry of time; null means no value */
  series?: Record<string, (number | null)[]>
  linkSeries?: Record<string, (number | null)[]>
  data?: Record<string, Measured>
  events?: Event[]
}

/** a live message; parts can be combined. Time must not go backwards. */
export interface Message {
  t?: number
  values?: Record<string, number | null>
  links?: Record<string, number | null>
  events?: Event[]
  add?: { groups?: Group[]; nodes?: Node[]; links?: Link[]; particles?: Record<string, number> }
  remove?: { nodes?: string[]; links?: string[] }
  snapshot?: Graph
}

export interface Options {
  theme?: Theme
  mode?: Mode
  labels?: Labels
  /** the address of a WebSocket or of server-sent events */
  live?: string
  /** called with the picked node's id, and with null when the pick is cleared */
  onPick?: (nodeId: string | null) => void
}

export interface View {
  update(message: Message): void
  connect(url: string): void
  disconnect(): void
  play(): void
  pause(): void
  seek(t: number): void
  select(nodeId: string): void
  focusGroup(groupId: string): void
  setTheme(theme: Theme): void
  setMode(mode: Mode): void
  setLabels(labels: Labels): void
  resize(): void
  state(): Record<string, unknown>
  destroy(): void
}

/** what viewer.js puts on the global object as LiveGraph */
export interface LiveGraphApi {
  mount(element: HTMLElement, graph: Graph, options?: Options): View
  SHAPES: Shape[]
  THEMES: Theme[]
  version: string
}
