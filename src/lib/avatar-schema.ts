import type { Client } from "@libsql/client";

/** Additive, transactional migration; existing players and seasons are preserved. */
export async function migrateAvatarSchema(client: Client) {
  const tx = await client.transaction("write");
  try {
    await tx.execute(`CREATE TABLE IF NOT EXISTS avatar_images (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      content BLOB NOT NULL CHECK(typeof(content) = 'blob' AND length(content) BETWEEN 1 AND 204800),
      mime_type TEXT NOT NULL CHECK(mime_type = 'image/webp'),
      byte_size INTEGER NOT NULL CHECK(byte_size = length(content)),
      width INTEGER NOT NULL CHECK(width = 512),
      height INTEGER NOT NULL CHECK(height = 512),
      sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(id, room_id)
    )`);
    const columns = await tx.execute("PRAGMA table_info(memberships)");
    if (!columns.rows.some(row => row.name === "avatar_image_id")) {
      await tx.execute("ALTER TABLE memberships ADD COLUMN avatar_image_id TEXT REFERENCES avatar_images(id)");
    }
    await tx.execute("CREATE INDEX IF NOT EXISTS idx_memberships_avatar ON memberships(avatar_image_id)");
    // Enforce room ownership even for callers outside the application service.
    for (const operation of ["INSERT", "UPDATE OF avatar_image_id, room_id"] as const) {
      const name = operation === "INSERT" ? "insert" : "update";
      await tx.execute(`CREATE TRIGGER IF NOT EXISTS membership_avatar_room_${name}
        BEFORE ${operation} ON memberships
        WHEN NEW.avatar_image_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM avatar_images WHERE id = NEW.avatar_image_id AND room_id = NEW.room_id
        ) BEGIN SELECT RAISE(ABORT, 'Avatar belongs to a different room'); END`);
    }
    await tx.execute(`CREATE TRIGGER IF NOT EXISTS membership_avatar_cleanup
      AFTER DELETE ON memberships WHEN OLD.avatar_image_id IS NOT NULL
      BEGIN DELETE FROM avatar_images WHERE id = OLD.avatar_image_id
        AND NOT EXISTS (SELECT 1 FROM memberships WHERE avatar_image_id = OLD.avatar_image_id); END`);
    await tx.execute(`CREATE TRIGGER IF NOT EXISTS membership_avatar_replace_cleanup
      AFTER UPDATE OF avatar_image_id ON memberships
      WHEN OLD.avatar_image_id IS NOT NULL AND OLD.avatar_image_id IS NOT NEW.avatar_image_id
      BEGIN DELETE FROM avatar_images WHERE id = OLD.avatar_image_id
        AND NOT EXISTS (SELECT 1 FROM memberships WHERE avatar_image_id = OLD.avatar_image_id); END`);
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}
