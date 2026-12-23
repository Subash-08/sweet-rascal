'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { reportServiceSelection } from './report-service-options';

const tabs = [
  { id: 'daily', label: 'Day-wise' }, { id: 'sales', label: 'Sales' }, { id: 'refunds', label: 'Refunds' }, { id: 'activity', label: 'Activity' },
  { id: 'gst', label: 'GST' },
] as const;

export function ReportTabs({ active, from, to }: {
  active: typeof tabs[number]['id']; from: string; to: string;
}) {
  const current = useSearchParams();
  return <nav className="chips ch-tabs report-tabs" aria-label="Report views">{tabs.map(({ id, label }) => {
    const selected = active === id;
    const params = selected ? current : new URLSearchParams({ from, to, tab: id });
    const service = reportServiceSelection(current.get('service'));
    if (!selected && service && service !== 'all') params.set('service', service);
    return <Link key={id} className="btn secondary compact" href={'/reports?' + params} aria-current={selected ? 'page' : undefined}>{label}</Link>;
  })}</nav>;
}
