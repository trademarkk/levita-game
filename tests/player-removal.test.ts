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

const state = vi.hoisted(() => ({ client: null as Client | null, viewer: null as Viewer | null, failAudit: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  query: (sql: string, args: InValue[] = []) => state.client!.execute({ sql, args }),
  writeTransaction: async (work: (tx: Transaction) => Promise<unknown>) => {
    const tx = await state.client!.transaction("write");
    const realExecute = tx.execute.bind(tx);
    tx.execute = async (statement) => {
      if (state.failAudit && typeof statement !== "string" && statement.sql.includes("'player_removed'")) throw new Error("test audit failure");
      return realExecute(statement);
    };
    try { const result = await work(tx); await tx.commit(); return result; }
    catch (error) { await tx.rollback(); throw error; }
    finally { tx.close(); }
  },
}));
vi.mock("@/lib/session", () => ({ requireRole: async (roles: string[]) => {
  if (!state.viewer) throw new HttpError(401, "Нужно войти.");
  if (!roles.includes(state.viewer.role)) throw new HttpError(403, "Недостаточно прав.");
  return state.viewer;
} }));
vi.mock("@/lib/notifications", () => ({ sendGameNotification: vi.fn() }));
import { removeRoomPlayer } from "@/lib/rooms";
import { getManagerState } from "@/lib/manager";
import { completeTask, getGameState, performRoll } from "@/lib/game";
import { DELETE } from "@/app/api/manager/player/route";

const owner: Viewer = { userId: "owner-user", membershipId: "owner", roomId: "a", displayName: "Артём", avatarKey: "snape", branch: null, role: "owner" };
const player: Viewer = { ...owner, userId: "player-user", membershipId: "player", role: "player", displayName: "Гермиона" };
let directory: string;
beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "player-removal-"));
  state.client = createClient({ url: `file:${join(directory, "test.db")}` });
  state.viewer = owner; state.failAudit = false;
  const schema = readFileSync(join(process.cwd(), "src/lib/db.ts"), "utf8").match(/const schemaSql = `([\s\S]*?)`;/)![1];
  await state.client.executeMultiple(schema);
  await migrateAdventureSchema(state.client); await migrateAvatarSchema(state.client);
  await state.client.executeMultiple(`
    INSERT INTO rooms(id,name,slug,created_at) VALUES('a','Комната А','room-a','2026-01-01'),('b','Комната Б','room-b','2026-01-01');
    INSERT INTO users VALUES('owner-user','Артём','snape','hash','salt','today'),('player-user','Гермиона','hermione','hash','salt','today'),('other-user','Ирина','neville','hash','salt','today');
    INSERT INTO memberships(id,room_id,user_id,role,joined_at) VALUES('owner','a','owner-user','owner','today'),('player','a','player-user','player','today'),('other','b','other-user','player','today'),('same-user-other-room','b','player-user','player','today');
    INSERT INTO seasons(id,room_id,name,starts_at,ends_at,status,created_at,edition) VALUES('sa','a','Сезон','2020-01-01','2099-01-01','active','today','storybook'),('sb','b','Другой','2020-01-01','2099-01-01','active','today','storybook');
    INSERT INTO season_players VALUES('sp1','sa','player',20,'today'),('sp2','sa','owner',0,'today'),('sp3','sb','other',5,'today');
    INSERT INTO sessions(id,user_id,membership_id,token_hash,expires_at,created_at) VALUES('session1','player-user','player','t1','2099-01-01','today'),('session2','player-user','same-user-other-room','t2','2099-01-01','today');
    INSERT INTO roll_credits(id,season_id,membership_id,reason,status,awarded_at,expires_at) VALUES('available','sa','player','Продажа','available','today','2099-01-01'),('used','sa','player','Продажа','used','today','2099-01-01'),('foreign','sb','other','Продажа','available','today','2099-01-01');
    INSERT INTO reward_catalog(id,room_id,name,category,value,quantity,created_at) VALUES('gift','a','Сертификат 500 ₽','custom_cell',500,10,'today');
    INSERT INTO reward_grants(id,season_id,membership_id,catalog_id,cell_number,name_snapshot,value,status,granted_at) VALUES('grant','sa','player','gift',10,'Сертификат 500 ₽',500,'pending','today');
    INSERT INTO task_templates(id,room_id,title,description,created_at) VALUES('template','a','Моё задание','Описание','today');
    INSERT INTO task_assignments(id,season_id,membership_id,template_id,cell_number,title_snapshot,description_snapshot,status,assigned_at) VALUES('task','sa','player','template',20,'Моё задание','Описание','pending','today');
    INSERT INTO board_cell_configs(room_id,cell_number,type,title,description,reward_catalog_id,updated_by_membership_id,updated_at) VALUES('a',10,'treasure','Мой приз','Настроено сегодня','gift','owner','today'),('a',31,'trap','Мой отзыв','Мои правила',NULL,'player','today'),('b',20,'surprise','Чужой факт','Не менять',NULL,'other','today');
    INSERT INTO player_achievements(id,season_id,membership_id,achievement_key,unlocked_at) VALUES('achievement','sa','player','first-step','today');
  `);
});
afterEach(() => {
  state.client?.close(); state.client = null; vi.restoreAllMocks();
  try { rmSync(directory, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "EBUSY") throw error; }
});
async function rows(table: string) { return (await state.client!.execute(`SELECT * FROM ${table} ORDER BY rowid`)).rows; }
const request = (id = "player", origin?: string) => new Request("http://localhost/api/manager/player", { method: "DELETE", headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body: JSON.stringify({ membershipId: id }) });

