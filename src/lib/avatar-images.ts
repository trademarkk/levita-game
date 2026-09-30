import "server-only";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { z } from "zod";
import { HttpError } from "@/lib/http";
import { AVATAR_CONTENT_TYPES, AVATAR_INPUT_LIMIT, AVATAR_STORAGE_LIMIT, AVATAR_SIDE, avatarCropRect, DEFAULT_AVATAR_CROP } from "@/lib/avatar-upload";

export const avatarCropSchema = z.object({
  zoom: z.number().finite().min(1).max(3),
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
});

export type PreparedAvatar = { content: Buffer; sha256: string };

export async function prepareAvatar(file: File, requestedCrop: unknown = DEFAULT_AVATAR_CROP): Promise<PreparedAvatar> {
  if (!file.size || file.size > AVATAR_INPUT_LIMIT) throw new HttpError(400, "Выберите изображение размером до 5 МБ.");
  if (!AVATAR_CONTENT_TYPES.includes(file.type)) throw new HttpError(400, "Поддерживаются JPG, PNG и WebP.");
  const crop = avatarCropSchema.parse(requestedCrop);
  const source = Buffer.from(await file.arrayBuffer());
  try {
    const image = sharp(source, { limitInputPixels: 25_000_000, animated: false, failOn: "warning" });
    const metadata = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format || "") || !metadata.width || !metadata.height) {
      throw new HttpError(400, "Файл должен содержать изображение JPG, PNG или WebP.");
    }
    if ((metadata.pages || 1) > 1) throw new HttpError(400, "Выберите статичное изображение без анимации.");
    // Apply orientation before cropping; remove EXIF and other source metadata.
    const oriented = await image.rotate().toBuffer({ resolveWithObject: true });
    const rectangle = avatarCropRect(oriented.info.width, oriented.info.height, crop);
    for (const quality of [85, 75, 60, 45]) {
      const content = await sharp(oriented.data).extract(rectangle)
        .resize(AVATAR_SIDE, AVATAR_SIDE).webp({ quality, effort: 4 }).toBuffer();
      if (content.length <= AVATAR_STORAGE_LIMIT) {
        return { content, sha256: createHash("sha256").update(content).digest("hex") };
      }
    }
    throw new HttpError(400, "Не удалось уменьшить изображение. Выберите другую картинку.");
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "Не удалось прочитать изображение. Выберите исправный JPG, PNG или WebP до 25 мегапикселей.");
  }
}
