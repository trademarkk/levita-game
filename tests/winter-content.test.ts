import { describe, expect, it } from "vitest";
import { achievementCatalog, chapterDefinitions } from "@/lib/achievement-catalog";
import { avatars, getAvatar } from "@/lib/avatars";
import { artifacts } from "@/lib/artifacts";
import { winterCopy } from "@/lib/winter-copy";
import legacy from "@/lib/legacy-storybook.json";
import { WINTER_TITLE } from "@/lib/winter-theme";

describe("winter presentation preserves game contracts", () => {
  it("keeps every achievement key, target and cosmetic tier", () => {
    expect(achievementCatalog.map(({ key, target, kind, cosmeticTier }) => ({ key, target, kind, cosmeticTier })))
      .toEqual(legacy.achievementCatalog.map(({ key, target, kind, cosmeticTier }) => ({ key, target, kind, cosmeticTier })));
    expect(achievementCatalog).toHaveLength(30);
  });
  it("uses wizard characters, winter chapters and collectibles throughout the current content", () => {
    expect(WINTER_TITLE).toBe("LEVITA: книга о Гарри Поттере");
    expect(avatars[0].name).toBe("Гарри Поттер");
    expect(avatars.some(avatar => avatar.name === "Гермиона Грейнджер")).toBe(true);
    const text = JSON.stringify({ achievementCatalog, chapterDefinitions, avatars, artifacts });
    expect(text).not.toMatch(/Малефисент|Дисне|Микки|Эльза|Рапунцель|Моана|Аграба|Замок Великих/);
    expect(chapterDefinitions.map(chapter => chapter.to)).toEqual([10, 20, 30, 40, 50, 60, 70]);
    expect(artifacts.map(artifact => artifact.at)).toEqual([10, 20, 30, 40, 50, 60, 70]);
  });
  it("renames existing task copy without changing requirements and remains stable on retries", () => {
    const before = "Фото нашей истории\nС согласия клиента сделай совместное фото после занятия и отправь в общий чат.";
    const after = winterCopy(before);
    expect(after).toBe(before.replace("Фото нашей истории", "Колдография из Хогвартса"));
    expect(winterCopy(after)).toBe(after);
  });
  it("resolves legacy saved avatar keys for still-valid sessions", () => {
    expect(getAvatar("elsa").key).toBe("harry");
    expect(getAvatar("mickey").key).toBe("snape");
    expect(getAvatar("hermione").name).toBe("Гермиона Грейнджер");
  });
});
