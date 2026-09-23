// @vitest-environment node
import { describe,it,expect } from "vitest";
import { createClient } from "@libsql/client";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve,join } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
describe("explicit season release",()=>{
  it("dry-runs, retires only legacy players, preserves new rooms, and repeats safely",async()=>{
    const directory=mkdtempSync(join(tmpdir(),"storybook-release-"));
    const url=`file:${join(directory,"test.db")}`;
    const client=createClient({url});
    try {
      await client.executeMultiple(`
        CREATE TABLE seasons(id TEXT,room_id TEXT,name TEXT,status TEXT,edition TEXT,completed_at TEXT);
        INSERT INTO seasons VALUES ('s1','old','Old','active','savanna',NULL),('s2','mixed','Old','active','savanna',NULL),('s3','mixed','New','active','storybook',NULL);
        CREATE TABLE memberships(id TEXT,room_id TEXT,role TEXT,is_active INTEGER);
        INSERT INTO memberships VALUES ('p1','old','player',1),('m1','old','owner',1),('p2','mixed','player',1);
        CREATE TABLE sessions(membership_id TEXT,revoked_at TEXT);
        INSERT INTO sessions VALUES ('p1',NULL),('m1',NULL),('p2',NULL);
        CREATE TABLE invitations(room_id TEXT,expires_at TEXT);
        INSERT INTO invitations VALUES ('old','2099'),('mixed','2099');
        CREATE TABLE roll_credits(season_id TEXT,status TEXT);
        INSERT INTO roll_credits VALUES ('s1','available'),('s3','available');
      `);
      const invoke=(apply:boolean)=>execFileSync(process.execPath,["--import",pathToFileURL(resolve("node_modules/tsx/dist/loader.mjs")).href,resolve("scripts/prepare-storybook-release.ts"),...(apply?["--apply"]:[])],{cwd:directory,env:{...process.env,TURSO_DATABASE_URL:url,TURSO_AUTH_TOKEN:"",CONFIRM_STORYBOOK_RELEASE:"APPROVED_AFTER_PREVIEW"},encoding:"utf8"});
      invoke(false);
      expect((await client.execute("SELECT status FROM seasons WHERE id='s1'")).rows[0].status).toBe("active");
      invoke(true);
      expect(existsSync(join(directory,"backups"))).toBe(true);
      expect((await client.execute("SELECT status FROM seasons WHERE id='s1'")).rows[0].status).toBe("completed");
      expect((await client.execute("SELECT is_active FROM memberships WHERE id='p1'")).rows[0].is_active).toBe(0);
      expect((await client.execute("SELECT is_active FROM memberships WHERE id='p2'")).rows[0].is_active).toBe(1);
      expect((await client.execute("SELECT revoked_at FROM sessions WHERE membership_id='m1'")).rows[0].revoked_at).toBe(null);
      expect((await client.execute("SELECT status FROM roll_credits WHERE season_id='s3'")).rows[0].status).toBe("available");
      expect(invoke(true)).toContain("Already applied");
    } finally {client.close();}
  });
});
