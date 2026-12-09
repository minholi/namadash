import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { registerFirstUser } from "../../server/auth";
import { setupDb } from "./fixtures";

const saved = process.env.SETUP_TOKEN;

beforeAll(async () => {
  await setupDb();
  process.env.SETUP_TOKEN = "setup-secret";
});
afterAll(() => {
  if (saved === undefined) delete process.env.SETUP_TOKEN;
  else process.env.SETUP_TOKEN = saved;
});

describe("token de configuração", () => {
  it("exige o token quando SETUP_TOKEN está definido", async () => {
    await expect(
      registerFirstUser({ name: "Sem token", email: "sem-token@example.com", password: "senha-teste" }),
    ).rejects.toThrow("Token de configuração inválido.");
    const user = await registerFirstUser({
      name: "Com token",
      email: "com-token@example.com",
      password: "senha-teste",
      setupToken: "setup-secret",
    });
    expect(user.role).toBe("admin");
    await expect(
      registerFirstUser({
        name: "Outro",
        email: "outro@example.com",
        password: "senha-teste",
        setupToken: "setup-secret",
      }),
    ).rejects.toThrow("Já existe uma conta");
  });
});
