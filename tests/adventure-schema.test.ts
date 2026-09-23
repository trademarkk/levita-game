import { describe,it,expect } from "vitest";
import { createClient } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateAdventureSchema } from "@/lib/adventure-schema";

describe("seventy-cell migration",()=>{
  it("preserves legacy settings, accepts 69 and remains idempotent",async()=>{
    const directory=mkdtempSync(join(tmpdir(),"storybook-schema-"));
    const client=createClient({url:`file:${join(directory,"test.db")}`});
    try{
      await client.executeMultiple(`CREATE TABLE memberships(id TEXT PRIMARY KEY);
        CREATE TABLE seasons(id TEXT PRIMARY KEY);
        CREATE TABLE board_cell_configs(room_id TEXT,cell_number INTEGER CHECK(cell_number BETWEEN 1 AND 59),type TEXT,title TEXT,PRIMARY KEY(room_id,cell_number));
        INSERT INTO board_cell_configs VALUES ('one',31,'trap','Сохранить задание');`);
      await migrateAdventureSchema(client);
      await migrateAdventureSchema(client);
      expect((await client.execute("SELECT title FROM board_cell_configs WHERE cell_number=31")).rows[0].title).toBe("Сохранить задание");
      await client.execute("INSERT INTO board_cell_configs VALUES ('one',69,'normal',NULL)");
      await expect(client.execute("INSERT INTO board_cell_configs VALUES ('one',70,'normal',NULL)")).rejects.toThrow();
      const columns=(await client.execute("PRAGMA table_info(seasons)")).rows.map(r=>r.name);
      expect(columns).toContain("villain_target");expect(columns).toContain("edition");
      expect(columns).toContain("villain_defeated_at");expect(columns).toContain("villain_defeated_by");
      expect((await client.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='contribution_entries'")).rows).toHaveLength(0);
    }finally{
      client.close();
      try {rmSync(directory,{recursive:true,force:true});}
      catch(error) {if((error as NodeJS.ErrnoException).code!=="EBUSY")throw error;}
    }
  });
});
