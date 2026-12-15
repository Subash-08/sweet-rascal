'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Filter, X } from 'lucide-react';

type FilterChip = { label: string; remove: () => void };

export function ReportFilterButton({ chips, open, onClick }: { chips: FilterChip[]; open: boolean; onClick: () => void }) {
  return <button type="button" className="btn secondary report-filter-button" aria-haspopup="dialog" aria-expanded={open} onClick={onClick}>
    <Filter size={16} aria-hidden="true" />Filters{chips.length > 0 ? ` (${chips.length})` : ''}
  </button>;
}

export function ReportFilterChips({ chips }: { chips: FilterChip[] }) {
  if (!chips.length) return null;
  return <div className="report-filter-chips" aria-label="Applied filters">{chips.map(chip =>
    <button type="button" key={chip.label} onClick={chip.remove} aria-label={'Remove filter ' + chip.label}>
      {chip.label}<X size={14} aria-hidden="true" />
    </button>)}</div>;
}

export function ReportFilterDrawer<T extends { from: string; to: string }>({ initial, defaults, close, apply, children }: {
  initial: T; defaults: T; close: () => void; apply: (form: FormData) => void; children: (values: T) => ReactNode;
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reset, setReset] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) {
      node.showModal();
      node.querySelector<HTMLInputElement>('input[name="from"]')?.focus();
    }
  }, []);
  function dismiss() {
    dialog.current?.close();
    close();
  }
  return <dialog ref={dialog} className="report-filter-drawer" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); dismiss(); }}
    onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <form onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const from = String(form.get('from')), to = String(form.get('to'));
      if (from > to) { setError('The start date must be on or before the end date.'); return; }
      if (Date.parse(to) - Date.parse(from) > 365 * 86_400_000) { setError('Choose a range of 366 days or fewer.'); return; }
      apply(form);
      dismiss();
    }}>
      <header><h2 id={title}>Report filters</h2><button type="button" className="icon-button" onClick={dismiss} aria-label="Close filters"><X size={20} aria-hidden="true" /></button></header>
      <div className="report-filter-body" key={reset} onChange={() => { if (error) setError(''); }}>
        {children(reset ? defaults : initial)}
        <p className="ch-hint">Choose up to 366 days. Dates use restaurant time (IST).</p>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <footer><button type="button" className="btn secondary" onClick={() => { setReset(value => value + 1); setError(''); }}>Reset filters</button>
        <button type="submit" className="btn primary">Apply filters</button></footer>
    </form>
  </dialog>;
}
