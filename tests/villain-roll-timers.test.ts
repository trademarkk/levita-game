// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client, type InValue, type Transaction } from "@libsql/client";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateAdventureSchema } from "@/lib/adventure-schema";
import { migrateAvatarSchema } from "@/lib/avatar-schema";
import type { Viewer } from "@/lib/types";
import { HttpError } from "@/lib/http";

const db = vi.hoisted(() => ({ client: null as Client | null, failVictory: false, failRestore: false, viewer: null as Viewer | null, queue: Promise.resolve() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  query: (sql: string, args: InValue[] = []) => db.client!.execute({ sql, args }),
  writeTransaction: async (work: (tx: Transaction) => Promise<unknown>) => {
    const run = db.queue.then(async () => {
      const tx = await db.client!.transaction("write");
      const execute = tx.execute.bind(tx);
      tx.execute = statement => {
        if (db.failVictory && typeof statement !== "string" && statement.sql.includes("'villain_defeated'")) throw new Error("audit failure");
        if (db.failRestore && typeof statement !== "string" && statement.sql.includes("'roll_restored','Бросок восстановлен'")) throw new Error("restore audit failure");
        return execute(statement);
      };
      try { const result = await work(tx); await tx.commit(); return result; }
      catch (error) { await tx.rollback(); throw error; }
      finally { tx.close(); }
    });
    db.queue = run.then(() => undefined, () => undefined);
    return run;
  },
}));
vi.mock("@/lib/session", () => ({ requireRole: async (roles: string[]) => {
  if (!db.viewer) throw new HttpError(401, "Нужно войти.");
  if (!roles.includes(db.viewer.role)) throw new HttpError(403, "Недостаточно прав.");
  return db.viewer;
} }));
vi.mock("@/lib/notifications", () => ({ sendGameNotification: vi.fn() }));
import { awardRolls, completeTask, getGameState, performRoll } from "@/lib/game";
import { updateVillain } from "@/lib/adventure";
import { getManagerState } from "@/lib/manager";
import { syncRollCreditTimers } from "@/lib/roll-credit-timers";
import { writeTransaction } from "@/lib/db";
import { ROLL_TTL_MS } from "@/lib/roll-rules";
import { GET as reminders } from "@/app/api/cron/reminders/route";
import { sendDailySavannaDigest } from "@/lib/max-digest";
import { sendGameNotification } from "@/lib/notifications";
import { restoreExpiredRoll } from "@/lib/roll-restoration";
import { POST as restoreEndpoint } from "@/app/api/manager/restore-roll/route";

