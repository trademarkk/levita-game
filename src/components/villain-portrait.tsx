export function VillainPortrait({ defeated=false }: { defeated?: boolean }) {
  return <span className={`villain-portrait${defeated ? " defeated" : ""}`} role="img" aria-label={defeated ? "Волан-де-Морт побеждён" : "Волан-де-Морт"} />;
}
