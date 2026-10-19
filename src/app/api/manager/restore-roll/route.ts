import { z } from "zod";
import { apiError, assertSameOrigin, HttpError } from "@/lib/http";
import { requireRole } from "@/lib/session";
import { restoreExpiredRoll } from "@/lib/roll-restoration";

const schema = z.object({ creditId: z.string().uuid() });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const viewer = await requireRole(["owner", "manager"]);
    const body = await request.json().catch(() => { throw new HttpError(400, "Некорректный запрос."); });
    const { creditId } = schema.parse(body);
    return Response.json(await restoreExpiredRoll(viewer, creditId));
  } catch (error) {
    return apiError(error);
  }
}
