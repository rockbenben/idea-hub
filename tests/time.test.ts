import { describe, it, expect } from 'vitest';
import { fmtDate, fmtDateTime, ADMIN_TZ } from '../web/src/time';

describe('stored-UTC → display timezone', () => {
  it('renders in the requested timezone, crossing the day boundary', () => {
    expect(fmtDateTime('2026-08-05 23:30:00', ADMIN_TZ)).toBe('2026-08-06 07:30');
    expect(fmtDate('2026-08-05 23:30:00', ADMIN_TZ)).toBe('2026-08-06');
    expect(fmtDateTime('2026-08-05 23:30:00', 'UTC')).toBe('2026-08-05 23:30');
    expect(fmtDateTime('2026-08-05 23:30:00', 'America/New_York')).toBe('2026-08-05 19:30');
  });

  it('defaults to the viewer own timezone', () => {
    const local = new Date('2026-08-05T23:30:00Z').toLocaleString('sv-SE').slice(0, 16);
    expect(fmtDateTime('2026-08-05 23:30:00')).toBe(local);
  });

  it('passes date-only and unparseable values through', () => {
    expect(fmtDate('2026-08-06', ADMIN_TZ)).toBe('2026-08-06');
    expect(fmtDateTime('2026-08-06')).toBe('2026-08-06');
    expect(fmtDateTime('not a date')).toBe('not a date');
  });
});
