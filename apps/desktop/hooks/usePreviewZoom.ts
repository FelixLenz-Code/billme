import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// Zoom for a read-only page preview (document editor). 'width' and 'page' follow
// the size of the scroll area; a number is a fixed zoom.
export type PreviewZoomMode = 'width' | 'page' | number;

export const PREVIEW_MIN_ZOOM = 0.25;
export const PREVIEW_MAX_ZOOM = 3;
export const PREVIEW_ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

export const clampPreviewZoom = (z: number) =>
  Math.min(PREVIEW_MAX_ZOOM, Math.max(PREVIEW_MIN_ZOOM, Math.round(z * 100) / 100));

/** Zoom that fits the page into the free area (minus padding). */
export const fitZoom = (
  mode: 'width' | 'page',
  area: { width: number; height: number },
  page: { width: number; height: number },
  padding = 64,
): number => {
  const byWidth = (area.width - padding) / page.width;
  const byHeight = (area.height - padding) / page.height;
  const z = mode === 'width' ? byWidth : Math.min(byWidth, byHeight);
  // Fit-to-width never enlarges past 100 %: the page would look blown up.
  return clampPreviewZoom(Math.min(mode === 'width' ? 1 : PREVIEW_MAX_ZOOM, z > 0 ? z : 1));
};

/** Next zoom step in a direction, starting from any value. */
export const stepZoom = (current: number, direction: 1 | -1): number => {
  if (direction > 0) {
    return PREVIEW_ZOOM_STEPS.find((s) => s > current + 0.001) ?? PREVIEW_MAX_ZOOM;
  }
  return [...PREVIEW_ZOOM_STEPS].reverse().find((s) => s < current - 0.001) ?? PREVIEW_MIN_ZOOM;
};

export const usePreviewZoom = (page: { width: number; height: number }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<PreviewZoomMode>('width');
  const [area, setArea] = useState({ width: 0, height: 0 });
  // Point (in page coordinates) to keep under the cursor after a wheel zoom.
  const anchorRef = useRef<{ pageX: number; pageY: number; clientX: number; clientY: number } | null>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const update = () => setArea({ width: node.clientWidth, height: node.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const zoom =
    typeof mode === 'number'
      ? mode
      : area.width > 0
        ? fitZoom(mode, area, page)
        : 1;

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const zoomBy = useCallback((direction: 1 | -1) => setMode(stepZoom(zoomRef.current, direction)), []);

  // Ctrl + mouse wheel (touchpad pinch also arrives as ctrl+wheel).
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const content = node.querySelector<HTMLElement>('[data-preview-page]');
      const current = zoomRef.current;
      if (content) {
        const rect = content.getBoundingClientRect();
        anchorRef.current = {
          pageX: (e.clientX - rect.left) / current,
          pageY: (e.clientY - rect.top) / current,
          clientX: e.clientX,
          clientY: e.clientY,
        };
      }
      // Pinch gestures send small deltas: scale proportionally instead of in steps.
      const next = Math.abs(e.deltaY) < 10
        ? clampPreviewZoom(current * Math.exp(-e.deltaY * 0.01))
        : stepZoom(current, e.deltaY > 0 ? -1 : 1);
      setMode(next);
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  // Keep the point under the cursor in place after a wheel zoom.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const node = scrollRef.current;
    anchorRef.current = null;
    if (!anchor || !node) return;
    const content = node.querySelector<HTMLElement>('[data-preview-page]');
    if (!content) return;
    const rect = content.getBoundingClientRect();
    node.scrollLeft += rect.left + anchor.pageX * zoom - anchor.clientX;
    node.scrollTop += rect.top + anchor.pageY * zoom - anchor.clientY;
  }, [zoom]);

  return { scrollRef, zoom, mode, setMode, zoomBy };
};
