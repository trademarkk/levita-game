export function VillainPortrait({ defeated=false }: { defeated?: boolean }) {
  return <span className={`villain-portrait${defeated ? " defeated" : ""}`} role="img" aria-label={defeated ? "Малефисента побеждена" : "Малефисента"} />;
}
