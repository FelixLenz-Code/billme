import React, { useLayoutEffect, useRef, useState } from 'react';
import type { InvoiceElement } from '../types';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../constants';
import { CanvasElement } from './CanvasElement';

/**
 * Real, scaled-down rendering of a template (read-only), used for the
 * template overview cards instead of an abstract placeholder.
 */
export const TemplateThumbnail: React.FC<{ elements: InvoiceElement[] }> = ({ elements }) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.25);

  useLayoutEffect(() => {
    const node = wrapperRef.current;
    if (!node) return;
    const update = () => setScale(node.clientWidth / A4_WIDTH_PX);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={wrapperRef}
      className="relative w-full overflow-hidden bg-white rounded-lg border border-gray-200 shadow-sm pointer-events-none select-none"
      style={{ aspectRatio: `${A4_WIDTH_PX} / ${A4_HEIGHT_PX}` }}
      aria-hidden
    >
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{ width: A4_WIDTH_PX, height: A4_HEIGHT_PX, transform: `scale(${scale})` }}
      >
        {elements.map((el) => (
          <CanvasElement
            key={el.id}
            element={el}
            elements={elements}
            isSelected={false}
            scale={scale}
            readOnly
          />
        ))}
      </div>
    </div>
  );
};
