import createClient from "openapi-fetch";
import type { paths } from "./api-schema";

/**
 * Cliente tipado pelo contrato OpenAPI. O wrapper `api<T>()` continua para as chamadas
 * legadas; código novo pode usar `apiClient.GET/POST/...` e receber paths, params e
 * respostas verificados pelo TypeScript.
 */
export const apiClient = createClient<paths>();

// O cliente tipado também encerra a identidade no 401, como o wrapper api().
apiClient.use({
  onResponse({ response }) {
    if (response.status === 401) window.dispatchEvent(new Event("namadash:unauthorized"));
    return response;
  },
});
