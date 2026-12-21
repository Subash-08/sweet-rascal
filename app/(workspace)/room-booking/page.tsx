import RoomBooking from "../../../modules/room-booking/room-booking";
import { bookingSampleData } from "../../../modules/room-booking/booking-data";

import { databaseConfigured } from "../../../lib/server/database";
export const metadata = { title: "Room booking | Sweet Rascal" };
export const dynamic = "force-dynamic";

export default function RoomBookingPage() {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return <RoomBooking initial={databaseConfigured() ? { rooms: [], contacts: [], bookings: [] } : bookingSampleData(today)} today={today} connected={databaseConfigured()} />;
}

