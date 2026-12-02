import { winterHeroes, previousHeroKeys } from "@/lib/winter-theme";

export const avatars = winterHeroes.map(([key, name, color], index) => ({
  key, name, color, column: index % 4, row: Math.floor(index / 4),
}));

// Resolve old saved keys without invalidating existing sessions. New selections use winter keys.
export function getAvatar(key: string) {
  return avatars.find(avatar => avatar.key === key)
    || avatars[previousHeroKeys.indexOf(key)]
    || avatars[0];
}