const NOW = "2026-10-19T12:00:00.123Z";
const HOUR = 3_600_000;
const owner: Viewer = { userId: "uo", membershipId: "owner", roomId: "a", role: "owner", displayName: "Артём", avatarKey: "snape", branch: null };
const player: Viewer = { ...owner, userId: "up", membershipId: "player", role: "player", displayName: "Гермиона" };
let directory: string;
const sql = (query: string, args: InValue[] = []) => db.client!.execute({ sql: query, args });
const clock = (hours: number) => vi.setSystemTime(new Date(Date.parse(NOW) + hours * HOUR));
const credit = async (id: string) => (await sql("SELECT * FROM roll_credits WHERE id=?", [id])).rows[0];
const sync = () => writeTransaction(tx => syncRollCreditTimers(tx, "sa", new Date().toISOString()));
async function addCredit(id: string, remainingHours = 10, member = "player", season = "sa", status = "available") {
  await sql(`INSERT INTO roll_credits(id,season_id,membership_id,reason,source_type,status,awarded_at,expires_at)
    VALUES(?,?,?,?,'manual',?,?,?)`, [id, season, member, id, status, new Date(Date.parse(NOW) - HOUR).toISOString(), new Date(Date.now() + remainingHours * HOUR).toISOString()]);
}
async function addTask() {
  await sql(`INSERT INTO task_assignments(id,season_id,membership_id,cell_number,title_snapshot,description_snapshot,status,assigned_at)
    VALUES('task','sa','player',34,'Задание','Фото с клиентом','pending',?)`, [NOW]);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(NOW));
  vi.stubEnv("CRON_SECRET", "test-cron-secret");
  directory = mkdtempSync(join(tmpdir(), "villain-timers-"));
  db.client = createClient({ url: `file:${join(directory, "test.db")}` }); db.failVictory = false;
  db.failRestore = false; db.viewer = owner; db.queue = Promise.resolve();
  const schema = readFileSync(join(process.cwd(), "src/lib/db.ts"), "utf8").match(/const schemaSql = `([\s\S]*?)`;/)![1];
  await db.client.executeMultiple(schema);
  await migrateAdventureSchema(db.client); await migrateAvatarSchema(db.client);
  await db.client.executeMultiple(`
    INSERT INTO rooms(id,name,slug,created_at) VALUES('a','А','a','2026-01-01'),('b','Б','b','2026-01-01');
    INSERT INTO users VALUES('uo','Артём','snape','hash','salt','2026-01-01'),('up','Гермиона','hermione','hash','salt','2026-01-01'),('ub','Другой','neville','hash','salt','2026-01-01');
    INSERT INTO memberships(id,room_id,user_id,role,joined_at) VALUES('owner','a','uo','owner','2026-01-01'),('player','a','up','player','2026-01-01'),('other','b','ub','owner','2026-01-01');
    INSERT INTO seasons(id,room_id,name,starts_at,ends_at,status,created_at,edition)
      VALUES('sa','a','Сезон','2026-10-01T00:00:00.000Z','2026-12-01T00:00:00.000Z','active','2026-10-01','storybook'),
      ('sb','b','Чужой','2026-10-01T00:00:00.000Z','2026-12-01T00:00:00.000Z','active','2026-10-01','storybook');
    INSERT INTO season_players VALUES('sp','sa','player',32,'2026-01-01'),('so','sa','owner',0,'2026-01-01'),('sbp','sb','other',34,'2026-01-01');
    INSERT INTO board_cell_configs(room_id,cell_number,type,title,description,updated_at) VALUES('a',34,'normal','Своя клетка','Сохранить','2026-01-01');
    INSERT INTO reward_catalog(id,room_id,name,category,value,quantity,created_at) VALUES('gift','a','Свой приз','custom_cell',500,10,'2026-01-01');
    INSERT INTO task_templates(id,room_id,title,description,created_at) VALUES('template','a','Своя задача','Сохранить','2026-01-01');
  `);
});

