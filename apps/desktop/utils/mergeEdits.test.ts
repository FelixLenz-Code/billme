import { describe, expect, it } from 'vitest';
import { isEqual, mergeEdits } from './mergeEdits';

describe('mergeEdits', () => {
  const base = { numbers: { next: 5, prefix: 'RE-' }, company: { name: 'A' }, list: [1, 2] };

  it('keeps values that changed elsewhere and applies the own edits', () => {
    const edited = { ...base, company: { name: 'B' } };
    const current = { ...base, numbers: { next: 8, prefix: 'RE-' } };
    expect(mergeEdits(base, edited, current)).toEqual({ ...base, numbers: { next: 8, prefix: 'RE-' }, company: { name: 'B' } });
  });

  it('lets the own edit win when both sides changed the same value', () => {
    const edited = { ...base, numbers: { next: 100, prefix: 'RE-' } };
    const current = { ...base, numbers: { next: 8, prefix: 'X-' } };
    expect(mergeEdits(base, edited, current).numbers).toEqual({ next: 100, prefix: 'X-' });
  });

  it('replaces arrays as a whole and adds new sections', () => {
    const edited = { ...base, list: [2], extra: { a: 1 } };
    expect(mergeEdits<Record<string, unknown>>(base, edited, base)).toEqual({ ...base, list: [2], extra: { a: 1 } });
  });

  it('treats missing and undefined keys as equal', () => {
    expect(isEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(isEqual([1, 2], [1])).toBe(false);
  });
});
