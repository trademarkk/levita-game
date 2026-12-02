/** Shared rules for the Castle season. Never use these values for roll TTLs. */
export const FINISH_CELL = 70;
export const VILLAIN_CELL = 35;
export const VILLAIN_STOP = VILLAIN_CELL - 1;
export { WINTER_TITLE as GAME_TITLE } from "@/lib/winter-theme";

export function capAtVillain(position: number, defeated: boolean) {
  return Math.min(defeated ? FINISH_CELL : VILLAIN_STOP, Math.max(0, position));
}
