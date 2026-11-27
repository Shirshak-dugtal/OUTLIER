const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** The arena day is always a UTC calendar day. */
export function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseDateKey(dateKey: string): Date {
  if (!DATE_KEY_PATTERN.test(dateKey)) {
    throw new Error(`Invalid date key: ${dateKey}`);
  }
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || toDateKey(date) !== dateKey) {
    throw new Error(`Invalid date key: ${dateKey}`);
  }
  return date;
}

export function currentDateKey(now: Date = new Date()): string {
  return toDateKey(now);
}

export function nextUtcReset(now: Date = new Date()): Date {
  const reset = new Date(now);
  reset.setUTCHours(24, 0, 0, 0);
  return reset;
}

/** The submission window closes at the next 00:00 UTC. */
export function challengeClosesAt(dateKey: string): Date {
  return new Date(parseDateKey(dateKey).getTime() + DAY_MS);
}

export function isChallengeClosed(dateKey: string, now: Date = new Date()): boolean {
  return now.getTime() >= challengeClosesAt(dateKey).getTime();
}

export function isFutureDateKey(dateKey: string, now: Date = new Date()): boolean {
  return dateKey > currentDateKey(now);
}

export function shiftDateKey(dateKey: string, days: number): string {
  return toDateKey(new Date(parseDateKey(dateKey).getTime() + days * DAY_MS));
}

export function formatArenaDate(dateKey: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(parseDateKey(dateKey));
}
