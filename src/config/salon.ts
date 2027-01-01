/** The salon's own clock decides what "today" means, not the server's or the customer's. */
export const SALON_TIME_ZONE = "Asia/Dhaka";

/** Start times a customer can pick, in order. */
export const timeSlots = ["10:00", "11:30", "13:00", "14:30", "16:00"] as const;
export type TimeSlot = (typeof timeSlots)[number];

/** How far ahead a customer can ask for. */
const DAYS_AHEAD = 365;

const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: SALON_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** The date and time at the salon, as "2027-01-14" and "09:30". Both sort as text. */
export function salonNow(now = new Date()) {
  const part = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { today: `${part.year}-${part.month}-${part.day}`, time: `${part.hour}:${part.minute}` };
}

export function addDays(date: string, days: number) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** The first and last date a customer can ask for. */
export function bookableDates(now = new Date()) {
  const { today, time } = salonNow(now);
  return { today, time, lastDate: addDays(today, DAYS_AHEAD) };
}
