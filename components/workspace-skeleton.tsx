export function WorkspaceSkeleton({ label, layout = 'rows' }: { label: string; layout?: 'rows' | 'cards' | 'overview' }) {
  return <div role="status" className={`workspace-skeleton workspace-skeleton--${layout}`}>
    <span className="sr-only">{label}</span>
    {Array.from({ length: layout === 'rows' ? 5 : 4 }, (_, index) =>
      <div key={index} className="panel skeleton-block" aria-hidden="true"><span /><span /><span /></div>)}
  </div>;
}
