import "server-only";

import { randomInt, randomUUID } from "node:crypto";
import type { Transaction } from "@libsql/client";
import { avatars, getAvatar } from "@/lib/avatars";
import { hashPin, randomToken, verifyPin } from "@/lib/crypto";
import { applyDefaultRoomTemplate } from "@/lib/default-room-template";
import { query, writeTransaction } from "@/lib/db";
import { HttpError } from "@/lib/http";
import type { Viewer } from "@/lib/types";
import type { PreparedAvatar } from "@/lib/avatar-images";

export type CreateRoomInput = {
  roomName: string;
  ownerName: string;
  ownerPin: string;
  seasonName: string;
  endsAt: Date;
  startsAt?: Date;
  giftBudget?: number;
  finalPrize: string;
};

export type CreatePlayerInput = {
  displayName: string;
  branch?: string | null;
  avatarKey: string;
};

export type RoomNotificationSettings = {
  maxBotToken: string | null;
  maxChatId: string | null;
  telegramBotToken: string | null;
  telegramChatId: string | null;
};

function cleanOptional(value: string | null | undefined) {
  const cleaned = value?.trim() || "";
  return cleaned || null;
}

async function uniqueRoomSlug(tx: Transaction) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const slug = `heroes-${randomToken(5).toLowerCase()}`;
    const existing = await tx.execute({ sql: "SELECT 1 FROM rooms WHERE slug = ? LIMIT 1", args: [slug] });
    if (!existing.rows.length) return slug;
  }
  throw new HttpError(503, "Не удалось создать уникальный адрес комнаты. Повторите попытку.");
}

async function availableRoomPin(tx: Transaction, roomId: string) {
  const credentials = await tx.execute({
    sql: `SELECT u.pin_hash, u.pin_salt
      FROM users u JOIN memberships m ON m.user_id = u.id
      WHERE m.room_id = ? AND m.is_active = 1
     UNION ALL
     SELECT i.pin_hash, i.pin_salt FROM invitations i
      WHERE i.room_id = ? AND i.assigned_membership_id IS NULL AND i.expires_at > ?`,
    args: [roomId, roomId, new Date().toISOString()],
  });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = String(randomInt(1000, 10000));
    let taken = false;
    for (const credential of credentials.rows) {
      if (await verifyPin(candidate, String(credential.pin_hash), String(credential.pin_salt))) {
        taken = true;
        break;
      }
    }
    if (!taken) return candidate;
  }
  throw new HttpError(503, "Не удалось подобрать свободный PIN. Повторите попытку.");
}

export async function createRoom(input: CreateRoomInput) {
  const startsAt = input.startsAt || new Date();
  if (!Number.isFinite(startsAt.getTime()) || input.endsAt <= startsAt) throw new HttpError(400, "Окончание сезона должно быть позже начала.");
  if (input.endsAt.getTime() <= Date.now()) throw new HttpError(400, "Дата окончания должна быть в будущем.");
  const finalPrize = input.finalPrize.trim();
  if (!finalPrize) throw new HttpError(400, "Укажите финальный приз.");
  const now = new Date().toISOString();
  const roomId = randomUUID();
  const userId = randomUUID();
  const membershipId = randomUUID();
  const seasonId = randomUUID();
  const ownerPin = await hashPin(input.ownerPin);

  const slug = await writeTransaction(async (tx) => {
    const roomSlug = await uniqueRoomSlug(tx);
    await tx.execute({
      sql: `INSERT INTO rooms
        (id, name, slug, max_players, max_bot_token, max_chat_id, telegram_bot_token, telegram_chat_id,
          notification_settings_migrated, created_at)
        VALUES (?, ?, ?, 20, NULL, NULL, NULL, NULL, 1, ?)`,
      args: [roomId, input.roomName.trim(), roomSlug, now],
    });
    await tx.execute({
      sql: "INSERT INTO users (id, display_name, avatar_key, pin_hash, pin_salt, created_at) VALUES (?, ?, 'harry', ?, ?, ?)",
      args: [userId, input.ownerName.trim(), ownerPin.hash, ownerPin.salt, now],
    });
    await tx.execute({
      sql: "INSERT INTO memberships (id, room_id, user_id, role, branch, joined_at) VALUES (?, ?, ?, 'owner', NULL, ?)",
      args: [membershipId, roomId, userId, now],
    });
    await tx.execute({
      sql: `INSERT INTO seasons
        (id, room_id, name, starts_at, ends_at, status, final_prize, gift_budget, created_at, edition)
        VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, 'hogwarts-winter')`,
      args: [seasonId, roomId, input.seasonName.trim(), startsAt.toISOString(), input.endsAt.toISOString(), finalPrize, input.giftBudget ?? 10000, now],
    });
    await tx.execute({
      sql: "INSERT INTO season_players (id, season_id, membership_id, position, joined_at) VALUES (?, ?, ?, 0, ?)",
      args: [randomUUID(), seasonId, membershipId, now],
    });
    await applyDefaultRoomTemplate(tx, roomId, membershipId, now);
    await tx.execute({
      sql: `INSERT INTO game_events
        (id, room_id, season_id, membership_id, actor_membership_id, type, title, body, created_at)
        VALUES (?, ?, ?, ?, ?, 'season_started', ?, ?, ?)`,
      args: [
        randomUUID(),
        roomId,
        seasonId,
        membershipId,
        membershipId,
        "Открыта новая книга приключений",
        `${input.seasonName.trim()}: комната создана, а путь начинается с клетки 0.`,
        now,
      ],
    });
    return roomSlug;
  });

  return { roomId, slug, userId, membershipId };
}

