// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client, type Transaction, type InValue } from "@libsql/client";
import sharp from "sharp";
import type { Viewer } from "@/lib/types";
import { migrateAvatarSchema } from "@/lib/avatar-schema";
import { hashPin, verifyPin } from "@/lib/crypto";
import { HttpError } from "@/lib/http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const state = vi.hoisted(() => ({ client: null as Client | null, viewer: null as Viewer | null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  query: (sql: string, args: InValue[] = []) => state.client!.execute({ sql, args }),
  writeTransaction: async (work: (tx: Transaction) => Promise<unknown>) => {
    const tx = await state.client!.transaction("write");
    try { const result = await work(tx); await tx.commit(); return result; }
    catch (error) { await tx.rollback(); throw error; }
    finally { tx.close(); }
  },
}));
vi.mock("@/lib/session", () => ({
  requireViewer: async () => { if (!state.viewer) throw new HttpError(401, "Нужно войти в игру."); return state.viewer; },
  requireRole: async (roles: string[]) => {
    if (!state.viewer) throw new HttpError(401, "Нужно войти в игру.");
    if (!roles.includes(state.viewer.role)) throw new HttpError(403, "Недостаточно прав.");
    return state.viewer;
  },
}));
import { createRoomPlayerWithAvatar } from "@/lib/rooms";
import { GET } from "@/app/api/avatars/[id]/route";
import { POST } from "@/app/api/manager/player/route";

const owner: Viewer = { userId: "owner-user", membershipId: "owner-member", roomId: "a", displayName: "Артём", avatarKey: "snape", role: "owner", branch: null };
let image: { content: Buffer; sha256: string };
let testDirectory: string;

beforeEach(async () => {
  testDirectory = mkdtempSync(join(tmpdir(), "game-avatar-test-"));
  state.client = createClient({ url: `file:${join(testDirectory, "test.db")}` });
  state.viewer = { ...owner };
  const pin = await hashPin("1111");
  await state.client.executeMultiple(`PRAGMA foreign_keys=ON;
    CREATE TABLE rooms(id TEXT PRIMARY KEY,name TEXT,slug TEXT,max_players INTEGER);
    CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT,avatar_key TEXT,pin_hash TEXT,pin_salt TEXT,created_at TEXT);
    CREATE TABLE memberships(id TEXT PRIMARY KEY,room_id TEXT REFERENCES rooms(id) ON DELETE CASCADE,user_id TEXT REFERENCES users(id),role TEXT,branch TEXT,joined_at TEXT,is_active INTEGER DEFAULT 1);
    CREATE TABLE seasons(id TEXT PRIMARY KEY,room_id TEXT,status TEXT);
    CREATE TABLE season_players(id TEXT PRIMARY KEY,season_id TEXT,membership_id TEXT,position INTEGER,joined_at TEXT);
    CREATE TABLE invitations(id TEXT,room_id TEXT,pin_hash TEXT,pin_salt TEXT,assigned_membership_id TEXT,expires_at TEXT);
    CREATE TABLE game_events(id TEXT PRIMARY KEY,room_id TEXT,season_id TEXT,membership_id TEXT,actor_membership_id TEXT,type TEXT,title TEXT,body TEXT,created_at TEXT);
    INSERT INTO rooms VALUES('a','Комната А','room-a',20),('b','Комната Б','room-b',20);
    INSERT INTO seasons VALUES('season-a','a','active');`);
  await state.client.execute({ sql: "INSERT INTO users VALUES('owner-user','Артём','snape',?,?,?)", args: [pin.hash, pin.salt, new Date().toISOString()] });
  await state.client.execute("INSERT INTO memberships VALUES('owner-member','a','owner-user','owner',NULL,'today',1)");
  await migrateAvatarSchema(state.client);
  const content = await sharp({ create: { width: 512, height: 512, channels: 3, background: "gold" } }).webp().toBuffer();
  image = { content, sha256: "image-hash" };
});
afterEach(() => {
  state.client?.close(); state.client = null; vi.restoreAllMocks();
  try { rmSync(testDirectory, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "EBUSY") throw error; }
});

