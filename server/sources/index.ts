import { simulated } from "./simulated";
import type { DataSource } from "./sql";

// M1: somente a fonte simulada. Os perfis MCP entram no M2/M3.
const requested = (process.env.DATA_SOURCE ?? "simulated").trim().toLowerCase();
if (requested === "mcp") {
  console.warn("DATA_SOURCE=mcp ainda não está implementado neste marco; usando os dados simulados.");
}

export const dataSource: DataSource = simulated;

export { assertReadOnly, bindParams, placeholdersOf, NotConnectedError, type DataSource, type QueryResult } from "./sql";
