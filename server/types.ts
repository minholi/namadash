export type LocalUser = {
  id: string;
  name: string;
};

export type AppEnv = {
  Variables: {
    requestId: string;
    user: LocalUser;
  };
};
