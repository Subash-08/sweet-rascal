export function ReportServiceOptions() {
  return <>
    <option value="all">All services</option>
    <option value="Dine-in">Dine-in</option>
    <option value="Room guest food">Room guest food</option>
    <option value="Room booking">Room booking</option>
  </>;
}

export function reportServiceSelection(value: string | null) {
  return value === 'Parcel' || !value ? 'all' : value;
}
