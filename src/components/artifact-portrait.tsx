import { artifacts } from "@/lib/artifacts";

export function ArtifactPortrait({ index, className="" }: { index: number; className?: string }) {
  return <span className={`artifact-portrait ${className}`} role="img" aria-label={artifacts[index]?.name || "Корона тёмных чар"} style={{backgroundPosition:`${(index%4)/3*100}% ${Math.floor(index/4)*100}%`}}/>;
}
