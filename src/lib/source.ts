export type SourceTool = {
  name: string;
  description: string;
  readOnly: boolean;
  queryCapable: boolean;
  inputSchema: Record<string, unknown>;
};

export type SourceInfo = {
  kind: "simulated" | "mcp";
  name: string;
  auth: "none" | "bearer" | "oauth";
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
