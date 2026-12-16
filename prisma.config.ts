import "dotenv/config";
import { defineConfig } from "prisma/config";

// Prisma ORM v7 project configuration.
// The DATABASE_URL is read once, here, at CLI time only. It is never bundled
// into client code. Server code reads its own validated env (src/server/env.ts).
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
