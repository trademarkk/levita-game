export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand-mark" aria-label="LEVITA — Через тернии к звёздам: Путь великих">
      <span className="brand-sun" aria-hidden="true">♛</span>
      <span>
        <b>LEVITA</b>
        {!compact && <small>Через тернии к звёздам: Путь великих</small>}
      </span>
    </div>
  );
}
