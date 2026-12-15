export function GstReviewField({ reason, onChange }: { reason?: string; onChange: (reason?: string) => void }) {
  return <label className="check-field gst-review-field">
    <input type="checkbox" checked={reason !== undefined} onChange={event => onChange(event.target.checked ? '' : undefined)} />
    Bill
  </label>;
}
