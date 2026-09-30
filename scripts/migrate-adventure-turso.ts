/** One-off schema migration for the existing production Turso database. */
import { createClient } from "@libsql/client";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { migrateAdventureSchema } from "../src/lib/adventure-schema";

const expectedHost = "levita-golden-savanna-prod-trademarkk.aws-eu-west-1.turso.io";
const requiredColumns = ["edition", "villain_target", "villain_defeated_at", "villain_defeated_by"];

function identifier(value: string) { return `"${value.replaceAll('"', '""')}"`; }
function literal(value: unknown): string {
  if (value == null) return "NULL";
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "bigint") return String(value);
  if (value instanceof ArrayBuffer) return `X'${Buffer.from(value).toString("hex")}'`;
  if (value instanceof Uint8Array) return `X'${Buffer.from(value).toString("hex")}'`;
  throw new Error(`Unsupported SQLite value in backup: ${typeof value}`);
}

async function main() {
  const apply = process.argv.includes("--apply");
  const rawUrl = process.env.TURSO_DATABASE_URL?.trim();
  const token = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!rawUrl || !token) throw new Error("Production Turso URL and token must be set explicitly.");
  const url = new URL(rawUrl);
  if (url.protocol !== "libsql:" || url.hostname !== expectedHost) throw new Error("Database host does not match the approved production target.");
  const client = createClient({ url: rawUrl, authToken: token });
  try {
    const beforeColumns = (await client.execute("PRAGMA table_info(seasons)")).rows.map(row => String(row.name));
    const boardSql = String((await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='board_cell_configs'")).rows[0]?.sql ?? "");
    const boardDependencies = (await client.execute("SELECT type, name FROM sqlite_master WHERE tbl_name='board_cell_configs' AND type IN ('index','trigger') AND sql IS NOT NULL")).rows;
    const inboundReferences = (await client.execute("SELECT name FROM sqlite_master WHERE type='table' AND name!='board_cell_configs' AND sql LIKE '%REFERENCES board_cell_configs%'")).rows;
    if (boardDependencies.length || inboundReferences.length) throw new Error("Board table has additional indexes, triggers or inbound references; inspect before migration.");
    const counts = await client.execute("SELECT (SELECT COUNT(*) FROM rooms) AS rooms, (SELECT COUNT(*) FROM seasons) AS seasons, (SELECT COUNT(*) FROM board_cell_configs) AS board_cells");
    const before = { rooms: Number(counts.rows[0].rooms), seasons: Number(counts.rows[0].seasons), boardCells: Number(counts.rows[0].board_cells) };
    console.log(JSON.stringify({ host: url.hostname, mode: apply ? "apply" : "preview", before, missingColumns: requiredColumns.filter(name => !beforeColumns.includes(name)), boardLimit: /BETWEEN\s+1\s+AND\s+59/i.test(boardSql) ? 59 : /BETWEEN\s+1\s+AND\s+69/i.test(boardSql) ? 69 : "inspect" }));
    if (!apply) return;

    // Build a restorable SQL dump from one consistent read transaction before any DDL.
    const tx = await client.transaction("read");
    let dump: string;
    try {
      const tables = (await tx.execute("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).rows;
      const lines = ["PRAGMA foreign_keys=OFF;", "BEGIN TRANSACTION;"];
      for (const table of tables) {
        const name = String(table.name);
        lines.push(`${String(table.sql).replace(/;?\s*$/, "")};`);
        const rows = await tx.execute(`SELECT * FROM ${identifier(name)}`);
        for (const row of rows.rows) {
          const entries = Object.entries(row);
          lines.push(`INSERT INTO ${identifier(name)} (${entries.map(([column]) => identifier(column)).join(", ")}) VALUES (${entries.map(([, value]) => literal(value)).join(", ")});`);
        }
      }
      const objects = (await tx.execute("SELECT sql FROM sqlite_master WHERE type IN ('index','trigger','view') AND sql IS NOT NULL ORDER BY type, name")).rows;
      for (const object of objects) lines.push(`${String(object.sql).replace(/;?\s*$/, "")};`);
      lines.push("COMMIT;", "PRAGMA foreign_keys=ON;", "");
      dump = lines.join("\n");
      await tx.rollback();
    } finally { tx.close(); }

    mkdirSync("backups", { recursive: true });
    const backupPath = join("backups", `turso-pre-adventure-${new Date().toISOString().replaceAll(":", "-")}.sql`);
    writeFileSync(backupPath, dump, { flag: "wx", encoding: "utf8" });
    console.log(JSON.stringify({ backup: backupPath, bytes: Buffer.byteLength(dump), sha256: createHash("sha256").update(dump).digest("hex") }));

    await migrateAdventureSchema(client);
    const afterColumns = (await client.execute("PRAGMA table_info(seasons)")).rows.map(row => String(row.name));
    const afterBoardSql = String((await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='board_cell_configs'")).rows[0]?.sql ?? "");
    const afterCounts = await client.execute("SELECT (SELECT COUNT(*) FROM rooms) AS rooms, (SELECT COUNT(*) FROM seasons) AS seasons, (SELECT COUNT(*) FROM board_cell_configs) AS board_cells");
    const after = { rooms: Number(afterCounts.rows[0].rooms), seasons: Number(afterCounts.rows[0].seasons), boardCells: Number(afterCounts.rows[0].board_cells) };
    if (requiredColumns.some(name => !afterColumns.includes(name)) || !/BETWEEN\s+1\s+AND\s+69/i.test(afterBoardSql) || JSON.stringify(before) !== JSON.stringify(after)) {
      throw new Error(`Post-migration verification failed: ${JSON.stringify({ before, after })}`);
    }
    console.log(JSON.stringify({ result: "verified", after, requiredColumnsPresent: true, boardLimit: 69 }));
  } finally { client.close(); }
}

main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
