import type { Client } from "@libsql/client";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { backupValue } from "@/lib/backup-values";
import { WINTER_EDITION, WINTER_TITLE } from "@/lib/winter-theme";
import { surpriseStories } from "@/lib/board";
import { winterCopy } from "@/lib/winter-copy";

const oldStories = [
  "Луна не светит сама: мы видим солнечный свет, отражённый её поверхностью.",
  "У осьминога три сердца. Два направляют кровь к жабрам, а третье — к остальному телу.",
  "Кораллы — животные, а не растения. Рифы создаются колониями крошечных коралловых полипов.",
  "Снежинки формируются из кристаллов льда. Их шестилучевая симметрия связана со строением кристалла.",
  "Киты дышат воздухом: чтобы сделать вдох, им нужно подниматься к поверхности воды.",
  "Пустыня — не обязательно жаркое место. Антарктида тоже пустыня: там выпадает очень мало осадков.",
];

export async function winterReleaseRooms(client: Client) {
  return (await client.execute({
    sql: `SELECT r.id, r.name, r.slug FROM rooms r WHERE EXISTS
      (SELECT 1 FROM seasons s WHERE s.room_id=r.id AND s.edition<>?)
      AND NOT EXISTS (SELECT 1 FROM seasons s WHERE s.room_id=r.id AND s.edition=?)`,
    args: [WINTER_EDITION, WINTER_EDITION],
  })).rows;
}

/** Explicit, transactional, repeatable release. Never called by application startup. */
export async function applyWinterRelease(client: Client, backupDirectory: string) {
  const tx = await client.transaction("write");
  try {
    const rooms = (await tx.execute({
      sql: `SELECT r.id, r.name FROM rooms r WHERE EXISTS
        (SELECT 1 FROM seasons s WHERE s.room_id=r.id AND s.edition<>?)
        AND NOT EXISTS (SELECT 1 FROM seasons s WHERE s.room_id=r.id AND s.edition=?)`,
      args: [WINTER_EDITION, WINTER_EDITION],
    })).rows;
    if (!rooms.length) { await tx.rollback(); return { changed: 0, backup: null }; }

    // Include all tables, schema, images, room settings and old records before the first write.
    const schema = await tx.execute("SELECT name, type, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'");
    const tables: Record<string, unknown> = {};
    for (const table of schema.rows.filter(row => row.type === "table")) {
      const name = String(table.name).replaceAll('"', '""');
      tables[String(table.name)] = (await tx.execute(`SELECT * FROM "${name}"`)).rows;
    }
    mkdirSync(backupDirectory, { recursive: true });
    const backup = join(backupDirectory, `winter-release-${Date.now()}-${randomUUID()}.json`);
    writeFileSync(backup, JSON.stringify({ version: 1, schema: schema.rows, tables }, (_key, value) => backupValue(value), 2), { flag: "wx" });

    const now = new Date().toISOString();
    for (const room of rooms) {
      const roomId = String(room.id);
      const previous = (await tx.execute({ sql: "SELECT * FROM seasons WHERE room_id=? ORDER BY created_at DESC LIMIT 1", args: [roomId] })).rows[0];
      const seasonId = randomUUID();
      const endsAt = String(previous.ends_at) > now ? String(previous.ends_at) : new Date(Date.now() + 45 * 86400000).toISOString();
      await tx.execute({ sql: "UPDATE roll_credits SET status='void' WHERE status='available' AND season_id IN (SELECT id FROM seasons WHERE room_id=?)", args: [roomId] });
      await tx.execute({ sql: "UPDATE seasons SET status='completed', completed_at=COALESCE(completed_at,?) WHERE room_id=? AND status='active'", args: [now, roomId] });
      await tx.execute({ sql: "UPDATE sessions SET revoked_at=? WHERE membership_id IN (SELECT id FROM memberships WHERE room_id=? AND role IN ('player','observer')) AND revoked_at IS NULL", args: [now, roomId] });
      await tx.execute({ sql: "UPDATE memberships SET is_active=0 WHERE room_id=? AND role IN ('player','observer')", args: [roomId] });
      await tx.execute({ sql: "UPDATE invitations SET expires_at=? WHERE room_id=? AND assigned_membership_id IS NULL", args: [now, roomId] });
      await tx.execute({
        sql: `INSERT INTO seasons (id,room_id,name,starts_at,ends_at,status,final_prize,gift_budget,created_at,edition,villain_target)
          VALUES (?,?,?,?,?,'active',?,?,?,?,?)`,
        args: [seasonId, roomId, WINTER_TITLE, now, endsAt, String(previous.final_prize || "10 000 ₽"), Number(previous.gift_budget ?? 10000), now, WINTER_EDITION, Number(previous.villain_target || 100000)],
      });
      const managers = (await tx.execute({ sql: "SELECT id FROM memberships WHERE room_id=? AND is_active=1 AND role IN ('owner','manager')", args: [roomId] })).rows;
      for (const manager of managers) await tx.execute({ sql: "INSERT INTO season_players (id,season_id,membership_id,position,joined_at) VALUES (?,?,?,0,?)", args: [randomUUID(), seasonId, String(manager.id), now] });
      // Only standard old stories are replaced. Custom tasks, rewards, amounts and cell roles survive.
      for (let index = 0; index < oldStories.length; index++) await tx.execute({
        sql: "UPDATE board_cell_configs SET description=?,updated_at=? WHERE room_id=? AND type='surprise' AND description=?",
        args: [surpriseStories[index], now, roomId, oldStories[index]],
      });
      // These are room-owned templates, not historical task/reward/event snapshots.
      const contentColumns = [
        ["board_cell_configs", ["title", "description"]],
        ["task_templates", ["title", "description"]],
        ["reward_catalog", ["name"]],
      ] as const;
      for (const [table, columns] of contentColumns) {
        const present = new Set((await tx.execute(`PRAGMA table_info(${table})`)).rows.map(column => String(column.name)));
        for (const column of columns.filter(column => present.has(column))) {
          const rows = (await tx.execute({ sql: `SELECT DISTINCT ${column} AS text FROM ${table} WHERE room_id=? AND ${column} IS NOT NULL`, args: [roomId] })).rows;
          for (const row of rows) {
            const before = String(row.text);
            const after = winterCopy(before);
            if (before !== after) await tx.execute({ sql: `UPDATE ${table} SET ${column}=? WHERE room_id=? AND ${column}=?`, args: [after, roomId, before] });
          }
        }
      }
      if (["Через тернии к звёздам: Путь великих", "Золотая Саванна: Путь к Вершине"].includes(String(room.name))) {
        await tx.execute({ sql: "UPDATE rooms SET name=? WHERE id=?", args: [WINTER_TITLE, roomId] });
      } else if (winterCopy(String(room.name)) !== String(room.name)) {
        await tx.execute({ sql: "UPDATE rooms SET name=? WHERE id=?", args: [winterCopy(String(room.name)), roomId] });
      }
      await tx.execute({ sql: "INSERT INTO game_events (id,room_id,season_id,type,title,body,created_at) VALUES (?,?,?,'season_started',?,?,?)", args: [randomUUID(), roomId, seasonId, "Открыта зимняя книга Хогвартса", "Прежняя игра сохранена в архиве. Новое путешествие в Хогвартс начинается с клетки 0.", now] });
    }
    await tx.commit();
    return { changed: rooms.length, backup };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally { tx.close(); }
}