describe("safe room player removal", () => {
  it("preserves every cell, prize, template, season and historical record byte-for-byte", async () => {
    const tables = ["board_cell_configs", "reward_catalog", "task_templates", "seasons", "season_players", "reward_grants", "task_assignments", "player_achievements", "users"];
    const before = await Promise.all(tables.map(rows));
    await removeRoomPlayer(owner, "player");
    expect(await Promise.all(tables.map(rows))).toEqual(before);
    expect((await rows("memberships")).find(row => row.id === "player")?.is_active).toBe(0);
    const credits = await rows("roll_credits");
    expect(credits.find(row => row.id === "available")?.status).toBe("cancelled");
    expect(credits.find(row => row.id === "used")?.status).toBe("used");
    expect(credits.find(row => row.id === "foreign")?.status).toBe("available");
    const sessions = await rows("sessions");
    expect(sessions.find(row => row.id === "session1")?.revoked_at).toBeTruthy();
    expect(sessions.find(row => row.id === "session2")?.revoked_at).toBeNull();
    expect((await rows("memberships")).find(row => row.id === "same-user-other-room")?.is_active).toBe(1);
  });
  it("hides removed players, credits and pending tasks, but retains owed gifts", async () => {
    await removeRoomPlayer(owner, "player");
    const manager = await getManagerState(owner);
    expect(manager.members.map(m => m.membership_id)).not.toContain("player");
    expect(manager.tasks).toHaveLength(0); expect(manager.credits).toHaveLength(0);
    expect(manager.rewards.map(r => r.id)).toContain("grant");
    expect((await getGameState(owner)).players.map(p => p.membershipId)).not.toContain("player");
    await expect(performRoll(player, 1)).rejects.toMatchObject({ status: 403 });
    await expect(completeTask(owner, "task", "Проверено")).rejects.toMatchObject({ status: 404 });
  });
  it("refuses cross-room deletion and all privileged memberships", async () => {
    const before = await rows("memberships");
    await expect(removeRoomPlayer(owner, "other")).rejects.toMatchObject({ status: 404 });
    await expect(removeRoomPlayer(owner, "owner")).rejects.toMatchObject({ status: 400 });
    for (const role of ["manager", "observer"]) {
      await state.client!.execute({ sql: "UPDATE memberships SET role=? WHERE id='player'", args: [role] });
      await expect(removeRoomPlayer(owner, "player")).rejects.toMatchObject({ status: 400 });
    }
    await state.client!.execute("UPDATE memberships SET role='player' WHERE id='player'");
    await expect(removeRoomPlayer(player, "player")).rejects.toMatchObject({ status: 403 });
    await expect(removeRoomPlayer({ ...owner, membershipId: "missing" }, "player")).rejects.toMatchObject({ status: 403 });
    expect(await rows("memberships")).toEqual(before);
  });
  it("is retry-safe and writes a single audit event", async () => {
    await removeRoomPlayer(owner, "player");
    expect((await removeRoomPlayer(owner, "player")).alreadyRemoved).toBe(true);
    expect((await rows("game_events")).filter(e => e.type === "player_removed")).toHaveLength(1);
  });
  it("allows an active manager to remove a player", async () => {
    await state.client!.execute("UPDATE memberships SET role='manager' WHERE id='owner'");
    expect((await removeRoomPlayer({ ...owner, role: "manager" }, "player")).ok).toBe(true);
  });
  it("rolls back access, sessions and credits together if any write fails", async () => {
    const before = await Promise.all(["memberships", "sessions", "roll_credits", "board_cell_configs"].map(rows));
    state.failAudit = true;
    await expect(removeRoomPlayer(owner, "player")).rejects.toThrow("test audit failure");
    expect(await Promise.all(["memberships", "sessions", "roll_credits", "board_cell_configs"].map(rows))).toEqual(before);
  });
  it("authorizes the DELETE endpoint and validates the request", async () => {
    state.viewer = null; expect((await DELETE(request())).status).toBe(401);
    state.viewer = player; expect((await DELETE(request())).status).toBe(403);
    state.viewer = owner;
    expect((await DELETE(request("player", "https://foreign.example"))).status).toBe(403);
    expect((await DELETE(new Request("http://localhost/api/manager/player", { method: "DELETE", body: "bad" }))).status).toBe(400);
    expect((await DELETE(request(""))).status).toBe(400);
    expect((await DELETE(request("other"))).status).toBe(404);
    expect((await DELETE(request())).status).toBe(200);
  });
});
