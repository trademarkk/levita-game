import "server-only";
import { randomUUID } from "node:crypto";
import { writeTransaction } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { ROLL_TTL_MS } from "@/lib/roll-rules";
import { syncRollCreditTimers } from "@/lib/roll-credit-timers";
import type { Viewer } from "@/lib/types";

/** A silent administrative compensation. Never uses awardRolls or notification delivery. */
export async function restoreExpiredRoll(viewer: Viewer, creditId: string) {
  if (viewer.role !== "owner" && viewer.role !== "manager") throw new HttpError(403, "Нужен доступ руководителя.");
  const nowDate = new Date();
  const now = nowDate.toISOString();
  return writeTransaction(async tx => {
    const actor = (await tx.execute({
      sql: "SELECT role FROM memberships WHERE id=? AND room_id=? AND user_id=? AND is_active=1 AND role IN ('owner','manager')",
      args: [viewer.membershipId, viewer.roomId, viewer.userId],
    })).rows[0];
    if (!actor) throw new HttpError(403, "Доступ руководителя закрыт.");
    const credit = (await tx.execute({
      sql: `SELECT rc.*, s.status AS season_status, s.starts_at, s.ends_at, m.is_active, m.role AS member_role
        FROM roll_credits rc JOIN seasons s ON s.id=rc.season_id
        JOIN memberships m ON m.id=rc.membership_id AND m.room_id=s.room_id
        WHERE rc.id=? AND s.room_id=?`,
      args: [creditId, viewer.roomId],
    })).rows[0];
    if (!credit) throw new HttpError(404, "Бросок не найден в этой комнате.");
    if (credit.status !== "expired") throw new HttpError(409, "Можно восстановить только сгоревший бросок.");
    if (!credit.is_active || credit.member_role === "observer") throw new HttpError(409, "Игрок больше не участвует в комнате.");
    if (actor.role === "manager" && String(credit.membership_id) === viewer.membershipId) throw new HttpError(403, "Руководитель не может восстановить бросок себе. Это может сделать владелец.");
    if (credit.season_status !== "active" || String(credit.starts_at) > now || String(credit.ends_at) <= now) throw new HttpError(409, "Восстановление доступно только в действующем сезоне.");
    if (credit.source_type === "restored") throw new HttpError(409, "Восстановленный бросок нельзя восстанавливать повторно.");
    const existing = (await tx.execute({
      sql: `SELECT metadata_json,created_at FROM game_events WHERE room_id=? AND season_id=?
        AND type='roll_restored' AND json_extract(metadata_json,'$.originalCreditId')=? LIMIT 1`,
      args: [viewer.roomId, String(credit.season_id), creditId],
    })).rows[0];
    // Write transactions serialize concurrent requests: a retry returns the same compensation.
    if (existing) return { ok: true, alreadyRestored: true, creditId: String(JSON.parse(String(existing.metadata_json)).restoredCreditId), restoredAt: String(existing.created_at) };
    const participant = (await tx.execute({
      sql: "SELECT id FROM season_players WHERE season_id=? AND membership_id=?",
      args: [String(credit.season_id), String(credit.membership_id)],
    })).rows[0];
    if (!participant) throw new HttpError(409, "Игрок не участвует в этом сезоне.");
    const restoredCreditId = randomUUID();
    await tx.execute({
      sql: `INSERT INTO roll_credits(id,season_id,membership_id,awarded_by_membership_id,source_type,reason,status,awarded_at,expires_at)
        VALUES(?,?,?,?,'restored',?,'available',?,?)`,
      args: [restoredCreditId, String(credit.season_id), String(credit.membership_id), viewer.membershipId,
        `Восстановление сгоревшего броска: ${String(credit.reason)}`, now, new Date(nowDate.getTime() + ROLL_TTL_MS).toISOString()],
    });
    await syncRollCreditTimers(tx, String(credit.season_id), now, String(credit.membership_id));
    await tx.execute({
      sql: `INSERT INTO game_events(id,room_id,season_id,membership_id,actor_membership_id,type,title,body,metadata_json,created_at)
        VALUES(?,?,?,?,?,'roll_restored','Бросок восстановлен','Тихое восстановление руководителем',?,?)`,
      args: [randomUUID(), viewer.roomId, String(credit.season_id), String(credit.membership_id), viewer.membershipId,
        JSON.stringify({ originalCreditId: creditId, restoredCreditId }), now],
    });
    return { ok: true, alreadyRestored: false, creditId: restoredCreditId, restoredAt: now };
  });
}
