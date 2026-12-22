import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ screen: {} }));

const { computeAutoZoom, computeInitialBounds, normalizeZoomPreference, nextZoomStep, zoomShortcutOf } = await import('./displayZoom');

describe('computeAutoZoom', () => {
  it('keeps 100 % when the layout fits', () => {
    expect(computeAutoZoom({ width: 1920, height: 1040 })).toBe(1);
    // 1920×1080 at 125 %
    expect(computeAutoZoom({ width: 1536, height: 824 })).toBe(1);
  });

  it('zooms out on scaled screens', () => {
    // 1920×1080 at 150 % with a taskbar: 1280×690 logical pixels
    expect(computeAutoZoom({ width: 1280, height: 690 })).toBe(0.95);
    // 1366×768 at 125 %
    expect(computeAutoZoom({ width: 1093, height: 574 })).toBe(0.8);
  });

  it('never goes below the readable minimum', () => {
    // 1920×1080 at 200 %
    expect(computeAutoZoom({ width: 960, height: 500 })).toBe(0.7);
    // 1366×768 at 175 %
    expect(computeAutoZoom({ width: 780, height: 410 })).toBe(0.67);
  });

  it('ignores invalid sizes', () => {
    expect(computeAutoZoom({ width: 0, height: 0 })).toBe(1);
  });
});

describe('computeInitialBounds', () => {
  it('centers 1280×800 on a large screen', () => {
    const b = computeInitialBounds({ x: 0, y: 0, width: 1920, height: 1040 });
    expect(b).toMatchObject({ x: 320, y: 120, width: 1280, height: 800, maximize: false });
  });

  it('fits small work areas and maximizes', () => {
    const b = computeInitialBounds({ x: 0, y: 0, width: 1280, height: 690 });
    expect(b.height).toBe(690);
    expect(b.minHeight).toBe(560);
    expect(b.maximize).toBe(true);
    const tiny = computeInitialBounds({ x: 0, y: 0, width: 760, height: 500 });
    expect(tiny.minWidth).toBe(760);
    expect(tiny.minHeight).toBe(500);
  });
});

describe('normalizeZoomPreference', () => {
  it('accepts auto and clamps numbers', () => {
    expect(normalizeZoomPreference('auto')).toBe('auto');
    expect(normalizeZoomPreference(undefined)).toBe('auto');
    expect(normalizeZoomPreference(1.25)).toBe(1.25);
    expect(normalizeZoomPreference(5)).toBe(2);
    expect(normalizeZoomPreference(0.1)).toBe(0.5);
  });
});

describe('zoom shortcuts', () => {
  const key = (k: string, extra: Record<string, boolean> = {}) => ({ type: 'keyDown', key: k, control: true, ...extra });

  it('recognizes Ctrl + / Ctrl − / Ctrl 0 on German and US layouts', () => {
    expect(zoomShortcutOf(key('+'))).toBe(1);
    expect(zoomShortcutOf(key('='))).toBe(1);
    expect(zoomShortcutOf(key('-'))).toBe(-1);
    expect(zoomShortcutOf(key('0'))).toBe(0);
    expect(zoomShortcutOf({ type: 'keyDown', key: '+', meta: true })).toBe(1);
  });

  it('ignores everything else', () => {
    expect(zoomShortcutOf({ type: 'keyDown', key: '+' })).toBeNull();
    expect(zoomShortcutOf(key('+', { alt: true }))).toBeNull(); // AltGr combinations
    expect(zoomShortcutOf({ ...key('+'), type: 'keyUp' })).toBeNull();
    expect(zoomShortcutOf(key('s'))).toBeNull();
  });

  it('steps from any factor, also from the automatic one', () => {
    expect(nextZoomStep(1, 1)).toBe(1.1);
    expect(nextZoomStep(0.85, 1)).toBe(0.9);
    expect(nextZoomStep(0.85, -1)).toBe(0.8);
    expect(nextZoomStep(2, 1)).toBe(2);
    expect(nextZoomStep(0.5, -1)).toBe(0.5);
  });
});
