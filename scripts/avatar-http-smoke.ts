/** Runs against an isolated local server, never against production. */
import assert from "node:assert/strict";
import sharp from "sharp";

const base = process.argv[2] || "http://localhost:3105";
const address = new URL(base);
if (!["localhost", "127.0.0.1"].includes(address.hostname)) throw new Error("Only an isolated local test server is allowed.");

async function request(path: string, cookie = "", body?: unknown, method?: string) {
  const response = await fetch(new URL(path, base), {
    method: method || (body ? "POST" : "GET"),
    headers: { ...(cookie ? { cookie } : {}), origin: base, ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  return { data, cookie: response.headers.get("set-cookie")?.split(";")[0] || cookie };
}

async function main() {
  const roomBody = { roomName: "Проверка аватаров", ownerName: "Тестовый руководитель", ownerPin: "4567", seasonName: "Тест аватаров", endsAt: new Date(Date.now() + 86400000 * 30).toISOString(), finalPrize: "Тестовый приз" };
  const a = await request("/api/rooms", "", roomBody);
  const image = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#efcc6c" } }).png().toBuffer();
  const form = new FormData();
  form.set("displayName", "Герой с портретом");
  form.set("avatar", new File([new Uint8Array(image)], "portrait.png", { type: "image/png" }));
  form.set("crop", JSON.stringify({ zoom: 1.5, x: 1, y: 0 }));
  const created = await request("/api/manager/player", a.cookie, form);
  const manager = await request("/api/manager/state", a.cookie);
  const member = manager.data.members.find((row: { membership_id: string }) => row.membership_id === created.data.membershipId);
  assert.ok(member.avatar_image_id, "Manager state carries the custom portrait");
  const assetPath = `/api/avatars/${member.avatar_image_id}`;
  const ownerGame = await request("/api/game/state", a.cookie);
  assert.equal(ownerGame.data.players.find((player: { membershipId: string }) => player.membershipId === member.membership_id).avatarUrl, assetPath);
  const login = await request(`/api/rooms/${a.data.slug}/login`, "", { pin: created.data.pin });
  const playerState = await request("/api/game/state", login.cookie);
  assert.equal(playerState.data.viewer.avatarUrl, assetPath);
  assert.equal(playerState.data.players.find((player: { membershipId: string }) => player.membershipId === member.membership_id).position, 0);
  const downloaded = await fetch(new URL(assetPath, base), { headers: { cookie: login.cookie } });
  assert.equal(downloaded.status, 200);
  const bytes = Buffer.from(await downloaded.arrayBuffer());
  assert.ok(bytes.length <= 204800);
  const metadata = await sharp(bytes).metadata();
  assert.deepEqual([metadata.format, metadata.width, metadata.height], ["webp", 512, 512]);
  const cached = await fetch(new URL(assetPath, base), { headers: { cookie: login.cookie, "if-none-match": downloaded.headers.get("etag")! } });
  assert.equal(cached.status, 304);
  const b = await request("/api/rooms", "", { ...roomBody, roomName: "Другая тестовая комната" });
  assert.equal((await fetch(new URL(assetPath, base), { headers: { cookie: b.cookie } })).status, 404);
  assert.equal((await fetch(new URL(assetPath, base))).status, 401);
  const forbidden = await fetch(new URL("/api/manager/player", base), { method: "POST", headers: { cookie: login.cookie, "content-type": "application/json" }, body: JSON.stringify({ displayName: "Нельзя", avatarKey: "neville" }) });
  assert.equal(forbidden.status, 403);
  await request("/api/manager/board-cell", a.cookie, { action: "update", cellNumber: 31, type: "trap", title: "Настроено сегодня", description: "Это задание должно сохраниться после удаления игрока", taskAchievementTag: "review" });
  const beforeRemoval = await request("/api/manager/state", a.cookie);
  await request("/api/manager/player", a.cookie, { membershipId: member.membership_id }, "DELETE");
  const afterRemoval = await request("/api/manager/state", a.cookie);
  assert.deepEqual(afterRemoval.data.boardCells, beforeRemoval.data.boardCells, "Room cells unchanged after removal");
  assert.deepEqual(afterRemoval.data.catalog, beforeRemoval.data.catalog, "Room catalog unchanged after removal");
  assert.deepEqual(afterRemoval.data.season, beforeRemoval.data.season, "Season unchanged after removal");
  assert.ok(!afterRemoval.data.members.some((row: { membership_id: string }) => row.membership_id === member.membership_id));
  assert.equal((await fetch(new URL("/api/game/state", base), { headers: { cookie: login.cookie } })).status, 401);
  const oldPin = await fetch(new URL(`/api/rooms/${a.data.slug}/login`, base), { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ pin: created.data.pin }) });
  assert.equal(oldPin.status, 401);
  assert.equal((await request("/api/manager/player", a.cookie, { membershipId: member.membership_id }, "DELETE")).data.alreadyRemoved, true);
  console.log(JSON.stringify({ ok: true, checks: ["real room creation", "multipart image creation", "manager and game state", "PIN login and viewer portrait", "512-square WebP download", "ETag 304", "foreign-room 404", "logged-out 401", "player creation forbidden", "player removal", "custom cells and catalog preserved", "session revoked", "old PIN refused", "retry-safe deletion"], roomSlug: a.data.slug, imageBytes: bytes.length }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
