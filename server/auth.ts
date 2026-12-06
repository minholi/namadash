import type { Context } from "hono";
import type { LocalUser } from "./types";

/**
 * Na v1 não existe autenticação de aplicação: todo mundo é o usuário local.
 * A função é a costura para a autenticação futura — quando ela existir, só esta
 * implementação muda e as rotas continuam recebendo o mesmo tipo.
 */
export function currentUser(_c: Context): LocalUser {
  return {
    id: "local",
    name: process.env.DEV_USER_NAME?.trim() || "Você",
  };
}
