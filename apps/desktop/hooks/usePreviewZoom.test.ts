import { describe, expect, it } from 'vitest';
import { clampPreviewZoom, fitZoom, stepZoom } from './usePreviewZoom';

const A4 = { width: 794, height: 1123 };

describe('preview zoom', () => {
  it('fits the page width, but never enlarges past 100 %', () => {
    expect(fitZoom('width', { width: 700, height: 900 }, A4)).toBe(0.8);
    expect(fitZoom('width', { width: 2000, height: 900 }, A4)).toBe(1);
  });

  it('fits the whole page', () => {
    expect(fitZoom('page', { width: 1200, height: 700 }, A4)).toBe(0.57);
    expect(fitZoom('page', { width: 3000, height: 3000 }, A4)).toBe(2.61);
  });

  it('steps through fixed zoom levels from any value', () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(0.83, 1)).toBe(0.9);
    expect(stepZoom(0.83, -1)).toBe(0.8);
    expect(stepZoom(3, 1)).toBe(3);
    expect(stepZoom(0.25, -1)).toBe(0.25);
  });

  it('clamps', () => {
    expect(clampPreviewZoom(10)).toBe(3);
    expect(clampPreviewZoom(0.01)).toBe(0.25);
  });
});
