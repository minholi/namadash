export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member";
};

export type AuthState = {
  user: AuthUser | null;
  hasUsers: boolean;
};

export type UserSummary = AuthUser & { createdAt: string };

export type UsageDay = { date: string; runs: number; tokens: number; errors: number; latencyMs: number };

export type UsageSummary = {
  budget: { limit: number; used: number; remaining: number; exceeded: boolean };
  today: UsageDay;
  days: UsageDay[];
  totals: { runs: number; tokens: number; errors: number; avgLatencyMs: number | null; toolCalls: number };
  topConversations: { conversationId: string | null; title: string | null; runs: number; tokens: number }[];
};

export type Me = AuthUser;

export type AppConfig = {
  name: string;
  version: string;
  demo: boolean;
  database: "pglite" | "postgres";
  source: {
    kind: "simulated" | "mcp";
    profile: string;
    auth: "none" | "bearer" | "oauth";
    configured: boolean;
    connected: boolean;
  };
};

export type ConversationSummary = {
  id: string;
  title: string;
  ownerId: string;
  sourceId: string;
  sourceName: string;
  sourceKind: "simulated" | "mcp";
  access: "owner" | "edit" | "view";
  ownerName: string;
  createdAt: string;
  updatedAt: string;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant" | string;
  content: string;
  authorId: string | null;
  createdAt?: string;
};

export type DashboardRef = {
  id: string;
  title: string;
  messageId: string | null;
  sourceName: string;
  createdAt: string;
};

export type Conversation = {
  id: string;
  title: string;
  ownerId: string;
  access: "owner" | "edit" | "view";
  canEdit: boolean;
  owner: { id: string; name: string; email: string };
  source: { id: string; name: string; kind: "simulated" | "mcp" };
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  dashboards: DashboardRef[];
};

export type ParamDef = {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "select";
  default?: string | number | null;
  options?: string[];
};

export type SnapshotMeta = {
  id: string;
  seq: number;
  label: string | null;
  params: Record<string, unknown>;
  pinned: boolean;
  createdBy: string;
  createdAt: string;
};

export type Snapshot = {
  id: string | null;
  seq: number | null;
  label: string | null;
  params: Record<string, unknown>;
  data: Record<string, unknown[]>;
  errors: Record<string, string> | null;
  pinned: boolean;
  createdBy: string;
  createdAt: string;
};

export type DashboardData = {
  id: string;
  conversationId: string;
  title: string;
  components: unknown[];
  paramDefs: ParamDef[];
  queries: { id: string; title: string }[];
  sourceId: string;
  sourceName: string;
  access: "owner" | "edit" | "view";
  canEdit: boolean;
  simulated: boolean;
  refreshMinutes: number | null;
  snapshot: Snapshot;
  snapshots: SnapshotMeta[];
};

export type ShareSummary = {
  user: { id: string; name: string; email: string };
  permission: "view" | "edit";
  createdAt: string;
};
