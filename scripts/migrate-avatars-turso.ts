/** Guarded production migration; never seeds rooms or replaces board configuration. */
import { createClient, type Client, type Transaction } from "@libsql/client";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateAvatarSchema } from "../src/lib/avatar-schema";

const expectedHost = "levita-golden-savanna-prod-trademarkk.aws-eu-west-1.turso.io";
const protectedTables = ["board_cell_configs", "reward_catalog", "task_templates"];
const identifier = (value: string) => `"${value.replaceAll('"', '""')}"`;
function literal(value: unknown): string {
  if (value == null) return "NULL";
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  if (typeof value === "number" && Number.isFinite(value) || typeof value === "bigint") return String(value);
  if (value instanceof ArrayBuffer || value instanceof Uint8Array) return `X'${Buffer.from(value as Uint8Array).toString("hex")}'`;
  throw new Error("Unsupported SQLite backup value");
}
async function fingerprints(client: Client | Transaction) {
  const values: Record<string, { count: number; hash: string }> = {};
  for (const table of protectedTables) {
    const result = await client.execute(`SELECT * FROM ${identifier(table)} ORDER BY rowid`);
    values[table] = { count: result.rows.length, hash: createHash("sha256").update(JSON.stringify(result.rows)).digest("hex") };
  }
  return values;
}
async function main() {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!url || !authToken || new URL(url).protocol !== "libsql:" || new URL(url).hostname !== expectedHost) throw new Error("Wrong or missing approved production database credentials");
  const client = createClient({ url, authToken });
  try {
    const before = await fingerprints(client);
    const columns = (await client.execute("PRAGMA table_info(memberships)")).rows.map(r => String(r.name));
    console.log(JSON.stringify({ mode: process.argv.includes("--apply") ? "apply" : "preview", before, avatarColumnPresent: columns.includes("avatar_image_id") }));
    if (process.argv.includes("--verify")) return;
    if (!process.argv.includes("--apply")) return;
    const tx = await client.transaction("read");
    let dump: string;
    try {
      const tables = (await tx.execute("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).rows;
      const lines = ["PRAGMA foreign_keys=OFF;", "BEGIN TRANSACTION;"];
      for (const table of tables) {
        const name = identifier(String(table.name));
        lines.push(`${String(table.sql).replace(/;?\s*$/, "")};`);
        for (const row of (await tx.execute(`SELECT * FROM ${name}`)).rows) {
          const entries = Object.entries(row);
          lines.push(`INSERT INTO ${name} (${entries.map(([column]) => identifier(column)).join(",")}) VALUES (${entries.map(([, value]) => literal(value)).join(",")});`);
        }
      }
      for (const object of (await tx.execute("SELECT sql FROM sqlite_master WHERE type IN ('index','trigger','view') AND sql IS NOT NULL ORDER BY type,name")).rows) lines.push(`${String(object.sql).replace(/;?\s*$/, "")};`);
      lines.push("COMMIT;", "PRAGMA foreign_keys=ON;"); dump = lines.join("\n");
      await tx.rollback();
    } finally { tx.close(); }
    mkdirSync("backups", { recursive: true });
    const backup = join("backups", `turso-pre-avatars-${new Date().toISOString().replaceAll(":", "-")}.sql`);
    writeFileSync(backup, dump, { flag: "wx", encoding: "utf8" });
    const testDirectory = mkdtempSync(join(tmpdir(), "avatar-backup-check-"));
    const restored = createClient({ url: `file:${join(testDirectory, "restored.db")}` });
    try {
      await restored.executeMultiple(dump);
      if (String((await restored.execute("PRAGMA quick_check")).rows[0].quick_check) !== "ok") throw new Error("Backup integrity failed");
      if (JSON.stringify(await fingerprints(restored)) !== JSON.stringify(before)) throw new Error("Backup board verification failed");
      await migrateAvatarSchema(restored);
      if (JSON.stringify(await fingerprints(restored)) !== JSON.stringify(before)) throw new Error("Migration changed room configuration on restored copy");
    } finally { restored.close(); }
    console.log(JSON.stringify({ backup, bytes: Buffer.byteLength(dump), backupRestoreVerified: true, copyMigrationVerified: true }));
    await migrateAvatarSchema(client);
    const after = await fingerprints(client);
    if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error("Room configuration changed during migration; inspect before deployment");
    const migratedColumns = (await client.execute("PRAGMA table_info(memberships)")).rows.map(r => String(r.name));
    if (!migratedColumns.includes("avatar_image_id")) throw new Error("Avatar column missing after migration");
    console.log(JSON.stringify({ result: "verified", roomConfigurationUnchanged: true, after }));
  } finally { client.close(); }
}
main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
