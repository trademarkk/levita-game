// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyWinterRelease, winterReleaseRooms } from "@/lib/winter-release";

let client: Client;
let directory: string;
beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "winter-release-"));
  client = createClient({ url: `file:${join(directory, "test.db")}` });
  await client.executeMultiple(`
    CREATE TABLE rooms(id TEXT PRIMARY KEY,name TEXT,slug TEXT);
    INSERT INTO rooms VALUES ('old','Команда','old'),('new','Новая','new');
    CREATE TABLE seasons(id TEXT PRIMARY KEY,room_id TEXT,name TEXT,starts_at TEXT,ends_at TEXT,status TEXT,final_prize TEXT,gift_budget INTEGER,created_at TEXT,completed_at TEXT,edition TEXT,villain_target INTEGER);
    INSERT INTO seasons VALUES ('s1','old','Старая игра','2026','2099','active','Подарок',1234,'2026',NULL,'storybook',120000),('s2','new','Зимняя','2026','2099','active','Приз',9876,'2026',NULL,'hogwarts-winter',100000);
    CREATE TABLE memberships(id TEXT PRIMARY KEY,room_id TEXT,role TEXT,is_active INTEGER);
    INSERT INTO memberships VALUES ('p','old','player',1),('m','old','owner',1),('q','new','player',1);
    CREATE TABLE sessions(membership_id TEXT,revoked_at TEXT);
    INSERT INTO sessions VALUES ('p',NULL),('m',NULL),('q',NULL);
    CREATE TABLE invitations(room_id TEXT,assigned_membership_id TEXT,expires_at TEXT);
    INSERT INTO invitations VALUES ('old',NULL,'2099'),('new',NULL,'2099');
    CREATE TABLE roll_credits(season_id TEXT,status TEXT);
    INSERT INTO roll_credits VALUES ('s1','available'),('s2','available');
    CREATE TABLE season_players(id TEXT,season_id TEXT,membership_id TEXT,position INTEGER,joined_at TEXT);
    INSERT INTO season_players VALUES ('sp1','s1','p',34,'2026'),('sp2','s1','m',20,'2026');
    CREATE TABLE board_cell_configs(room_id TEXT,type TEXT,description TEXT,updated_at TEXT);
    INSERT INTO board_cell_configs VALUES ('old','surprise','Луна не светит сама: мы видим солнечный свет, отражённый её поверхностью.','2026'),('old','trap','Задание руководителя','2026');
    CREATE TABLE reward_grants(id TEXT,status TEXT,value INTEGER);
    INSERT INTO reward_grants VALUES ('gift','pending',500);
    CREATE TABLE player_achievements(season_id TEXT,achievement_key TEXT);
    INSERT INTO player_achievements VALUES ('s1','first-step');
    CREATE TABLE avatar_images(content BLOB);
    INSERT INTO avatar_images VALUES (X'010203');
    CREATE TABLE game_events(id TEXT,room_id TEXT,season_id TEXT,type TEXT,title TEXT,body TEXT,created_at TEXT);
  `);
});
afterEach(() => client.close());

describe("winter release", () => {
  it("backs up all records and images, archives the old game, starts from zero and leaves winter rooms intact", async () => {
    expect(await winterReleaseRooms(client)).toHaveLength(1);
    expect((await client.execute("SELECT status FROM seasons WHERE id='s1'")).rows[0].status).toBe("active");
    const result = await applyWinterRelease(client, join(directory, "backups"));
    expect(result.changed).toBe(1);
    const backup = JSON.parse(readFileSync(result.backup!, "utf8"));
    expect(backup.tables.reward_grants[0]).toEqual({ id: "gift", status: "pending", value: 500 });
    expect(backup.tables.avatar_images[0].content).toEqual({ $type: "blob", base64: "AQID" });
    expect((await client.execute("SELECT status FROM seasons WHERE id='s1'")).rows[0].status).toBe("completed");
    expect((await client.execute("SELECT position FROM season_players WHERE season_id='s1' AND membership_id='p'")).rows[0].position).toBe(34);
    expect((await client.execute("SELECT is_active FROM memberships WHERE id='p'")).rows[0].is_active).toBe(0);
    expect((await client.execute("SELECT revoked_at FROM sessions WHERE membership_id='m'")).rows[0].revoked_at).toBe(null);
    const fresh = (await client.execute("SELECT * FROM seasons WHERE room_id='old' AND status='active'")).rows[0];
    expect(fresh).toMatchObject({ edition: "hogwarts-winter", gift_budget: 1234, final_prize: "Подарок", villain_target: 120000 });
    expect((await client.execute({ sql: "SELECT position FROM season_players WHERE season_id=?", args: [String(fresh.id)] })).rows.map(row => row.position)).toEqual([0]);
    expect((await client.execute("SELECT description FROM board_cell_configs WHERE type='trap'")).rows[0].description).toBe("Задание руководителя");
    expect((await client.execute("SELECT description FROM board_cell_configs WHERE type='surprise'")).rows[0].description).toContain("Хогвартса");
    expect((await client.execute("SELECT status FROM reward_grants")).rows[0].status).toBe("pending");
    expect((await client.execute("SELECT * FROM player_achievements")).rows).toHaveLength(1);
    expect((await client.execute("SELECT is_active FROM memberships WHERE id='q'")).rows[0].is_active).toBe(1);
    expect((await client.execute("SELECT status FROM roll_credits WHERE season_id='s2'")).rows[0].status).toBe("available");
    expect((await applyWinterRelease(client, join(directory, "backups"))).changed).toBe(0);
  });

  it("rolls back the entire transition if a write fails", async () => {
    await client.execute("CREATE TRIGGER reject_release BEFORE INSERT ON game_events BEGIN SELECT RAISE(ABORT,'test failure'); END");
    await expect(applyWinterRelease(client, join(directory, "backups"))).rejects.toThrow();
    expect((await client.execute("SELECT status FROM seasons WHERE id='s1'")).rows[0].status).toBe("active");
    expect((await client.execute("SELECT is_active FROM memberships WHERE id='p'")).rows[0].is_active).toBe(1);
    expect((await client.execute("SELECT id FROM seasons WHERE room_id='old'")).rows).toHaveLength(1);
  });
});
