import { describe,it,expect } from "vitest";
import { avatars } from "@/lib/avatars";
import { artifacts } from "@/lib/artifacts";
import { achievementCatalog,chapterDefinitions } from "@/lib/achievement-catalog";
import { boardCoordinates } from "@/lib/board";

describe("storybook content contracts",()=>{
  it("has twenty unique portrait slots",()=>{
    expect(avatars).toHaveLength(20);
    expect(new Set(avatars.map(a=>a.key)).size).toBe(20);
    expect(new Set(avatars.map(a=>`${a.column}:${a.row}`)).size).toBe(20);
    expect(Math.max(...avatars.map(a=>a.row))).toBe(4);
  });
  it("aligns seven ten-cell chapters with collectible milestones",()=>{
    expect(chapterDefinitions).toHaveLength(7);expect(artifacts).toHaveLength(7);
    chapterDefinitions.forEach((chapter,index)=>{
      expect(chapter.from).toBe(index*10+1);expect(chapter.to).toBe((index+1)*10);
      expect(new Set(boardCoordinates.slice(index*10,index*10+10).map(p=>p.y)).size).toBe(1);
      expect(achievementCatalog.find(a=>a.key===artifacts[index].achievement)?.target).toBe(chapter.to);
    });
  });
});
