import { dayOffset } from '../lib/history';
import { Field } from './ui';

type DateRange = { from: string; to: string };

export function ReportDatePresets({ today, from, to, onChange, onCustom }: DateRange & {
  today: string;
  onChange: (range: DateRange) => void;
  onCustom: () => void;
}) {
  const month = today.slice(0, 8) + '01';
  const lastMonthEnd = dayOffset(month, -1);
  const yesterday = dayOffset(today, -1);
  const ranges = [
    { label: 'Today', from: today, to: today },
    { label: 'Yesterday', from: yesterday, to: yesterday },
    { label: 'Last 7 days', from: dayOffset(today, -6), to: today },
    { label: 'Last 30 days', from: dayOffset(today, -29), to: today },
    { label: 'This month', from: month, to: today },
    { label: 'Last month', from: lastMonthEnd.slice(0, 8) + '01', to: lastMonthEnd },
  ];
  const active = ranges.findIndex(range => range.from === from && range.to === to);
  return <Field label="Date range"><select value={active < 0 ? '' : String(active)} onChange={event => {
    if (!event.target.value) { onCustom(); return; }
    const range = ranges[Number(event.target.value)];
    if (range) onChange({ from: range.from, to: range.to });
  }}>
    <option value="">Custom dates</option>
    {ranges.map((range, index) => <option key={range.label} value={index}>{range.label}</option>)}
  </select></Field>;
}
