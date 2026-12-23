import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const alias = { "@": at("./src"), "server-only": at("./tests/empty.ts") };

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/*.test.ts"] } },
      {
        resolve: { alias },
        test: { name: "database", include: ["tests/db/*.test.ts"], globalSetup: "tests/db/migrate.ts", fileParallelism: false },
      },
    ],
  },
});
