'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

const tabs = [
  { id: 'sales', label: 'Sales' }, { id: 'refunds', label: 'Refunds' }, { id: 'activity', label: 'Activity' },
  { id: 'gst', label: 'GST' }, { id: 'daily', label: 'Day-wise' },
] as const;

export function ReportTabs({ active, from, to, day = to }: {
  active: typeof tabs[number]['id']; from: string; to: string; day?: string;
}) {
  const current = useSearchParams();
  return <nav className="chips ch-tabs report-tabs" aria-label="Report views">{tabs.map(({ id, label }) => {
    const selected = active === id;
    const params = selected ? current : id === 'daily' ? new URLSearchParams({ tab: id, day })
      : new URLSearchParams({ from, to, ...(id === 'sales' ? {} : { tab: id }) });
    return <Link key={id} className="btn secondary compact" href={'/reports?' + params} aria-current={selected ? 'page' : undefined}>{label}</Link>;
  })}</nav>;
}