async function imageId(membershipId: string) {
  return String((await state.client!.execute({ sql: "SELECT avatar_image_id FROM memberships WHERE id=?", args: [membershipId] })).rows[0].avatar_image_id);
}
const read = (id: string, etag?: string) => GET(new Request(`http://localhost/api/avatars/${id}`, { headers: etag ? { "if-none-match": etag } : {} }), { params: Promise.resolve({ id }) });

describe("room avatars and player creation", () => {
  it("migrates repeatedly without changing existing accounts", async () => {
    await migrateAvatarSchema(state.client!);
    const row = (await state.client!.execute("SELECT u.avatar_key,m.avatar_image_id FROM users u JOIN memberships m ON m.user_id=u.id")).rows[0];
    expect(row.avatar_key).toBe("snape"); expect(row.avatar_image_id).toBeNull();
  });
  it("stores the custom avatar atomically, creates PIN and starts at cell zero", async () => {
    const player = await createRoomPlayerWithAvatar(owner, { displayName: "Гермиона К.", avatarKey: "custom" }, image);
    const stored = await state.client!.execute({ sql: `SELECT ai.content,ai.room_id,u.pin_hash,u.pin_salt,sp.position FROM memberships m JOIN users u ON u.id=m.user_id
      JOIN avatar_images ai ON ai.id=m.avatar_image_id JOIN season_players sp ON sp.membership_id=m.id WHERE m.id=?`, args: [player.membershipId] });
    expect(stored.rows[0].room_id).toBe("a"); expect(stored.rows[0].position).toBe(0);
    expect(Buffer.from(stored.rows[0].content as ArrayBuffer)).toEqual(image.content);
    expect(await verifyPin(player.pin, String(stored.rows[0].pin_hash), String(stored.rows[0].pin_salt))).toBe(true);
    const response = await read(await imageId(player.membershipId));
    expect(response.status).toBe(200); expect(Buffer.from(await response.arrayBuffer())).toEqual(image.content);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect((await read(await imageId(player.membershipId), '"image-hash"')).status).toBe(304);
  });
  it("allows multiple custom portraits while keeping built-in heroes unique", async () => {
    await createRoomPlayerWithAvatar(owner, { displayName: "Первый", avatarKey: "custom" }, image);
    await createRoomPlayerWithAvatar(owner, { displayName: "Второй", avatarKey: "custom" }, image);
    await createRoomPlayerWithAvatar(owner, { displayName: "Третий", avatarKey: "neville" });
    await expect(createRoomPlayerWithAvatar(owner, { displayName: "Четвёртый", avatarKey: "neville" })).rejects.toThrow("уже выбран");
    await expect(createRoomPlayerWithAvatar(owner, { displayName: "Пятый", avatarKey: "custom" })).rejects.toThrow("доступного");
    expect((await state.client!.execute("SELECT * FROM avatar_images")).rows).toHaveLength(2);
  });
  it("denies foreign-room access even with the correct ETag and denies logged-out reads", async () => {
    const player = await createRoomPlayerWithAvatar(owner, { displayName: "Гермиона", avatarKey: "custom" }, image);
    const id = await imageId(player.membershipId);
    state.viewer = { ...owner, roomId: "b" };
    expect((await read(id, '"image-hash"')).status).toBe(404);
    state.viewer = null; expect((await read(id)).status).toBe(401);
    await expect(state.client!.execute({ sql: "INSERT INTO memberships(id,room_id,user_id,role,avatar_image_id) VALUES('foreign','b','owner-user','player',?)", args: [id] })).rejects.toThrow("different room");
  });
  it("rolls back both image and player when a later step fails", async () => {
    await state.client!.execute("CREATE TRIGGER fail_event BEFORE INSERT ON game_events BEGIN SELECT RAISE(ABORT,'test failure'); END");
    await expect(createRoomPlayerWithAvatar(owner, { displayName: "Гермиона", avatarKey: "custom" }, image)).rejects.toThrow("test failure");
    expect((await state.client!.execute("SELECT * FROM avatar_images")).rows).toHaveLength(0);
    expect((await state.client!.execute("SELECT * FROM users")).rows).toHaveLength(1);
  });
  it("cleans up images when a membership or its room is deleted", async () => {
    const player = await createRoomPlayerWithAvatar(owner, { displayName: "Гермиона", avatarKey: "custom" }, image);
    await state.client!.execute({ sql: "DELETE FROM memberships WHERE id=?", args: [player.membershipId] });
    expect((await state.client!.execute("SELECT * FROM avatar_images")).rows).toHaveLength(0);
    await createRoomPlayerWithAvatar(owner, { displayName: "Другой герой", avatarKey: "custom" }, image);
    await state.client!.execute("DELETE FROM rooms WHERE id='a'");
    expect((await state.client!.execute("SELECT * FROM avatar_images")).rows).toHaveLength(0);
  });
  it("deletes detached images, preserves them through season changes, and respects room capacity", async () => {
    const player = await createRoomPlayerWithAvatar(owner, { displayName: "Гермиона", avatarKey: "custom" }, image);
    await state.client!.execute("UPDATE seasons SET status='completed'");
    expect((await read(await imageId(player.membershipId))).status).toBe(200);
    await state.client!.execute("UPDATE rooms SET max_players=2 WHERE id='a'");
    await expect(createRoomPlayerWithAvatar(owner, { displayName: "Другой", avatarKey: "custom" }, image)).rejects.toThrow("лимит");
    expect((await state.client!.execute("SELECT * FROM avatar_images")).rows).toHaveLength(1);
    await state.client!.execute({ sql: "UPDATE memberships SET avatar_image_id=NULL WHERE id=?", args: [player.membershipId] });
    expect((await state.client!.execute("SELECT * FROM avatar_images")).rows).toHaveLength(0);
  });
  it("accepts multipart and legacy JSON, and forbids ordinary players", async () => {
    const form = new FormData(); form.set("displayName", "Портрет");
    form.set("avatar", new File([new Uint8Array(image.content)], "avatar.webp", { type: "image/webp" }));
    const response = await POST(new Request("http://localhost/api/manager/player", { method: "POST", body: form, headers: { origin: "http://localhost" } }));
    expect(response.status).toBe(200);
    const payload = await response.json(); expect(payload.roomUrl).toBe("http://localhost/room/room-a");
    const jsonResponse = await POST(new Request("http://localhost/api/manager/player", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ displayName: "Герой", avatarKey: "hermione" }) }));
    expect(jsonResponse.status).toBe(200);
    state.viewer = { ...owner, role: "player" };
    expect((await POST(new Request("http://localhost/api/manager/player", { method: "POST", body: form }))).status).toBe(403);
  });
  it("rejects bad file/crop/origin/name requests without creating images", async () => {
    for (const [name, crop, body] of [["Игрок", "not-json", image.content], ["Игрок", "{}", image.content], ["X", undefined, image.content], ["Игрок", undefined, Buffer.from("corrupt")]] as const) {
      const form = new FormData(); form.set("displayName", name); form.set("avatar", new File([new Uint8Array(body)], "avatar.webp", { type: "image/webp" }));
      if (crop) form.set("crop", crop);
      expect((await POST(new Request("http://localhost/api/manager/player", { method: "POST", body: form }))).status).toBe(400);
    }
    const foreign = await POST(new Request("http://localhost/api/manager/player", { method: "POST", headers: { origin: "https://foreign.example" } }));
    expect(foreign.status).toBe(403);
    expect((await state.client!.execute("SELECT * FROM avatar_images")).rows).toHaveLength(0);
  });
});
