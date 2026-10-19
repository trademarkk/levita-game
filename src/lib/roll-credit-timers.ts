import "server-only";
import type { Transaction } from "@libsql/client";
import { ROLL_TTL_MS } from "@/lib/roll-rules";
import { VILLAIN_STOP } from "@/lib/season-rules";

/** One shared clock for tasks and the villain barrier; call inside the state-changing transaction. */
export async function syncRollCreditTimers(tx: Pick<Transaction, "execute">, seasonId: string, now: string, membershipId?: string) {
  const result = await tx.execute({
    sql: `SELECT rc.id, rc.expires_at, rc.paused_at, rc.paused_remaining_ms,
      (EXISTS(SELECT 1 FROM task_assignments ta WHERE ta.season_id=rc.season_id
        AND ta.membership_id=rc.membership_id AND ta.status='pending')
        OR (s.villain_defeated_at IS NULL AND sp.position >= ?)) AS blocked
      FROM roll_credits rc
      JOIN seasons s ON s.id=rc.season_id
      JOIN season_players sp ON sp.season_id=rc.season_id AND sp.membership_id=rc.membership_id
      JOIN memberships m ON m.id=rc.membership_id AND m.room_id=s.room_id AND m.is_active=1
      WHERE rc.season_id=? AND rc.status='available' AND s.status='active' AND s.ends_at>?
        ${membershipId ? "AND rc.membership_id=?" : ""}`,
    args: [VILLAIN_STOP, seasonId, now, ...(membershipId ? [membershipId] : [])],
  });
  const nowMs = Date.parse(now);
  for (const row of result.rows) {
    if (row.paused_at != null) {
      // Resolving one blocker must not resume a clock while the other blocker remains.
      if (!row.blocked) {
        const remaining = Math.max(0, Number(row.paused_remaining_ms ?? ROLL_TTL_MS));
        await tx.execute({
          sql: "UPDATE roll_credits SET expires_at=?, paused_at=NULL, paused_remaining_ms=NULL WHERE id=? AND status='available'",
          args: [new Date(nowMs + remaining).toISOString(), String(row.id)],
        });
      }
    } else if (row.expires_at != null) {
      const remaining = Date.parse(String(row.expires_at)) - nowMs;
      if (remaining <= 0) {
        // Never revive credits that expired before the pause started.
        await tx.execute({ sql: "UPDATE roll_credits SET status='expired', expired_at=COALESCE(expired_at,expires_at) WHERE id=? AND status='available'", args: [String(row.id)] });
      } else if (row.blocked) {
        await tx.execute({
          sql: "UPDATE roll_credits SET paused_at=?, paused_remaining_ms=?, expires_at=NULL WHERE id=? AND status='available'",
          args: [now, remaining, String(row.id)],
        });
      }
    }
  }
}
