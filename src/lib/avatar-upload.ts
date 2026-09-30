export const AVATAR_INPUT_LIMIT = 5 * 1024 * 1024;
export const AVATAR_STORAGE_LIMIT = 200 * 1024;
export const AVATAR_SIDE = 512;
export const AVATAR_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"];
export type AvatarCrop = { zoom: number; x: number; y: number };
export const DEFAULT_AVATAR_CROP: AvatarCrop = { zoom: 1, x: 0.5, y: 0.5 };

export function avatarImageUrl(id: string | null | undefined) {
  return id ? `/api/avatars/${encodeURIComponent(id)}` : null;
}

export function avatarCropRect(width: number, height: number, crop: AvatarCrop) {
  const size = Math.max(1, Math.floor(Math.min(width, height) / crop.zoom));
  return {
    left: Math.round((width - size) * crop.x),
    top: Math.round((height - size) * crop.y),
    width: size,
    height: size,
  };
}
