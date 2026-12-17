import React from 'react';
import { InvoiceElement, ElementType } from '../types';
import { ChevronUp, ChevronDown, ChevronsUp, ChevronsDown, Type, Image as ImageIcon, Box, Table, Minus, QrCode, Trash2 } from 'lucide-react';

interface LayersPanelProps {
  elements: InvoiceElement[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onReorder: (id: string, direction: 'up' | 'down' | 'front' | 'back') => void;
  onDelete: (id: string) => void;
}

const ICONS: Record<string, React.ComponentType<{ size?: number }>> = {
  [ElementType.TEXT]: Type,
  [ElementType.IMAGE]: ImageIcon,
  [ElementType.BOX]: Box,
  [ElementType.TABLE]: Table,
  [ElementType.LINE]: Minus,
  [ElementType.QRCODE]: QrCode,
};

const TYPE_NAMES: Record<string, string> = {
  [ElementType.TEXT]: 'Text',
  [ElementType.IMAGE]: 'Bild',
  [ElementType.BOX]: 'Fläche',
  [ElementType.TABLE]: 'Tabelle',
  [ElementType.LINE]: 'Linie',
  [ElementType.QRCODE]: 'GiroCode',
};

/** Human-readable names for the labelled blocks of the default templates. */
const LABEL_NAMES: Record<string, string> = {
  sender_company: 'Absender',
  sender_line: 'Absenderzeile',
  recipient_block: 'Empfänger',
  invoice_meta: 'Dokumentdaten',
  invoice_title: 'Titel',
  intro_text: 'Einleitung',
  items_table: 'Positionen',
  totals_block: 'Summen',
  payment_terms: 'Zahlungsbedingungen',
  footer_company: 'Fußzeile Firma',
  footer_contact: 'Fußzeile Kontakt',
  footer_bank: 'Fußzeile Bank',
};

export const getElementDisplayName = (el: InvoiceElement) => {
  if (el.label) return LABEL_NAMES[el.label] ?? el.label;
  if (el.type === ElementType.TEXT && el.content) {
    const firstLine = el.content.split('\n')[0] ?? '';
    return firstLine.length > 28 ? `${firstLine.slice(0, 28)}…` : firstLine;
  }
  return TYPE_NAMES[el.type] ?? el.type;
};

export const LayersPanel: React.FC<LayersPanelProps> = ({ elements, selectedId, onSelect, onReorder, onDelete }) => {
  // Topmost element first, like in common design tools.
  const sortedElements = [...elements].sort((a, b) => b.zIndex - a.zIndex);

  const actionBtn = (active: boolean) =>
    `p-1 rounded ${active ? 'text-gray-600 hover:bg-gray-200' : 'text-gray-400 hover:bg-gray-100 hover:text-black'}`;

  return (
    <div className="flex flex-col h-full no-print">
      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {sortedElements.map((el, idx) => {
          const Icon = ICONS[el.type] ?? Box;
          const selected = selectedId === el.id;
          return (
            <div
              key={el.id}
              onClick={() => onSelect(el.id)}
              className={`group flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-colors ${
                selected ? 'bg-accent/30 ring-1 ring-black/10' : 'hover:bg-gray-50'
              }`}
            >
              <span className="p-1.5 rounded-md bg-gray-100 text-gray-500">
                <Icon size={14} />
              </span>
              <span className="flex-1 min-w-0 text-xs font-medium text-gray-800 truncate">{getElementDisplayName(el)}</span>

              <div className={`flex items-center gap-0.5 transition-opacity ${selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                <button
                  onClick={(e) => { e.stopPropagation(); onReorder(el.id, 'up'); }}
                  disabled={idx === 0}
                  className={`${actionBtn(selected)} disabled:opacity-30`}
                  title="Eine Ebene nach vorne"
                >
                  <ChevronUp size={14} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); onReorder(el.id, 'down'); }}
                  disabled={idx === sortedElements.length - 1}
                  className={`${actionBtn(selected)} disabled:opacity-30`}
                  title="Eine Ebene nach hinten"
                >
                  <ChevronDown size={14} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); onDelete(el.id); }}
                  className={`${actionBtn(selected)} hover:!text-error`}
                  title="Löschen"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          );
        })}

        {sortedElements.length === 0 && (
          <div className="text-center py-10 text-gray-400 text-sm">Noch keine Elemente</div>
        )}
      </div>

      {selectedId && (
        <div className="p-3 border-t border-gray-200 grid grid-cols-2 gap-2">
          <button
            onClick={() => onReorder(selectedId, 'front')}
            className="flex items-center justify-center gap-1.5 border border-gray-200 py-2 rounded-lg text-xs font-bold text-gray-700 hover:border-black transition-colors"
          >
            <ChevronsUp size={14} />
            Ganz nach vorne
          </button>
          <button
            onClick={() => onReorder(selectedId, 'back')}
            className="flex items-center justify-center gap-1.5 border border-gray-200 py-2 rounded-lg text-xs font-bold text-gray-700 hover:border-black transition-colors"
          >
            <ChevronsDown size={14} />
            Ganz nach hinten
          </button>
        </div>
      )}
    </div>
  );
};
