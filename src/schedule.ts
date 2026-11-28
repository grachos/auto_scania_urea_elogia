/** Returns true when REPORT_HOURS is empty or the current hour in `tz` is listed (e.g. "0,4,8,12,16,20"). */
export function isReportHour(hoursCsv: string | undefined, tz: string, now: Date = new Date()): boolean {
  const hours = (hoursCsv ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  if (!hours.length) return true;
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hours.includes(h);
}

const parseHours = (csv: string | undefined) => (csv ?? '').split(',').map((x) => x.trim()).filter(Boolean).map(Number);

/** Most recent top-of-hour (in `tz`) at or before `now` whose hour is listed in REPORT_HOURS; null if none in the last 48 h. */
export function lastSlot(hoursCsv: string | undefined, tz: string, now: Date = new Date()): Date | null {
  const hours = parseHours(hoursCsv);
  if (!hours.length) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
  for (let k = 0; k < 48; k++) {
    const t = new Date(now.getTime() - k * 3600_000);
    const [m, sec] = parts.format(t).split(':').map(Number);
    const top = new Date(t.getTime() - (m * 60 + sec) * 1000 - t.getMilliseconds());
    if (isReportHour(hoursCsv, tz, top)) return top;
  }
  return null;
}

/**
 * Run when the latest scheduled slot (REPORT_HOURS in `tz`) has no successful run yet.
 * This both gates off-hours calls and recovers a slot whose hourly call was missed.
 */
export function shouldSend(hoursCsv: string | undefined, tz: string, lastOk: Date | null, now: Date = new Date()): boolean {
  if (!parseHours(hoursCsv).length) return true;
  const slot = lastSlot(hoursCsv, tz, now);
  return !!slot && (!lastOk || lastOk.getTime() < slot.getTime());
}
