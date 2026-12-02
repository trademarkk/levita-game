import { createClient } from "@libsql/client";
import { applyWinterRelease, winterReleaseRooms } from "../src/lib/winter-release";

async function main() {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  if (!url) throw new Error("Укажите точную TURSO_DATABASE_URL. База по умолчанию не используется.");
  const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  try {
    const rooms = await winterReleaseRooms(client);
    console.log(JSON.stringify({ mode: "dry-run", rooms }, null, 2));
    if (!process.argv.includes("--apply")) return;
    if (process.env.CONFIRM_WINTER_RELEASE !== "APPROVED_AFTER_PREVIEW") throw new Error("Перед переключением требуется просмотр тестовой версии и CONFIRM_WINTER_RELEASE=APPROVED_AFTER_PREVIEW.");
    console.log(await applyWinterRelease(client, "backups"));
  } finally { client.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
