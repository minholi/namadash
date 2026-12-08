import createClient from "openapi-fetch";
import type { paths } from "./api-schema";

/**
 * Cliente tipado pelo contrato OpenAPI. O wrapper `api<T>()` continua para as chamadas
 * legadas; código novo pode usar `apiClient.GET/POST/...` e receber paths, params e
 * respostas verificados pelo TypeScript.
 */
export const apiClient = createClient<paths>();
