"use client";

import { BedDouble, ChevronLeft, ChevronRight } from "lucide-react";
import type { Booking, Room } from "./booking-types";
import {
  addDays,
  bookingTotals,
  dateLabel,
  money,
} from "./booking-calculations";
import styles from "./room-booking.module.css";

export default function BookingCalendar({
  rooms,
  bookings,
  start,
  today,
  move,
  open,
  create,
}: {
  rooms: Room[];
  bookings: Booking[];
  start: string;
  today: string;
  move: (day: string) => void;
  open: (booking: Booking) => void;
  create: (room: Room, day: string) => void;
}) {
  const days = Array.from({ length: 10 }, (_, index) => addDays(start, index));
  return (
    <section
      className={styles.calendarCard}
      aria-label="Room availability calendar"
    >
      <div className={styles.sectionHeader}>
        <div>
          <h2>Room availability</h2>
          <p>Select a stay to view details, or an empty date to book.</p>
        </div>
        <div className={styles.actions}>
          <button
            className={styles.iconButton}
            aria-label="Previous calendar dates"
            onClick={() => move(addDays(start, -7))}
          >
            <ChevronLeft size={18} />
          </button>
          <button className={styles.secondary} onClick={() => move(today)}>
            Today
          </button>
          <button
            className={styles.iconButton}
            aria-label="Next calendar dates"
            onClick={() => move(addDays(start, 7))}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div
        className={styles.calendarScroll}
        tabIndex={0}
        aria-label="Scrollable calendar dates"
      >
        <div className={styles.calendarGrid}>
          <div className={`${styles.calendarRoom} ${styles.calendarHeading}`}>
            Room / status
          </div>
          <div className={styles.calendarDates}>
            {days.map((day) => (
              <div key={day} data-today={day === today || undefined}>
                <span>
                  {new Date(day + "T12:00:00Z").toLocaleDateString("en-IN", {
                    weekday: "short",
                    timeZone: "UTC",
                  })}
                </span>
                <strong>{dateLabel(day)}</strong>
              </div>
            ))}
          </div>
          {rooms.map((room) => {
            const stays = bookings.filter(
              (booking) =>
                !["Cancelled", "No-show"].includes(booking.status) &&
                booking.roomId === room.id && booking.checkIn.slice(0, 10) < addDays(start, 10) && booking.checkOut.slice(0, 10) >= start,
            );
            return (
              <div key={room.id} className={styles.calendarRow}>
                <div className={styles.calendarRoom}>
                  <strong>
                    <BedDouble size={16} />
                    {room.name}
                  </strong>
                  <span>{money(room.rate)} / night</span>
                  <small
                    data-tone={
                      room.housekeeping === "Ready" ? "green" : "amber"
                    }
                  >
                    {room.housekeeping}
                  </small>
                </div>
                <div className={styles.calendarTrack}>
                  {days.map((day) => (
                    <button
                      key={day}
                      className={styles.calendarCell}
                      data-today={day === today || undefined}
                      disabled={room.housekeeping === "Maintenance"}
                      aria-label={`Book ${room.name} on ${dateLabel(day)}`}
                      onClick={() => create(room, day)}
                    />
                  ))}
                  {room.housekeeping === "Maintenance" && (
                    <div className={styles.calendarBlocked}>
                      Room blocked for maintenance
                    </div>
                  )}
                  {stays.map((booking) => {
                    const first = Math.max(
                      0,
                      (Date.parse(
                        booking.checkIn + "+05:30",
                      ) -
                        Date.parse(start + "T00:00:00+05:30")) /
                        86_400_000,
                    );
                    const last = Math.min(
                      10,
                      Math.max(
                        first + 0.25,
                        (Date.parse(
                          booking.checkOut + "+05:30",
                        ) -
                          Date.parse(start + "T00:00:00+05:30")) /
                          86_400_000,
                      ),
                    );
                    return (
                      <button
                        key={booking.id}
                        className={styles.bookingBar}
                        data-status={booking.status}
                        style={{
                          left: `calc(${first * 10}% + 5px)`,
                          width: `calc(${(last - first) * 10}% - 10px)`,
                        }}
                        onClick={() => open(booking)}
                        aria-label={`${booking.guest.name}, ${room.name}, ${booking.status}, ${dateLabel(booking.checkIn)} to ${dateLabel(booking.checkOut)}`}
                      >
                        <strong>{booking.guest.name}</strong>
                        <small>{booking.status}</small>
                        <span className={styles.calendarPopover} role="tooltip">
                          {booking.guest.name}
                          <br />
                          {dateLabel(booking.checkIn)} –{" "}
                          {dateLabel(booking.checkOut)}
                          <br />
                          {booking.id}
                          <br />
                          Balance {money(bookingTotals(booking).balance)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className={styles.legend}>
        <span>
          <i data-tone="green" />
          Checked in
        </span>
        <span>
          <i data-tone="red" />
          Confirmed
        </span>
        <span>
          <i data-tone="gray" />
          Checked out
        </span>
        <span>Times follow IST</span>
      </div>
    </section>
  );
}