export async function getPublicRoomBySlug(slug: string) {
  const result = await query(
    `SELECT r.id, r.name, r.slug, r.max_players,
      COUNT(CASE WHEN m.is_active = 1 AND m.role != 'observer' THEN 1 END) AS player_count
     FROM rooms r LEFT JOIN memberships m ON m.room_id = r.id
     WHERE r.slug = ?
     GROUP BY r.id, r.name, r.slug, r.max_players
     LIMIT 1`,
    [slug],
  );
  const room = result.rows[0];
  if (!room) return null;
  return {
    id: String(room.id),
    name: String(room.name),
    slug: String(room.slug),
    maxPlayers: Number(room.max_players),
    playerCount: Number(room.player_count),
  };
}

export async function createRoomPlayer(viewer: Viewer, input: CreatePlayerInput) {
  return createRoomPlayerWithAvatar(viewer, input);
}

export async function createRoomPlayerWithAvatar(viewer: Viewer, input: CreatePlayerInput, image?: PreparedAvatar) {
  if (!["owner", "manager"].includes(viewer.role)) throw new HttpError(403, "Создавать игроков может руководитель комнаты.");
  if (!image && !avatars.some((avatar) => avatar.key === input.avatarKey)) throw new HttpError(400, "Выберите доступного персонажа.");
  const now = new Date().toISOString();
  const userId = randomUUID();
  const membershipId = randomUUID();

  return writeTransaction(async (tx) => {
    const occupancy = await tx.execute({
      sql: "SELECT COUNT(*) AS count FROM memberships WHERE room_id = ? AND is_active = 1 AND role != 'observer'",
      args: [viewer.roomId],
    });
    const roomResult = await tx.execute({
      sql: "SELECT name, slug, max_players FROM rooms WHERE id = ? LIMIT 1",
      args: [viewer.roomId],
    });
    const room = roomResult.rows[0];
    if (!room) throw new HttpError(404, "Комната не найдена.");
    if (Number(occupancy.rows[0]?.count || 0) >= Number(room.max_players || 12)) {
      throw new HttpError(409, `В комнате уже достигнут лимит ${Number(room.max_players || 12)} участников.`);
    }
    const rawPin = await availableRoomPin(tx, viewer.roomId);
    const occupiedAvatar = await tx.execute({ sql: "SELECT u.avatar_key FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.room_id=? AND m.is_active=1 AND m.avatar_image_id IS NULL", args: [viewer.roomId] });
    if (!image && occupiedAvatar.rows.some(row => getAvatar(String(row.avatar_key)).key === input.avatarKey)) throw new HttpError(409, "Этот герой уже выбран в комнате. Выберите свободного персонажа.");
    const avatarImageId = image ? randomUUID() : null;
    if (image) {
      await tx.execute({
        sql: `INSERT INTO avatar_images (id, room_id, content, mime_type, byte_size, width, height, sha256, created_at)
          VALUES (?, ?, ?, 'image/webp', ?, 512, 512, ?, ?)`,
        args: [avatarImageId!, viewer.roomId, image.content, image.content.length, image.sha256, now],
      });
    }
    const pin = await hashPin(rawPin);
    await tx.execute({
      sql: "INSERT INTO users (id, display_name, avatar_key, pin_hash, pin_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      args: [userId, input.displayName.trim(), image ? "custom" : input.avatarKey, pin.hash, pin.salt, now],
    });
    await tx.execute({
      sql: "INSERT INTO memberships (id, room_id, user_id, role, branch, joined_at, avatar_image_id) VALUES (?, ?, ?, 'player', ?, ?, ?)",
      args: [membershipId, viewer.roomId, userId, cleanOptional(input.branch), now, avatarImageId],
    });
    const season = await tx.execute({
      sql: "SELECT id FROM seasons WHERE room_id = ? AND status = 'active' LIMIT 1",
      args: [viewer.roomId],
    });
    const seasonId = season.rows[0] ? String(season.rows[0].id) : null;
    if (seasonId) {
      await tx.execute({
        sql: "INSERT INTO season_players (id, season_id, membership_id, position, joined_at) VALUES (?, ?, ?, 0, ?)",
        args: [randomUUID(), seasonId, membershipId, now],
      });
    }
    await tx.execute({
      sql: `INSERT INTO game_events
        (id, room_id, season_id, membership_id, actor_membership_id, type, title, body, created_at)
        VALUES (?, ?, ?, ?, ?, 'player_joined', ?, ?, ?)`,
      args: [
        randomUUID(),
        viewer.roomId,
        seasonId,
        membershipId,
        viewer.membershipId,
        "Хогвартс встречает нового волшебника",
        `${input.displayName.trim()} получает письмо из Хогвартса и начинает путь с клетки 0.`,
        now,
      ],
    });
    return {
      membershipId,
      displayName: input.displayName.trim(),
      pin: rawPin,
      roomSlug: String(room.slug),
      roomName: String(room.name),
    };
  });
}

