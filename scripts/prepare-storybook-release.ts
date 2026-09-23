/** Explicit release operation. Never imported by the web app. Dry-run by default. */
import { createClient } from "@libsql/client";
import { mkdirSync, writeFileSync } from "node:fs";

async function main() {
  const url=process.env.TURSO_DATABASE_URL;
  if(!url)throw new Error("Set the exact TURSO_DATABASE_URL explicitly. No default database is allowed.");
  const client=createClient({url,authToken:process.env.TURSO_AUTH_TOKEN});
  const columns=await client.execute("PRAGMA table_info(seasons)");
  const hasEdition=columns.rows.some(r=>r.name==="edition");
  const condition=hasEdition?"edition != 'storybook'":"1=1";
  const seasons=await client.execute(`SELECT id,room_id,name,status FROM seasons WHERE ${condition}`);
  console.log(JSON.stringify({mode:"dry-run",legacySeasons:seasons.rows},null,2));
  if(!process.argv.includes("--apply")){client.close();return;}
  if(process.env.CONFIRM_STORYBOOK_RELEASE!=="APPROVED_AFTER_PREVIEW")throw new Error("Preview approval and CONFIRM_STORYBOOK_RELEASE=APPROVED_AFTER_PREVIEW required.");
  mkdirSync("backups",{recursive:true});
  const tx=await client.transaction("write");
  try {
    await tx.execute("CREATE TABLE IF NOT EXISTS release_markers (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    if((await tx.execute("SELECT id FROM release_markers WHERE id='storybook-v1'")).rows.length){console.log("Already applied; no changes.");await tx.rollback();return;}
    const tables=["seasons","memberships","sessions","invitations","roll_credits"];
    const backup:Record<string,unknown>={};
    for(const table of tables)backup[table]=(await tx.execute(`SELECT * FROM ${table}`)).rows;
    const file=`backups/storybook-release-${Date.now()}.json`;
    writeFileSync(file,JSON.stringify(backup,null,2),{flag:"wx"});
    const now=new Date().toISOString();
    // A room may already have a new edition: never revoke its new players.
    const legacyRooms=`SELECT room_id FROM seasons WHERE ${condition}${hasEdition ? " AND room_id NOT IN (SELECT room_id FROM seasons WHERE edition='storybook')" : ""}`;
    await tx.execute({sql:`UPDATE roll_credits SET status='void' WHERE status='available' AND season_id IN (SELECT id FROM seasons WHERE ${condition})`,args:[]});
    await tx.execute({sql:`UPDATE seasons SET status='completed',completed_at=COALESCE(completed_at,?) WHERE ${condition} AND status='active'`,args:[now]});
    // Keep managers' access; old players and invitations must not enter the new edition.
    await tx.execute({sql:`UPDATE sessions SET revoked_at=? WHERE membership_id IN (SELECT id FROM memberships WHERE room_id IN (${legacyRooms}) AND role IN ('player','observer'))`,args:[now]});
    await tx.execute({sql:`UPDATE memberships SET is_active=0 WHERE room_id IN (${legacyRooms}) AND role IN ('player','observer')`,args:[]});
    await tx.execute({sql:`UPDATE invitations SET expires_at=? WHERE room_id IN (${legacyRooms})`,args:[now]});
    await tx.execute({sql:"INSERT INTO release_markers VALUES ('storybook-v1',?)",args:[now]});
    await tx.commit();console.log(`Release applied. Backup: ${file}. Old rows retained; no chat messages sent.`);
  }finally{tx.close();client.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
