import { describe, it, expect, vi } from 'vitest';
import { isReportHour } from '../src/schedule.js';
import { createHandler } from '../api/cron/urea-report.js';

describe('isReportHour', () => {
  const tz = 'America/Bogota';
  it('empty list always runs', () => expect(isReportHour('', tz)).toBe(true));
  it('uses Bogotá hour, not UTC', () => {
    expect(isReportHour('0,4,8,12,16,20', tz, new Date('2026-11-28T01:00:00Z'))).toBe(true); // 20:00 Bogotá
    expect(isReportHour('0,4,8,12,16,20', tz, new Date('2026-11-28T00:00:00Z'))).toBe(false); // 19:00 Bogotá
    expect(isReportHour('0,4,8,12,16,20', tz, new Date('2026-11-28T05:00:00Z'))).toBe(true); // 00:00 Bogotá
  });
});

describe('handler schedule gate', () => {
  const res = () => { const r: any = {}; r.status = (n: number) => { r.code = n; return r; }; r.json = (b: unknown) => { r.body = b; }; return r; };
  const auth = { authorization: 'Bearer s' };
  it('skips without running when not a report hour', async () => {
    const run = vi.fn(async () => ({ status: 'ok' as const }));
    const r = res();
    await createHandler(() => ({}) as any, run, () => 's', () => false)({ headers: auth }, r);
    expect(r.body).toMatchObject({ status: 'skipped' });
    expect(run).not.toHaveBeenCalled();
  });
  it('force=1 bypasses the gate', async () => {
    const run = vi.fn(async () => ({ status: 'ok' as const, rows: [] }));
    const r = res();
    await createHandler(() => ({}) as any, run, () => 's', () => false)({ headers: auth, url: '/api/cron/urea-report?force=1' }, r);
    expect(run).toHaveBeenCalled();
  });
});

import { lastSlot, shouldSend } from '../src/schedule.js';
import { memoryRepo } from '../src/db/repo.js';

describe('lastSlot / shouldSend (catch-up)', () => {
  const tz = 'America/Bogota';
  const H = '0,4,8,12,16,20';
  const at = (bogota: string) => new Date(bogota + '-05:00');
  it('lastSlot is the latest listed top-of-hour in tz', () => {
    expect(lastSlot(H, tz, at('2026-11-28T12:19:00'))?.toISOString()).toBe(at('2026-11-28T12:00:00').toISOString());
    expect(lastSlot(H, tz, at('2026-11-28T13:05:00'))?.toISOString()).toBe(at('2026-11-28T12:00:00').toISOString());
    expect(lastSlot(H, tz, at('2026-11-28T00:30:00'))?.toISOString()).toBe(at('2026-11-28T00:00:00').toISOString());
    expect(lastSlot('', tz)).toBeNull();
  });
  it('sends at the slot when nothing was sent yet', () => {
    expect(shouldSend(H, tz, at('2026-11-28T08:00:05'), at('2026-11-28T12:00:10'))).toBe(true);
  });
  it('recovers a missed slot on the next hourly call', () => {
    expect(shouldSend(H, tz, at('2026-11-28T08:00:05'), at('2026-11-28T13:00:10'))).toBe(true);
  });
  it('does not send again once the slot already has a successful run', () => {
    expect(shouldSend(H, tz, at('2026-11-28T12:00:05'), at('2026-11-28T13:00:10'))).toBe(false);
    expect(shouldSend(H, tz, at('2026-11-28T12:19:00'), at('2026-11-28T12:40:00'))).toBe(false);
  });
  it('sends when there is no run history; empty REPORT_HOURS always sends', () => {
    expect(shouldSend(H, tz, null, at('2026-11-28T10:00:00'))).toBe(true);
    expect(shouldSend('', tz, new Date(), new Date())).toBe(true);
  });
  it('memoryRepo.lastOkRun ignores dry-runs and failures', async () => {
    const r = memoryRepo();
    const a = (await r.startRun(new Date('2026-11-28T10:00:00Z')))!; await r.finishRun(a, 'ok', '68 vehicles');
    const b = (await r.startRun(new Date('2026-11-28T11:00:00Z')))!; await r.finishRun(b, 'ok', 'dry-run');
    const c = (await r.startRun(new Date('2026-11-28T12:00:00Z')))!; await r.finishRun(c, 'error', 'boom');
    expect((await r.lastOkRun())?.toISOString()).toBe('2026-11-28T10:00:00.000Z');
  });
});

describe('handler default gate', () => {
  const res = () => { const r: any = {}; r.status = (n: number) => { r.code = n; return r; }; r.json = (b: unknown) => { r.body = b; }; return r; };
  it('skips with a report-due check against the repo when slot already sent', async () => {
    const run = vi.fn(async () => ({ status: 'ok' as const }));
    const repo = { lastOkRun: async () => new Date(Date.now() + 60_000) } as any; // a run newer than any slot
    const r = res();
    await createHandler(() => ({ repo }) as any, run, () => 's')({ headers: { authorization: 'Bearer s' } }, r);
    expect(r.body).toMatchObject({ status: 'skipped' });
    expect(run).not.toHaveBeenCalled();
  });
  it('runs when the latest slot has no successful run', async () => {
    const run = vi.fn(async () => ({ status: 'ok' as const, rows: [] }));
    const repo = { lastOkRun: async () => null } as any;
    const r = res();
    await createHandler(() => ({ repo }) as any, run, () => 's')({ headers: { authorization: 'Bearer s' } }, r);
    expect(run).toHaveBeenCalled();
  });
});
