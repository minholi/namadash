export type Me = {
  id: string;
  name: string;
};

export type AppConfig = {
  name: string;
  version: string;
  demo: boolean;
  database: "pglite" | "postgres";
  source: {
    kind: "simulated" | "mcp";
    profile: string;
    configured: boolean;
    connected: boolean;
  };
};
