// --- WebSocket message types ---

export type JoinMessage = {
  type: 'join'
  channel: string
}

export type ChannelMessage = {
  type: 'message'
  channel: string
  message: CommandMessage
}

export type BroadcastMessage = {
  type: 'broadcast'
  message: CommandMessage
}

export type SystemMessage = {
  type: 'system'
  message: {
    id: string
    result: string
  }
}

export type RegisterMessage = {
  type: 'register'
  channel: string
  fileName: string | null
  fileKey?: string | null
  version?: string
  // Which BUILD produced this plugin bundle (I62). Absent from a plugin that
  // predates the stamp; `'source'` from an unbundled run.
  build?: string
  currentPage?: string
  selected?: number
  // Plugin connection nonce, minted per register/reconnect (change-feed.md).
  epoch?: string
}

export type PresenceMessage = {
  type: 'presence'
  channel: string
  currentPage?: string
  selected?: number
}

export type LeaveMessage = {
  type: 'leave'
  channel: string
}

// --- Agent status monitor (status-monitor.md) ---
export type StatusRecord = {
  key: string // agentId ?? sessionId ?? label ?? 'agent'
  sessionId?: string
  agentId?: string
  agentType?: string
  label?: string
  level: 'normal' | 'error'
  text: string | null // null = skeleton (action started, no narrative yet)
  activity: 'busy' | 'idle'
  updatedAt: number
}

// server → relay: store + broadcast one file's channel
export type AgentStatusMessage = {
  type: 'agent-status'
  channel: string
  record: StatusRecord
}

// plugin → relay: request the channel's current records (relay replies with AgentStatusSync)
export type StatusSyncMessage = {
  type: 'status-sync'
  channel: string
}

// relay → plugin broadcasts
export type AgentStatusBroadcast = {
  type: 'agent-status'
  record: StatusRecord
}
export type AgentStatusRemoveBroadcast = {
  type: 'agent-status-remove'
  sessionId: string
  agentId?: string
  key?: string // row-precise removal (TTL sweep); overrides sessionId/agentId matching when present
}
export type AgentStatusSyncBroadcast = {
  type: 'agent-status-sync'
  records: StatusRecord[]
}

// server → relay: a plugin↔server major.minor skew for one channel
// (version-handshake.md). Routed by `channel` to that channel's members — the
// relay never computes the compare — the server (protocolMismatch) owns it (principle 1).
export type VersionMismatchMessage = {
  type: 'version-mismatch'
  channel: string
  plugin: string
  server: string
}

// relay → plugin: the routed skew, channel dropped (mirrors AgentStatusBroadcast).
export type VersionMismatchBroadcast = {
  type: 'version-mismatch'
  plugin: string
  server: string
}

export type RelayIncoming =
  | JoinMessage
  | ChannelMessage
  | RegisterMessage
  | PresenceMessage
  | LeaveMessage
  | AgentStatusMessage
  | StatusSyncMessage
  | VersionMismatchMessage
export type RelayOutgoing =
  | BroadcastMessage
  | SystemMessage
  | AgentStatusBroadcast
  | AgentStatusRemoveBroadcast
  | AgentStatusSyncBroadcast
  | VersionMismatchBroadcast

// --- Command types ---

// --- Request metadata (request-envelope.md) ---
// Rides every frame. Commands carry { fileKey, sessionId?, requestId };
// replies carry { requestId }; pushes carry { fileKey, epoch, seq }
// (change-feed.md). Generalizes the old flat targetFileKey/id.
export type Meta = {
  fileKey?: string | null
  sessionId?: string
  agentId?: string
  agentType?: string
  requestId?: string
  epoch?: string
  seq?: number
}

export type CommandMessage = {
  // Present on a request/push (server↔plugin), omitted on a bare reply.
  command?: string
  params?: Record<string, unknown>
  meta?: Meta
  result?: unknown
  error?: string
}

// --- Channel registry ---

export type ChannelInfo = {
  channel: string
  fileName: string | null
  // Stable per-file identity carried into the availability registry (principle 3).
  // null when the registering plugin had no figma.fileKey.
  fileKey: string | null
  connectedAt: number
  version?: string
  // Which BUILD produced the registered plugin bundle (I62). Under the
  // CI-only versioning rule `version` is the same string on every dev build,
  // so this is the only field that separates one build from the next.
  build?: string
  // Presence enrichment: page NAME the plugin is currently viewing.
  currentPage?: string
  // Presence enrichment: count of currently selected nodes.
  selected?: number
  // Plugin connection nonce, refreshed on every register (change-feed.md).
  // A consumer reading /channels can tell one plugin connection from the next
  // without receiving a frame.
  epoch?: string
}

// --- M2 parsed output types ---

export type ParsedNode = {
  id: string
  name: string
  type: string
  size: [number, number]
  position?: [number, number]
  layout?: {
    mode: 'H' | 'V'
    spacing: number
    padding: [number, number, number, number]
    align: [string, string]
    wrap?: boolean
  }
  sizing?: [string, string]
  fills?: string[]
  strokes?: string[]
  strokeWeight?: number
  strokeAlign?: string
  strokeDash?: number[]
  radius?: number | [number, number, number, number]
  opacity?: number
  effects?: string[]
  text?: {
    content: string
    font: string
    align?: string
    color?: string
    lineHeight?: string
    letterSpacing?: string
    decoration?: string
    case?: string
  }
  component?: {
    name: string
    id: string
    variant?: Record<string, string>
    overrides?: string[]
  }
  layoutPositioning?: string
  textAutoResize?: string
  children?: ParsedNode[]
}

export type InspectSummary = {
  name: string
  id: string
  totalLayers: number
  maxDepth: number
  typeBreakdown: Record<string, number>
  componentNames: string[]
  layoutMode: 'H' | 'V' | null
  size: [number, number]
  rootFill: string | null
}

export type PageFrameInfo = {
  id: string
  name: string
  type: string
  size: [number, number]
  position: [number, number]
  childrenCount: number
}

export type StyleInfo = {
  id: string
  name: string
  type: 'paint' | 'text' | 'effect' | 'grid'
  color?: string
  font?: string
  lineHeight?: number
  effects?: string[]
}

export type ComponentInfo = {
  id: string
  name: string
  page?: string
  variants?: Record<string, string[]>
  properties?: {
    name: string
    type: string
    default?: string | boolean
  }[]
}

export type SearchResult = {
  id: string
  name: string
  type: string
  page: string
  parent: string
  size: [number, number]
}
