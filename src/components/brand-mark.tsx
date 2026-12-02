export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand-mark" aria-label="LEVITA — LEViTA: книга о Гарри Поттере">
      <span className="brand-sun" aria-hidden="true">♛</span>
      <span>
        <b>LEVITA</b>
        {!compact && <small>LEViTA: книга о Гарри Поттере</small>}
      </span>
    </div>
  );
}
