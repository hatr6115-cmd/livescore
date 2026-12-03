export function addDaysKey(dateKey: string, deltaDays: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + deltaDays)).toISOString().slice(0, 10);
}

export function dateKeyAtOffset(utcMs: number, offsetMinutes: number): string {
  return new Date(utcMs + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

export function midnightUtc(dateKey: string, offsetMinutes: number): number {
  return Date.parse(`${dateKey}T00:00:00Z`) - offsetMinutes * 60_000;
}

export function localOffsetMinutes(): number {
  return -new Date().getTimezoneOffset();
}
