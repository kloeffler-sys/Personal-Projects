// Drizzle's schema push creates the table and constraints, but cannot express a
// PostgreSQL trigger. Install the same deletion behavior on fresh databases.
import { readFile } from "node:fs/promises"
import pg from "pg"

const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
try {
  await client.query(await readFile(new URL("./migrations/0005_plan_session_links.sql", import.meta.url), "utf8"))
} finally {
  await client.end()
}