/** Remove room access, not historical records or room-owned board configuration. */
export async function removeRoomPlayer(viewer: Viewer, membershipId: string) {
  if (!["owner", "manager"].includes(viewer.role)) throw new HttpError(403, "Удалять игроков может руководитель комнаты.");
  const now = new Date().toISOString();
  return writeTransaction(async (tx) => {
    const actor = await tx.execute({
      sql: "SELECT id FROM memberships WHERE id = ? AND room_id = ? AND user_id = ? AND is_active = 1 AND role IN ('owner','manager')",
      args: [viewer.membershipId, viewer.roomId, viewer.userId],
    });
    if (!actor.rows.length) throw new HttpError(403, "Доступ руководителя больше не действует.");
    const target = await tx.execute({
      sql: `SELECT m.role, m.is_active, u.display_name FROM memberships m
        JOIN users u ON u.id = m.user_id WHERE m.id = ? AND m.room_id = ? LIMIT 1`,
      args: [membershipId, viewer.roomId],
    });
    const player = target.rows[0];
    if (!player) throw new HttpError(404, "Игрок не найден в этой комнате.");
    if (player.role !== "player" || membershipId === viewer.membershipId) {
      throw new HttpError(400, "Можно удалить только игрока, не руководителя или наблюдателя.");
    }
    if (Number(player.is_active) === 0) return { ok: true, membershipId, displayName: String(player.display_name), alreadyRemoved: true };
    await tx.execute({ sql: "UPDATE memberships SET is_active = 0 WHERE id = ? AND room_id = ?", args: [membershipId, viewer.roomId] });
    await tx.execute({ sql: "UPDATE sessions SET revoked_at = ? WHERE membership_id = ? AND revoked_at IS NULL", args: [now, membershipId] });
    await tx.execute({
      sql: `UPDATE roll_credits SET status = 'cancelled', cancelled_at = ?, cancellation_reason = ?
        WHERE membership_id = ? AND status = 'available'
          AND season_id IN (SELECT id FROM seasons WHERE room_id = ?)`,
      args: [now, "Игрок удалён из комнаты руководителем", membershipId, viewer.roomId],
    });
    await tx.execute({
      sql: `INSERT INTO game_events (id, room_id, season_id, membership_id, actor_membership_id, type, title, body, created_at)
        VALUES (?, ?, (SELECT id FROM seasons WHERE room_id = ? ORDER BY created_at DESC LIMIT 1), ?, ?, 'player_removed', ?, ?, ?)`,
      args: [randomUUID(), viewer.roomId, viewer.roomId, membershipId, viewer.membershipId,
        "Герой покинул комнату", `${String(player.display_name)}: доступ закрыт, неиспользованные броски отменены. История и полученные подарки сохранены.`, now],
    });
    return { ok: true, membershipId, displayName: String(player.display_name), alreadyRemoved: false };
  });
}

