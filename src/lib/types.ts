import type { components } from "./api-schema";

// Os tipos de resposta vêm do contrato OpenAPI (npm run api:types). Só ficam manuais
// os formatos que o contrato ainda descreve como unknown, como os parâmetros de dashboard.
type Schemas = components["schemas"];

export type AuthUser = NonNullable<Schemas["AuthUser"]>;
export type AuthState = Schemas["AuthState"];
export type UserSummary = Schemas["UserSummary"];
export type Me = Schemas["Me"];
export type AppConfig = Schemas["Config"];
export type ConversationSummary = Schemas["ConversationSummary"];
export type ChatMessage = Omit<Schemas["ChatMessage"], "createdAt"> & { createdAt?: string };
export type DashboardRef = Schemas["DashboardRef"];
export type Conversation = Schemas["Conversation"];
export type SnapshotMeta = Schemas["SnapshotMeta"];
export type Snapshot = Schemas["Snapshot"];
export type ShareSummary = Schemas["ShareSummary"];
export type UsageDay = Schemas["UsageDay"];
export type UsageSummary = Schemas["UsageSummary"];
export type AuditEntry = Schemas["AuditEntry"];
export type PublicDashboard = Schemas["PublicDashboard"];

export type ParamDef = {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "select";
  default?: string | number | null;
  options?: string[];
};

export type DashboardData = Omit<Schemas["DashboardData"], "paramDefs"> & { paramDefs: ParamDef[] };
