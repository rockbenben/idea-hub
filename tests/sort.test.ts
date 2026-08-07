import { describe, it, expect } from 'vitest';
import { compareItems, type Item } from '../web/src/api';

const item = (id: number, status: string, number: string | null = null) =>
  ({ id, status, number }) as Item;

describe('compareItems', () => {
  it('puts the newest rejected item first (rejected items never have a number)', () => {
    const ids = [item(1, 'rejected'), item(7, 'rejected'), item(4, 'rejected')]
      .sort(compareItems)
      .map((i) => i.id);
    expect(ids).toEqual([7, 4, 1]);
  });

  it('ranks in_progress before queued before delivered/rejected', () => {
    const statuses = [
      item(1, 'delivered', '001'),
      item(2, 'rejected'),
      item(3, 'queued'),
      item(4, 'in_progress', '002'),
    ]
      .sort(compareItems)
      .map((i) => i.status);
    expect(statuses.slice(0, 2)).toEqual(['in_progress', 'queued']);
  });

  it('sorts numbered items by number descending, unnumbered last', () => {
    const ids = [item(1, 'delivered', '003'), item(2, 'rejected'), item(3, 'delivered', '011')]
      .sort(compareItems)
      .map((i) => i.id);
    expect(ids).toEqual([3, 1, 2]);
  });
});
