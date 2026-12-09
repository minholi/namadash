import type { QueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { AuthState } from "./types";

// Chaves que não pertencem a uma conta: sobrevivem à troca de identidade.
const ACCOUNT_FREE = new Set(["auth", "config"]);

/**
 * Remove do cache tudo o que foi carregado em nome da conta atual.
 * Chamado quando um 401 encerra a sessão ou quando /api/auth/me devolve outro usuário.
 */
export function clearAccountCache(queryClient: QueryClient) {
  queryClient.removeQueries({
    predicate: (query) => !ACCOUNT_FREE.has(String(query.queryKey[0] ?? "")),
  });
}

// Identidade vista na última consulta a /api/auth/me; undefined antes da primeira resposta.
let lastAuthUserId: string | null | undefined;

/** Limpa o cache quando /api/auth/me passa de uma conta para outra (inclusive para null). */
export function reconcileAuthIdentity(queryClient: QueryClient, id: string | null) {
  if (lastAuthUserId !== undefined && lastAuthUserId !== id) clearAccountCache(queryClient);
  lastAuthUserId = id;
}

export function resetAuthIdentityForTest() {
  lastAuthUserId = undefined;
}

/** Consulta /api/auth/me e reconcilia a identidade antes de entregar o estado à tela. */
export async function fetchAuthState(queryClient: QueryClient): Promise<AuthState> {
  const state = await api<AuthState>("/api/auth/me");
  reconcileAuthIdentity(queryClient, state.user?.id ?? null);
  return state;
}
