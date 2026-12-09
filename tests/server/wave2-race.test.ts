import { beforeAll, describe, expect, it } from "vitest";
import { registerFirstUser } from "../../server/auth";
import { setupDb } from "./fixtures";

beforeAll(setupDb);

describe("bootstrap do primeiro admin", () => {
  it("cria apenas um admin com registros concorrentes", async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        registerFirstUser({ name: `Racer ${i}`, email: `racer${i}@example.com`, password: "senha-teste" }),
      ),
    );
    const created = attempts.filter((attempt) => attempt.status === "fulfilled");
    expect(created).toHaveLength(1);
  });
});
