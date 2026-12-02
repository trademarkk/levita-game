import "server-only";
import { randomUUID } from "node:crypto";
import { query, writeTransaction } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { sendGameNotification } from "@/lib/notifications";
import type { Viewer } from "@/lib/types";
import { syncRollCreditTimers } from "@/lib/roll-credit-timers";

function assertManager(viewer: Viewer) {
  if (!["owner", "manager"].includes(viewer.role)) throw new HttpError(403, "Нужен доступ руководителя.");
}

export async function getAdventureState(viewer: Viewer) {
  assertManager(viewer);
  const result = await query("SELECT id, villain_target, villain_defeated_at FROM seasons WHERE room_id = ? ORDER BY created_at DESC LIMIT 1", [viewer.roomId]);
  const season = result.rows[0];
  if (!season) throw new HttpError(404, "Сезон не найден.");
  return { seasonId: String(season.id), target: Number(season.villain_target), defeatedAt: season.villain_defeated_at == null ? null : String(season.villain_defeated_at) };
}

export async function updateVillain(viewer: Viewer, action: "target" | "defeat", target?: number) {
  assertManager(viewer);
  const now = new Date().toISOString();
  const result = await writeTransaction(async tx => {
    const seasonResult = await tx.execute({ sql: "SELECT * FROM seasons WHERE room_id=? AND status='active' AND ends_at>?", args:[viewer.roomId,now] });
    const season = seasonResult.rows[0];
    if (!season) throw new HttpError(409,"Нет активного сезона.");
    if(action === "defeat" && String(season.starts_at)>now)throw new HttpError(409,"Сезон ещё не начался.");
    if (action === "target") {
      if (!Number.isSafeInteger(target) || target! < 1) throw new HttpError(400, "Укажите положительную целую сумму.");
      if (season.villain_defeated_at) throw new HttpError(409, "Волан-де-Морт уже побеждён.");
      await tx.execute({ sql: "UPDATE seasons SET villain_target=? WHERE id=?", args: [target!, String(season.id)] });
      return { changed: true, seasonId: String(season.id), target: target! };
    }
    if (season.villain_defeated_at) return { changed: false, seasonId: String(season.id), target: Number(season.villain_target) };
    await syncRollCreditTimers(tx, String(season.id), now);
    await tx.execute({ sql: "UPDATE seasons SET villain_defeated_at=?, villain_defeated_by=? WHERE id=?", args: [now, viewer.membershipId, String(season.id)] });
    await syncRollCreditTimers(tx, String(season.id), now);
    await tx.execute({ sql: `INSERT INTO game_events (id,room_id,season_id,actor_membership_id,type,title,body,created_at)
      VALUES (?,?,?,?, 'villain_defeated', 'Чары Волан-де-Морта разрушены!', ?,?)`, args: [randomUUID(), viewer.roomId, String(season.id), viewer.membershipId, "Руководитель подтвердил дневную выручку. Дорога за клетку 34 открыта всем героям!", now] });
    return { changed: true, seasonId: String(season.id), target: Number(season.villain_target) };
  });
  if (action === "defeat" && result.changed) await sendGameNotification(viewer.roomId,
    `✨🏰 **Чары Волан-де-Морта разрушены!**\n\nГерои, руководитель подтвердил достижение дневной цели — **${result.target.toLocaleString("ru-RU")} ₽**.\n💜 Тёмные чары рассеиваются: проход после клетки 34 открыт для каждого!\n🗺 Карта Мародёров снова показывает свободный путь. Вперёд, к новогоднему пиру!`, `villain:${result.seasonId}`);
  return result;
}
