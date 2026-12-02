import { mkdirSync } from "node:fs";

async function main() {
  mkdirSync("data", { recursive: true });
  process.env.TURSO_DATABASE_URL = "file:./data/hogwarts-winter-preview.db";
  for (const key of ["TURSO_AUTH_TOKEN", "MAX_BOT_TOKEN", "MAX_CHAT_ID", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"]) delete process.env[key];
  process.env.OWNER_PIN = "2468";
  const { query } = await import("../src/lib/db");
  const { createRoom, createRoomPlayer } = await import("../src/lib/rooms");
  const { awardRolls } = await import("../src/lib/game");
  const existing = await query("SELECT slug FROM rooms WHERE slug='hogwarts-winter-preview'");
  if (existing.rows.length) { console.log("http://localhost:3002/room/hogwarts-winter-preview · PIN 8642"); return; }
  const room = await createRoom({ roomName: "LEViTA: книга о Гарри Поттере", ownerName: "Артём · тест", ownerPin: "8642", seasonName: "LEViTA: книга о Гарри Поттере", endsAt: new Date(Date.now() + 45 * 86400000), finalPrize: "10 000 ₽" });
  await query("UPDATE rooms SET slug='hogwarts-winter-preview' WHERE id=?", [room.roomId]);
  const viewer = { roomId: room.roomId, userId: room.userId, membershipId: room.membershipId, displayName: "Артём · тест", avatarKey: "harry", role: "owner" as const, branch: null };
  for (const [displayName, avatarKey, position] of [["Гермиона · тест", "hermione", 17], ["Рон · тест", "ron", 26], ["Полумна · тест", "luna", 34], ["Хагрид · тест", "hagrid", 9]] as const) {
    const player = await createRoomPlayer(viewer, { displayName, avatarKey });
    await query("UPDATE season_players SET position=? WHERE membership_id=?", [position, player.membershipId]);
  }
  for (let index = 0; index < 4; index++) await awardRolls(viewer, [viewer.membershipId], "Тестовая продажа");
  // An isolated historical record demonstrates the archive without touching any working database.
  const { randomUUID } = await import("node:crypto");
  const oldId = randomUUID();
  const oldDate = new Date(Date.now() - 7 * 86400000).toISOString();
  await query("INSERT INTO seasons (id,room_id,name,starts_at,ends_at,status,created_at,completed_at,edition) VALUES (?,?,?,?,?,'completed',?,?,'storybook')", [oldId, room.roomId, "Прежняя книга · архив", oldDate, oldDate, oldDate, oldDate]);
  await query("INSERT INTO season_players (id,season_id,membership_id,position,joined_at) VALUES (?,?,?,42,?)", [randomUUID(), oldId, room.membershipId, oldDate]);
  console.log("http://localhost:3002/room/hogwarts-winter-preview · PIN руководителя 8642 (только тестовая база)");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
