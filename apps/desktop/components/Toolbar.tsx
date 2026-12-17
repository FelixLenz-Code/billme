import React from 'react';
import { ElementType } from '../types';
import { Type, Image as ImageIcon, Box, Table, Minus, ShieldCheck } from 'lucide-react';

interface ToolbarProps {
  onAddElement: (type: ElementType) => void;
  onLegalCheck: () => void;
}

const ELEMENTS = [
  { type: ElementType.TEXT, icon: Type, label: 'Text', hint: 'Freitext mit Platzhaltern' },
  { type: ElementType.IMAGE, icon: ImageIcon, label: 'Bild', hint: 'Logo oder Grafik' },
  { type: ElementType.TABLE, icon: Table, label: 'Tabelle', hint: 'Positionen' },
  { type: ElementType.BOX, icon: Box, label: 'Fläche', hint: 'Farbige Box' },
  { type: ElementType.LINE, icon: Minus, label: 'Linie', hint: 'Trennlinie' },
] as const;

export const Toolbar: React.FC<ToolbarProps> = ({ onAddElement, onLegalCheck }) => {
  return (
    <div className="w-full flex flex-col h-full no-print">
      <div className="p-4 flex-1 overflow-y-auto space-y-6">
        <section>
          <h2 className="text-xs font-bold text-gray-500 mb-3">Element hinzufügen</h2>
          <div className="grid grid-cols-2 gap-2">
            {ELEMENTS.map((item) => (
              <button
                key={item.type}
                onClick={() => onAddElement(item.type)}
                title={item.hint}
                className="flex flex-col items-center justify-center gap-1.5 py-4 rounded-xl border border-gray-200 bg-white text-gray-600 hover:border-black hover:text-black transition-colors"
              >
                <item.icon size={20} strokeWidth={1.75} />
                <span className="text-xs font-semibold">{item.label}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="border-t border-gray-100 pt-6">
          <h2 className="text-xs font-bold text-gray-500 mb-3">Prüfen</h2>
          <button
            onClick={onLegalCheck}
            className="w-full flex items-center gap-3 p-3 rounded-xl border border-gray-200 hover:border-black transition-colors text-left"
          >
            <ShieldCheck size={18} className="text-success shrink-0" />
            <div>
              <p className="text-xs font-bold text-black">Pflichtangaben prüfen</p>
              <p className="text-[11px] text-gray-500">Absender, Empfänger, Nummer, Steuer …</p>
            </div>
          </button>
        </section>

        <section className="border-t border-gray-100 pt-6">
          <h2 className="text-xs font-bold text-gray-500 mb-3">Tastenkürzel</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[11px]">
            {[
              ['Doppelklick', 'Text direkt bearbeiten'],
              ['Pfeiltasten', 'Verschieben um 1 mm (Umschalt: 10 mm)'],
              ['Strg+D', 'Duplizieren'],
              ['Entf', 'Löschen'],
              ['Strg+Z', 'Rückgängig'],
              ['Strg+S', 'Speichern'],
              ['Strg+Mausrad', 'Zoomen'],
              ['Umschalt+Ziehen', 'Ansicht verschieben'],
            ].map(([key, desc]) => (
              <React.Fragment key={key}>
                <dt className="font-mono text-gray-600 whitespace-nowrap">{key}</dt>
                <dd className="text-gray-500">{desc}</dd>
              </React.Fragment>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
};