describe("silent one-time restoration of expired rolls", () => {
  it("preserves the original history, creates a new 72h credit without extra sales or public/chat messages", async () => {
    await addCredit("expired", -10, "player", "sa", "expired");
    await sql("UPDATE roll_credits SET source_type='sale',expired_at=expires_at WHERE id='expired'");
    const original = await credit("expired");
    const protectedTables = ["board_cell_configs", "reward_catalog", "task_templates", "season_players", "seasons"];
    const before = await Promise.all(protectedTables.map(table => sql(`SELECT * FROM ${table} ORDER BY rowid`).then(r => r.rows)));
    const result = await restoreExpiredRoll(owner, "expired");
    expect(result.alreadyRestored).toBe(false);
    expect(await credit("expired")).toEqual(original);
    expect(await credit(result.creditId)).toMatchObject({ status: "available", source_type: "restored", awarded_at: NOW, expires_at: new Date(Date.parse(NOW) + ROLL_TTL_MS).toISOString(), paused_at: null });
    expect((await getGameState(player)).myJourney.totalSales).toBe(1);
    expect((await getGameState(player)).events.some(e => e.type === "roll_restored")).toBe(false);
    const history = (await getManagerState(owner)).expiredCredits;
    expect(history.find(c => c.id === "expired")?.restored_at).toBe(NOW);
    expect(await Promise.all(protectedTables.map(table => sql(`SELECT * FROM ${table} ORDER BY rowid`).then(r => r.rows)))).toEqual(before);
    expect(sendGameNotification).not.toHaveBeenCalled();
  });

  it.each([{ position: 34, task: false }, { position: 20, task: true }, { position: 34, task: true }])("pauses all 72h when restored under a blocker (%j)", async ({ position, task }) => {
    await sql("UPDATE season_players SET position=? WHERE membership_id='player'", [position]);
    if (task) await addTask();
    await addCredit("expired", -5, "player", "sa", "expired");
    const { creditId } = await restoreExpiredRoll(owner, "expired");
    expect(await credit(creditId)).toMatchObject({ paused_at: NOW, paused_remaining_ms: ROLL_TTL_MS, expires_at: null });
    clock(150); await getGameState(player);
    expect((await credit(creditId)).status).toBe("available");
    if (task) await completeTask(owner, "task", "Готово");
    if (position === 34) await updateVillain(owner, "defeat");
    expect((await credit(creditId)).expires_at).toBe(new Date(Date.now() + ROLL_TTL_MS).toISOString());
  });

  it("is idempotent even for concurrent retries and after the compensation expires", async () => {
    await addCredit("expired", -10, "player", "sa", "expired");
    const results = await Promise.all(Array.from({ length: 4 }, () => restoreExpiredRoll(owner, "expired")));
    expect(new Set(results.map(r => r.creditId)).size).toBe(1);
    expect(results.filter(r => !r.alreadyRestored)).toHaveLength(1);
    expect((await sql("SELECT id FROM roll_credits WHERE source_type='restored'")).rows).toHaveLength(1);
    expect((await sql("SELECT id FROM game_events WHERE type='roll_restored'")).rows).toHaveLength(1);
    clock(73); await sync();
    expect((await restoreExpiredRoll(owner, "expired")).alreadyRestored).toBe(true);
    await expect(restoreExpiredRoll(owner, results[0].creditId)).rejects.toMatchObject({ status: 409 });
    expect(sendGameNotification).not.toHaveBeenCalled();
  });

  it("refuses available, used, cancelled and void credits, as well as past or future seasons", async () => {
    for (const status of ["available", "used", "cancelled", "void"]) {
      await addCredit(status, -5, "player", "sa", status);
      await expect(restoreExpiredRoll(owner, status)).rejects.toMatchObject({ status: 409 });
    }
    await addCredit("expired", -5, "player", "sa", "expired");
    for (const status of ["completed", "expired"]) {
      await sql("UPDATE seasons SET status=? WHERE id='sa'", [status]);
      await expect(restoreExpiredRoll(owner, "expired")).rejects.toMatchObject({ status: 409 });
    }
    await sql("UPDATE seasons SET status='active',ends_at=? WHERE id='sa'", [NOW]);
    await expect(restoreExpiredRoll(owner, "expired")).rejects.toMatchObject({ status: 409 });
    await sql("UPDATE seasons SET ends_at='2026-12-01',starts_at='2026-11-01' WHERE id='sa'");
    await expect(restoreExpiredRoll(owner, "expired")).rejects.toMatchObject({ status: 409 });
    expect((await sql("SELECT id FROM roll_credits WHERE source_type='restored'")).rows).toHaveLength(0);
  });

  it("enforces room and active-member isolation, including manager self-awards", async () => {
    await addCredit("expired", -5, "player", "sa", "expired");
    await addCredit("foreign", -5, "other", "sb", "expired");
    await expect(restoreExpiredRoll(owner, "foreign")).rejects.toMatchObject({ status: 404 });
    await expect(restoreExpiredRoll(owner, "missing")).rejects.toMatchObject({ status: 404 });
    await expect(restoreExpiredRoll(player, "expired")).rejects.toMatchObject({ status: 403 });
    await sql("UPDATE memberships SET is_active=0 WHERE id='player'");
    await expect(restoreExpiredRoll(owner, "expired")).rejects.toMatchObject({ status: 409 });
    await sql("UPDATE memberships SET is_active=1,role='observer' WHERE id='player'");
    await expect(restoreExpiredRoll(owner, "expired")).rejects.toMatchObject({ status: 409 });
    await sql("UPDATE memberships SET role='player' WHERE id='player'");
    await sql("DELETE FROM season_players WHERE membership_id='player'");
    await expect(restoreExpiredRoll(owner, "expired")).rejects.toMatchObject({ status: 409 });
    await addCredit("self", -5, "owner", "sa", "expired");
    await sql("UPDATE memberships SET role='manager' WHERE id='owner'");
    await expect(restoreExpiredRoll({ ...owner, role: "manager" }, "self")).rejects.toMatchObject({ status: 403 });
    await sql("UPDATE memberships SET is_active=0 WHERE id='owner'");
    await expect(restoreExpiredRoll(owner, "self")).rejects.toMatchObject({ status: 403 });
  });

  it("allows a manager to restore another participant's credit", async () => {
    await sql("UPDATE memberships SET role='manager' WHERE id='owner'");
    await addCredit("expired", -5, "player", "sa", "expired");
    expect((await restoreExpiredRoll({ ...owner, role: "manager" }, "expired")).ok).toBe(true);
    expect(sendGameNotification).not.toHaveBeenCalled();
  });

  it("rolls compensation and audit back together when an audit write fails", async () => {
    await addCredit("expired", -5, "player", "sa", "expired");
    const before = (await sql("SELECT * FROM roll_credits")).rows;
    db.failRestore = true;
    await expect(restoreExpiredRoll(owner, "expired")).rejects.toThrow("restore audit failure");
    expect((await sql("SELECT * FROM roll_credits")).rows).toEqual(before);
    expect((await sql("SELECT id FROM game_events WHERE type='roll_restored'")).rows).toHaveLength(0);
    expect(sendGameNotification).not.toHaveBeenCalled();
  });

  it("authorizes, validates and silently executes the restore API", async () => {
    const id = "03c97ec6-b8ef-488b-82be-de4d198065bd";
    await addCredit(id, -5, "player", "sa", "expired");
    const request = (body = JSON.stringify({ creditId: id }), origin?: string) => new Request("http://localhost/api/manager/restore-roll", { method: "POST", headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body });
    db.viewer = null; expect((await restoreEndpoint(request())).status).toBe(401);
    db.viewer = player; expect((await restoreEndpoint(request())).status).toBe(403);
    db.viewer = owner;
    expect((await restoreEndpoint(request(undefined, "https://foreign.example"))).status).toBe(403);
    expect((await restoreEndpoint(request("bad json"))).status).toBe(400);
    expect((await restoreEndpoint(request(JSON.stringify({ creditId: "not-a-uuid" })))).status).toBe(400);
    const response = await restoreEndpoint(request()); expect(response.status).toBe(200);
    expect((await response.json()).alreadyRestored).toBe(false);
    expect((await (await restoreEndpoint(request())).json()).alreadyRestored).toBe(true);
    expect(sendGameNotification).not.toHaveBeenCalled();
  });
});
afterEach(() => {
  db.client?.close(); db.client = null; vi.useRealTimers(); vi.unstubAllEnvs(); vi.clearAllMocks();
  if (directory.startsWith(join(tmpdir(), "villain-timers-"))) {
    try { rmSync(directory, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EBUSY") throw error; }
  }
});

describe("villain barrier shares the roll-credit clock with tasks", () => {
  it("freezes the exact remaining time on landing, keeps new credits for 72h and survives days of polling", async () => {
    await addCredit("move", 5); await addCredit("saved", 17); await addCredit("too-late", -1);
    const outcome = await performRoll(player, 6);
    expect(outcome.finalPosition).toBe(34);
    expect((await credit("move")).status).toBe("used");
    expect(await credit("saved")).toMatchObject({ expires_at: null, paused_at: NOW, paused_remaining_ms: 17 * HOUR });
    expect((await credit("too-late")).status).toBe("expired");
    clock(96);
    const state = await getGameState(player);
    expect(state.myJourney.activeRolls).toEqual([expect.objectContaining({ id: "saved", paused: true, remainingMs: 17 * HOUR })]);
    await awardRolls(owner, ["player"], "Новая продажа");
    const fresh = (await sql("SELECT * FROM roll_credits WHERE reason='Новая продажа'")).rows[0];
    expect(fresh).toMatchObject({ status: "available", expires_at: null, paused_remaining_ms: ROLL_TTL_MS });
    clock(200); await getGameState(owner);
    expect(await credit("saved")).toMatchObject({ status: "available", paused_at: NOW, paused_remaining_ms: 17 * HOUR });
    await expect(performRoll(player, 6)).rejects.toMatchObject({ status: 409 });
  });

  it("resumes exact milliseconds for everyone in the room and duplicate victory never extends time", async () => {
    await sql("UPDATE season_players SET position=34 WHERE season_id='sa'");
    await addCredit("saved", 10); await addCredit("owner-saved", 20, "owner"); await addCredit("foreign", 6, "other", "sb");
    await sync(); clock(120);
    await updateVillain(owner, "defeat");
    expect(await credit("saved")).toMatchObject({ paused_at: null, paused_remaining_ms: null, expires_at: new Date(Date.now() + 10 * HOUR).toISOString() });
    expect((await credit("owner-saved")).expires_at).toBe(new Date(Date.now() + 20 * HOUR).toISOString());
    const before = await credit("saved"); clock(122);
    expect((await updateVillain(owner, "defeat")).changed).toBe(false);
    expect(await credit("saved")).toEqual(before);
    expect((await credit("foreign")).paused_at).toBeNull();
    expect((await sql("SELECT villain_defeated_at FROM seasons WHERE id='sb'")).rows[0].villain_defeated_at).toBeNull();
    await sql("UPDATE board_cell_configs SET cell_number=36 WHERE room_id='a'");
    expect((await performRoll(player, 2)).finalPosition).toBe(36);
  });

  it.each(["task-first", "villain-first"])("waits until BOTH blockers are resolved (%s)", async order => {
    await sql("UPDATE season_players SET position=34 WHERE membership_id='player'");
    await addCredit("saved", 9); await addTask(); await sync(); clock(100);
    if (order === "task-first") await completeTask(owner, "task", "Готово");
    else await updateVillain(owner, "defeat");
    expect(await credit("saved")).toMatchObject({ expires_at: null, paused_at: NOW, paused_remaining_ms: 9 * HOUR });
    await awardRolls(owner, ["player"], "Во время блокировки");
    expect((await sql("SELECT paused_remaining_ms FROM roll_credits WHERE reason='Во время блокировки'")).rows[0].paused_remaining_ms).toBe(ROLL_TTL_MS);
    clock(130);
    if (order === "task-first") await updateVillain(owner, "defeat");
    else await completeTask(owner, "task", "Готово");
    expect((await credit("saved")).expires_at).toBe(new Date(Date.now() + 9 * HOUR).toISOString());
    expect((await sql("SELECT expires_at FROM roll_credits WHERE reason='Во время блокировки'")).rows[0].expires_at).toBe(new Date(Date.now() + ROLL_TTL_MS).toISOString());
  });

  it("leaves clocks before 34 running, expires them at the deadline and never resurrects old terminal credits", async () => {
    await addCredit("deadline", 1); await addCredit("expired", -5, "player", "sa", "expired");
    for (const status of ["used", "cancelled", "void"]) await addCredit(status, -5, "player", "sa", status);
    const before = await credit("deadline"); await sync(); expect(await credit("deadline")).toEqual(before);
    clock(1); await sync(); expect((await credit("deadline")).status).toBe("expired");
    await sql("UPDATE season_players SET position=34 WHERE membership_id='player'");
    await updateVillain(owner, "defeat");
    for (const status of ["expired", "used", "cancelled", "void"]) expect((await credit(status)).status).toBe(status);
    await awardRolls(owner, ["player"], "После победы");
    expect((await sql("SELECT paused_at,expires_at FROM roll_credits WHERE reason='После победы'")).rows[0])
      .toMatchObject({ paused_at: null, expires_at: new Date(Date.now() + ROLL_TTL_MS).toISOString() });
  });

  it("freezes an extra roll awarded by cell 34 and ordinary task clocks still work away from the barrier", async () => {
    await sql("UPDATE board_cell_configs SET type='accelerate',effect='extra_roll',move_value=NULL WHERE room_id='a' AND cell_number=34");
    await addCredit("move", 3); await performRoll(player, 2);
    expect((await sql("SELECT * FROM roll_credits WHERE source_type='board'")).rows[0]).toMatchObject({ paused_at: NOW, paused_remaining_ms: ROLL_TTL_MS, expires_at: null });
    await sql("UPDATE season_players SET position=20 WHERE membership_id='player'");
    await addTask(); clock(10); await completeTask(owner, "task", "Готово");
    expect((await sql("SELECT * FROM roll_credits WHERE source_type='board'")).rows[0].expires_at).toBe(new Date(Date.now() + ROLL_TTL_MS).toISOString());
  });

  it("protects an existing waiting player on first manager load without changing their custom map or catalog", async () => {
    await sql("UPDATE season_players SET position=34 WHERE membership_id='player'");
    await addCredit("saved", 5);
    const tables = ["board_cell_configs", "reward_catalog", "task_templates"];
    const before = await Promise.all(tables.map(table => sql(`SELECT * FROM ${table} ORDER BY rowid`).then(r => r.rows)));
    await getManagerState(owner); clock(100); await getGameState(player);
    expect(await credit("saved")).toMatchObject({ status: "available", paused_at: NOW, paused_remaining_ms: 5 * HOUR });
    expect(await Promise.all(tables.map(table => sql(`SELECT * FROM ${table} ORDER BY rowid`).then(r => r.rows)))).toEqual(before);
  });

  it("exposes only expired rolls of this season and room, including removed players", async () => {
    await addCredit("late", -3); await addCredit("used", -5, "player", "sa", "used");
    await addCredit("foreign", -2, "other", "sb", "expired");
    await sql("INSERT INTO seasons(id,room_id,name,starts_at,ends_at,status,created_at) VALUES('old','a','Старый','2020-01-01','2020-02-01','completed','2020-01-01')");
    await addCredit("old", -6, "player", "old", "expired");
    let state = await getManagerState(owner);
    expect(state.expiredCredits).toEqual([expect.objectContaining({ id: "late", membership_id: "player", reason: "late", expired_at: new Date(Date.parse(NOW) - 3 * HOUR).toISOString() })]);
    await sql("UPDATE memberships SET is_active=0 WHERE id='player'");
    state = await getManagerState(owner);
    expect(state.expiredCredits.map(r => r.id)).toEqual(["late"]);
  });

  it("rolls back timer resumes and victory together if writing the audit fails", async () => {
    await sql("UPDATE season_players SET position=34 WHERE membership_id='player'");
    await addCredit("saved", 12); await sync(); const before = await credit("saved");
    clock(100); db.failVictory = true;
    await expect(updateVillain(owner, "defeat")).rejects.toThrow("audit failure");
    expect(await credit("saved")).toEqual(before);
    expect((await sql("SELECT villain_defeated_at FROM seasons WHERE id='sa'")).rows[0].villain_defeated_at).toBeNull();
  });

  it("does not send expiry reminders or include paused barrier credits in daily expiry totals", async () => {
    await sql("UPDATE season_players SET position=34 WHERE membership_id='player'");
    await addCredit("saved", 2);
    const response = await reminders(new Request("http://localhost/api/cron/reminders", { headers: { authorization: "Bearer test-cron-secret" } }));
    expect(response.status).toBe(200); expect((await response.json()).processed).toBe(0);
    expect(sendGameNotification).not.toHaveBeenCalled();
    await sendDailySavannaDigest(new Date(), { force: true });
    expect(vi.mocked(sendGameNotification).mock.calls.every(call => !call[1].includes("истекает бросков"))).toBe(true);
    expect((await credit("saved")).paused_at).toBe(NOW);
  });

  it("does not prolong the season: expired seasons still void their frozen credits", async () => {
    await sql("UPDATE season_players SET position=34 WHERE membership_id='player'");
    await addCredit("saved", 10); await sync();
    await sql("UPDATE seasons SET ends_at=? WHERE id='sa'", [NOW]);
    expect((await getGameState(player)).season.status).toBe("expired");
    expect((await credit("saved")).status).toBe("void");
  });
});
