import { z } from "zod";
import { apiError, assertSameOrigin, HttpError } from "@/lib/http";
import { createRoomPlayerWithAvatar, removeRoomPlayer } from "@/lib/rooms";
import { requireRole } from "@/lib/session";
import { prepareAvatar } from "@/lib/avatar-images";
import { AVATAR_INPUT_LIMIT, DEFAULT_AVATAR_CROP } from "@/lib/avatar-upload";

export const runtime = "nodejs";

const schema = z.object({
  displayName: z.string().trim().min(2).max(60),
  branch: z.string().trim().max(60).optional().nullable(),
  avatarKey: z.string().trim().min(2).max(40),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const viewer = await requireRole(["owner", "manager"]);
    let image;
    let rawInput;
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (Number(request.headers.get("content-length")) > AVATAR_INPUT_LIMIT + 64 * 1024) throw new HttpError(413, "Изображение слишком большое.");
      const form = await request.formData();
      const file = form.get("avatar");
      if (!(file instanceof File)) throw new HttpError(400, "Выберите изображение для аватара.");
      const cropText = form.get("crop");
      let crop: unknown = DEFAULT_AVATAR_CROP;
      if (typeof cropText === "string") {
        try { crop = JSON.parse(cropText); } catch { throw new HttpError(400, "Настройки обрезки некорректны."); }
      }
      rawInput = { displayName: form.get("displayName"), branch: form.get("branch") || null, avatarKey: "custom" };
      image = await prepareAvatar(file, crop);
    } else {
      try { rawInput = await request.json(); } catch { throw new HttpError(400, "Некорректные данные запроса."); }
    }
    const input = schema.parse(rawInput);
    const player = await createRoomPlayerWithAvatar(viewer, input, image);
    const origin = new URL(request.url).origin;
    return Response.json({ ...player, roomUrl: new URL(`/room/${player.roomSlug}`, origin).toString() });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const viewer = await requireRole(["owner", "manager"]);
    let body: unknown;
    try { body = await request.json(); } catch { throw new HttpError(400, "Некорректные данные запроса."); }
    const { membershipId } = z.object({ membershipId: z.string().trim().min(1).max(100) }).parse(body);
    return Response.json(await removeRoomPlayer(viewer, membershipId));
  } catch (error) {
    return apiError(error);
  }
}