export async function resetRoomPlayerPin(viewer: Viewer, membershipId: string) {
  const now = new Date().toISOString();

  return writeTransaction(async (tx) => {
    const targetResult = await tx.execute({
      sql: `SELECT m.user_id, m.role, u.display_name
        FROM memberships m
        JOIN users u ON u.id = m.user_id
        WHERE m.id = ? AND m.room_id = ? AND m.is_active = 1
        LIMIT 1`,
      args: [membershipId, viewer.roomId],
    });
    const target = targetResult.rows[0];
    if (!target) throw new HttpError(404, "Игрок не найден в этой комнате.");
    if (String(target.role) !== "player") {
      throw new HttpError(400, "Здесь можно менять PIN только игрокам. PIN руководителя меняется в разделе доступа.");
    }

    const rawPin = await availableRoomPin(tx, viewer.roomId);
    const pin = await hashPin(rawPin);
    await tx.execute({
      sql: "UPDATE users SET pin_hash = ?, pin_salt = ? WHERE id = ?",
      args: [pin.hash, pin.salt, String(target.user_id)],
    });
    await tx.execute({
      sql: "UPDATE sessions SET revoked_at = ? WHERE membership_id = ? AND revoked_at IS NULL",
      args: [now, membershipId],
    });

    return {
      membershipId,
      displayName: String(target.display_name),
      pin: rawPin,
    };
  });
}

export async function updateRoomNotificationSettings(
  viewer: Viewer,
  settings: RoomNotificationSettings,
) {
  const result = await query(
    `UPDATE rooms SET max_bot_token = ?, max_chat_id = ?, telegram_bot_token = ?, telegram_chat_id = ?
     WHERE id = ?`,
    [
      cleanOptional(settings.maxBotToken),
      cleanOptional(settings.maxChatId),
      cleanOptional(settings.telegramBotToken),
      cleanOptional(settings.telegramChatId),
      viewer.roomId,
    ],
  );
  if (!result.rowsAffected) throw new HttpError(404, "Комната не найдена.");
  return { ok: true };
}

export async function updateOwnRoomPin(viewer: Viewer, rawPin: string) {
  return writeTransaction(async (tx) => {
    const credentials = await tx.execute({
      sql: `SELECT u.pin_hash, u.pin_salt
       FROM users u JOIN memberships m ON m.user_id = u.id
       WHERE m.room_id = ? AND m.is_active = 1 AND m.id != ?`,
      args: [viewer.roomId, viewer.membershipId],
    });
    for (const credential of credentials.rows) {
      if (await verifyPin(rawPin, String(credential.pin_hash), String(credential.pin_salt))) {
        throw new HttpError(409, "Этот PIN уже используется в комнате. Выберите другой.");
      }
    }
    const pin = await hashPin(rawPin);
    const result = await tx.execute({
      sql: `UPDATE users SET pin_hash = ?, pin_salt = ?
       WHERE id = ? AND EXISTS (
         SELECT 1 FROM memberships m
         WHERE m.user_id = users.id AND m.id = ? AND m.room_id = ? AND m.is_active = 1
       )`,
      args: [pin.hash, pin.salt, viewer.userId, viewer.membershipId, viewer.roomId],
    });
    if (!result.rowsAffected) throw new HttpError(404, "Профиль руководителя не найден.");
    return { ok: true };
  });
}
