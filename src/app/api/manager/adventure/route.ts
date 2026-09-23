import { z } from "zod";
import { apiError, assertSameOrigin } from "@/lib/http";
import { requireRole } from "@/lib/session";
import { getAdventureState, updateVillain } from "@/lib/adventure";

const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("target"),target:z.number().int().min(1).max(100000000)}),
  z.object({action:z.literal("defeat")}),
]);
export async function GET(){try{return Response.json(await getAdventureState(await requireRole(["owner","manager"])));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{
  assertSameOrigin(request);
  const viewer=await requireRole(["owner","manager"]), input=schema.parse(await request.json());
  return Response.json(await updateVillain(viewer,input.action,input.action==="target"?input.target:undefined));
}catch(e){return apiError(e);}}
