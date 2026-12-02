import { artifacts } from "@/lib/artifacts";

export function ArtifactPortrait({ index, className = "" }: { index: number; className?: string }) {
  return <span className={`artifact-portrait ${className}`} role="img"
    aria-label={artifacts[index]?.name || "Волшебный артефакт"}
    style={{ backgroundPosition: `${Math.max(0, Math.min(6, index)) / 6 * 100}% 50%` }} />;
}
