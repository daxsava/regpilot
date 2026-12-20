/**
 * Applies supabase/migrations/*.sql in name order, once each.
 * Tracks applied files in public._migrations. Each file runs in its own transaction.
 *
 *   pnpm db:migrate            apply pending migrations
 *   pnpm db:migrate --status   list applied / pending
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { loadEnv } from "./load-env";

loadEnv();

const MIGRATIONS_DIR = path.resolve("supabase/migrations");

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. See .env.example.");
  const statusOnly = process.argv.includes("--status");

  const sql = postgres(url, { max: 1, onnotice: () => {}, prepare: false });
  try {
    await sql`
      create table if not exists public._migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )`;
    // Internal bookkeeping table; keep it out of the public API.
    await sql`alter table public._migrations enable row level security`;

    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
    const applied = new Set(
      (await sql<{ name: string }[]>`select name from public._migrations`).map((r) => r.name),
    );

    for (const file of files) {
      if (applied.has(file)) {
        if (statusOnly) console.log(`  applied  ${file}`);
        continue;
      }
      if (statusOnly) {
        console.log(`  pending  ${file}`);
        continue;
      }
      const body = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      process.stdout.write(`Applying ${file} ... `);
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`insert into public._migrations (name) values (${file})`;
      });
      console.log("done");
    }
    if (!statusOnly) console.log("Migrations up to date.");
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
