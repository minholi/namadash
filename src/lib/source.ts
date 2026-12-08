import type { components } from "./api-schema";

export type SourceTool = {
  name: string;
  description: string;
  readOnly: boolean;
  queryCapable: boolean;
  inputSchema: Record<string, unknown>;
};

export type SourceKind = "simulated" | "mcp";
export type SourceAuth = "none" | "bearer" | "oauth";

export type SourceSummary = components["schemas"]["SourceSummary"];

export type SourceInfo = {
  id: string;
  kind: SourceKind;
  name: string;
  profile: string;
  enabled: boolean;
  origin: string;
  hasSecret: boolean;
  auth: SourceAuth;
  scopes?: string[];
  simulated: boolean;
  configured: boolean;
  connected: boolean;
  instructions?: string;
  error?: string;
  tools: SourceTool[];
};

export type ProbeResult = {
  ok: boolean;
  tools: number;
  instructions?: string;
};
