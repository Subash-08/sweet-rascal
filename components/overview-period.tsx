'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ListFilter } from 'lucide-react';
import { currentOverviewRange, moveOverviewRange, overviewPeriodLabel, overviewPeriods, validOverviewRange, type OverviewPeriod, type OverviewRange, type OverviewSelection } from '../lib/overview-period';
import styles from './overview-period.module.css';

const displayDay = (day: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(day + 'T12:00:00+05:30'));
export const overviewRangeLabel = ({ from, to }: OverviewRange) => from === to ? displayDay(to) : `${displayDay(from)} – ${displayDay(to)}`;

export function OverviewPeriodPicker({ label, selection, today, change, chart = false, following = false, follow }: {
  label: string; selection: OverviewSelection; today: string; change: (value: OverviewSelection) => void;
  chart?: boolean; following?: boolean; follow?: () => void;
}) {
  const [draft, setDraft] = useState(selection.range);
  const from = selection.range.from, to = selection.range.to;
  useEffect(() => { let active = true; queueMicrotask(() => { if (active) setDraft({ from, to }); }); return () => { active = false; }; }, [from, to]);
  const previous = moveOverviewRange(selection, -1, today), next = moveOverviewRange(selection, 1, today);
  const choose = (period: OverviewPeriod) => {
    const range = period === 'custom' ? selection.range : currentOverviewRange(period, today);
    setDraft(range); change({ period, range });
  };
  function shift(range: OverviewRange | undefined) { if (range) { setDraft(range); change({ ...selection, range }); } }
  return <section className={`${styles.panel} ${chart ? styles.chart : ''}`} aria-label={label}>
    <div className={styles.toolbar}>
    <strong className={styles.label}>{label}</strong>
    <div className={styles.switcher}>
      {!following && <button type="button" className={styles.arrow} aria-label={label + ' previous period'} title="Previous period" disabled={!previous} onClick={() => shift(previous)}><ChevronLeft size={20} aria-hidden="true" /></button>}
      <div className={styles.selectWrap}>
        <ListFilter size={19} className={styles.filterIcon} aria-hidden="true" />
        <select aria-label={label} value={chart && following ? 'overview' : selection.period}
          onChange={event => event.target.value === 'overview' ? follow?.() : choose(event.target.value as OverviewPeriod)}>
          {chart && <option value="overview">Same as overview</option>}
          {overviewPeriods.map(([key, text]) => <option value={key} key={key}>{key === 'year' ? 'Year (Apr–Mar)' : text}</option>)}
        </select>
        <ChevronDown size={16} className={styles.chevron} aria-hidden="true" />
      </div>
      {!following && <button type="button" className={styles.arrow} aria-label={label + ' next period'} title="Next period" disabled={!next} onClick={() => shift(next)}><ChevronRight size={20} aria-hidden="true" /></button>}
    </div>
    <div className={styles.dates} aria-live="polite"><span>{following ? 'Same as overview' : overviewPeriodLabel(selection)}</span><strong>{overviewRangeLabel(selection.range)}</strong><small>IST</small></div>
    {!following && selection.period !== 'custom' && JSON.stringify(selection.range) !== JSON.stringify(currentOverviewRange(selection.period, today))
      && <button type="button" className="text-button" onClick={() => choose(selection.period)}>Current period</button>}
    </div>
    {!following && selection.period === 'custom' && <form className={styles.custom} onSubmit={event => { event.preventDefault(); if (validOverviewRange(draft, today)) change({ period: 'custom', range: draft }); }}>
      <strong className={styles.customTitle}><ListFilter size={17} aria-hidden="true" />Custom dates</strong>
      <label>From<input aria-label={label + ' from'} type="date" required max={today} value={draft.from} onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
      <label>To<input aria-label={label + ' to'} type="date" required max={today} value={draft.to} onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
      <button className="btn secondary" disabled={!validOverviewRange(draft, today)}>Apply dates</button>
      {!validOverviewRange(draft, today) && <p className="error" role="alert">Choose up to 366 days ending on or before today.</p>}
    </form>}
  </section>;
}
