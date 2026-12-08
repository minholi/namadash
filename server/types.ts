export type UserRole = "admin" | "member";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
};

/** Compatibilidade com o nome antigo usado nas rotas. */
export type LocalUser = AuthUser;

export type AppEnv = {
  Variables: {
    requestId: string;
    user: AuthUser | null;
  };
};
