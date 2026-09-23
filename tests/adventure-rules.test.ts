import { describe, expect, it } from "vitest";
import { capAtVillain } from "@/lib/season-rules";
import { calculateBasePosition, calculateFinalPosition } from "@/lib/roll-rules";
import { boardCoordinates } from "@/lib/board";

describe("castle season rules",()=>{
  it("blocks rolls and accelerations before the villain",()=>{
    expect(capAtVillain(calculateBasePosition(32,6),false)).toBe(34);
    expect(capAtVillain(calculateFinalPosition(33,{number:33,type:"accelerate",effect:"move",value:2}),false)).toBe(34);
    expect(capAtVillain(38,true)).toBe(38);
    expect(capAtVillain(72,true)).toBe(70);
  });
  it("aligns every chapter with its own illustration band",()=>{
    for(let chapter=0;chapter<7;chapter++){
      const points=boardCoordinates.slice(chapter*10,chapter*10+10);
      expect(points).toHaveLength(10);
      expect(new Set(points.map(p=>p.y))).toEqual(new Set([93-chapter*13]));
    }
  });
});
