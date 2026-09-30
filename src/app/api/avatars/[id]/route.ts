import { query } from "@/lib/db";
import { apiError, HttpError } from "@/lib/http";
import { requireViewer } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const viewer = await requireViewer();
    const { id } = await context.params;
    const result = await query(`SELECT ai.sha256 FROM avatar_images ai
      JOIN memberships m ON m.avatar_image_id = ai.id AND m.room_id = ai.room_id
      WHERE ai.id = ? AND ai.room_id = ? AND m.is_active = 1 LIMIT 1`, [id, viewer.roomId]);
    const image = result.rows[0];
    if (!image) throw new HttpError(404, "Аватар не найден в этой комнате.");
    const headers = {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-cache",
      "Vary": "Cookie",
      "ETag": `"${String(image.sha256)}"`,
      "X-Content-Type-Options": "nosniff",
    };
    if (request.headers.get("if-none-match") === headers.ETag) return new Response(null, { status: 304, headers });
    const content = await query(`SELECT ai.content FROM avatar_images ai
      JOIN memberships m ON m.avatar_image_id = ai.id AND m.room_id = ai.room_id
      WHERE ai.id = ? AND ai.room_id = ? AND m.is_active = 1 LIMIT 1`, [id, viewer.roomId]);
    if (!content.rows[0]) throw new HttpError(404, "Аватар не найден в этой комнате.");
    return new Response(new Uint8Array(content.rows[0].content as ArrayBuffer), { headers });
  } catch (error) {
    return apiError(error);
  }
}
