import type { Client } from "@libsql/client";

/** One write transaction prevents concurrent initializers from racing ALTER TABLE. */
export async function migrateAdventureSchema(client: Client) {
  const tx = await client.transaction("write");
  try {
    const boardSchema = await tx.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'board_cell_configs'");
    const originalSql = String(boardSchema.rows[0]?.sql ?? "");
    if (/BETWEEN\s+1\s+AND\s+59/i.test(originalSql)) {
      await tx.execute(originalSql.replace(/board_cell_configs/, "board_cell_configs_v70").replace(/BETWEEN\s+1\s+AND\s+59/i, "BETWEEN 1 AND 69"));
      await tx.execute("INSERT INTO board_cell_configs_v70 SELECT * FROM board_cell_configs");
      await tx.execute("DROP TABLE board_cell_configs");
      await tx.execute("ALTER TABLE board_cell_configs_v70 RENAME TO board_cell_configs");
    }
    const columns = await tx.execute("PRAGMA table_info(seasons)");
    const names = new Set(columns.rows.map(row => String(row.name)));
    for (const [name, definition] of [
      ["edition", "TEXT NOT NULL DEFAULT 'savanna'"],
      ["villain_target", "INTEGER NOT NULL DEFAULT 100000"],
      ["villain_defeated_at", "TEXT"],
      ["villain_defeated_by", "TEXT REFERENCES memberships(id)"],
    ]) {
      if (!names.has(name)) await tx.execute(`ALTER TABLE seasons ADD COLUMN ${name} ${definition}`);
    }
    await tx.commit();
  } finally {
    tx.close();
  }
}
