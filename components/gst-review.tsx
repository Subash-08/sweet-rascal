import { Field } from './ui';

export function GstReviewField({ reason, onChange }: { reason?: string; onChange: (reason?: string) => void }) {
  return <fieldset className="gst-review-field">
    <legend>GST reporting</legend>
    <p className="hint">Check this to show the bill in the GST tab’s default view. UPI is checked automatically. For cash, check it when needed. All taxable bills are available in the full GST view.</p>
    <label className="check-field"><input type="checkbox" checked={reason !== undefined} onChange={event => onChange(event.target.checked ? '' : undefined)} /> Mark for GST review</label>
    {reason !== undefined && <Field label="Review reason (optional)"><input maxLength={240} value={reason} onChange={event => onChange(event.target.value)} /></Field>}
  </fieldset>;
}
