import React from 'react';
import { A4_HEIGHT_PX, A4_WIDTH_PX, INITIAL_INVOICE_TEMPLATE, INITIAL_OFFER_TEMPLATE } from '../constants';
import { CanvasElement } from './CanvasElement';
import { useSettingsQuery } from '../hooks/useSettings';
import { useDocumentTemplate } from '../hooks/useTemplates';
import { MOCK_SETTINGS } from '../data/mockData';
import { useInvoicesQuery } from '../hooks/useInvoices';
import { useOffersQuery } from '../hooks/useOffers';
import { getPreviewElements } from '../utils/documentPreview';

export const PrintDocument: React.FC<{ kind: 'invoice' | 'offer'; id: string }> = ({ kind, id }) => {
  const { data: settingsFromDb } = useSettingsQuery();
  const settings = settingsFromDb ?? MOCK_SETTINGS;
  const invoicesQuery = useInvoicesQuery();
  const offersQuery = useOffersQuery();
  const doc =
    kind === 'offer'
      ? (offersQuery.data ?? []).find((o) => o.id === id)
      : (invoicesQuery.data ?? []).find((i) => i.id === id);

  // The document's own template, else the active one, else the default layout.
  const { template: docTemplate, isLoading: templateLoading } = useDocumentTemplate(kind, doc?.templateId);
  const template = docTemplate?.elements ?? (kind === 'offer' ? INITIAL_OFFER_TEMPLATE : INITIAL_INVOICE_TEMPLATE);

  const previewElements = React.useMemo(() => {
    if (!doc || templateLoading) return [];
    return getPreviewElements(doc, template as any, settings as any);
  }, [doc, template, settings, templateLoading]);

  React.useEffect(() => {
    (globalThis as any).__PDF_READY__ = false;
  }, []);

  React.useEffect(() => {
    if (!doc) return;
    if (previewElements.length === 0) return;
    // Ensure layout has painted before printToPDF.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        (globalThis as any).__PDF_READY__ = true;
      });
    });
  }, [doc, previewElements.length]);

  return (
    <div>
      <style>{`
        @page { size: A4; margin: 0; }
        html, body { margin: 0; padding: 0; background: white; }
        #root { height: auto !important; }
      `}</style>

      <div
        id="print-page"
        style={{
          width: `${A4_WIDTH_PX}px`,
          height: `${A4_HEIGHT_PX}px`,
          background: 'white',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {doc ? (
          previewElements.map((el) => (
            <CanvasElement
              key={el.id}
              element={el}
              elements={previewElements}
              isSelected={false}
              scale={1}
              readOnly
            />
          ))
        ) : (
          <div style={{ padding: 24, fontFamily: 'system-ui' }}>
            <h1 style={{ fontSize: 18, margin: 0 }}>Dokument nicht gefunden</h1>
            <p style={{ marginTop: 8, color: '#666' }}>
              {kind} / {id}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

