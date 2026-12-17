import React, { useRef, useState } from 'react';
import { InvoiceElement, ElementType, TableColumn } from '../types';
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Trash2,
  Copy,
  Eye,
  EyeOff,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  MousePointerClick,
  Upload,
} from 'lucide-react';
import { VARIABLE_GROUPS } from '../utils/placeholders';
import { getElementDisplayName } from './LayersPanel';
import { MM_TO_PX } from '../constants';

interface PropertiesPanelProps {
  element: InvoiceElement | null;
  onUpdate: (id: string, updates: Partial<InvoiceElement>) => void;
  onDelete: (id: string) => void;
  onDuplicate?: (id: string) => void;
}

const MAX_IMAGE_BYTES = 1024 * 1024; // keep templates small – they are stored as JSON

const inputClass =
  'w-full border border-gray-200 bg-white rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-accent focus:border-transparent outline-none';

const Section: React.FC<{ title: string; children: React.ReactNode; aside?: React.ReactNode }> = ({ title, children, aside }) => (
  <section className="space-y-3">
    <div className="flex items-center justify-between">
      <h4 className="text-xs font-bold text-gray-500">{title}</h4>
      {aside}
    </div>
    {children}
  </section>
);

const Field: React.FC<{ label: string; unit?: string; children: React.ReactNode }> = ({ label, unit, children }) => (
  <label className="block">
    <span className="text-[11px] text-gray-500 mb-1 block">
      {label}
      {unit && <span className="text-gray-400"> ({unit})</span>}
    </span>
    {children}
  </label>
);

// Positions and sizes are stored in px (96 dpi); the panel shows mm and pt.
const PX_PER_MM = MM_TO_PX;
const PX_PER_PT = 4 / 3;
const toMm = (px: number) => px / PX_PER_MM;
const fromMm = (mm: number) => mm * PX_PER_MM;
const toPt = (px: number) => px / PX_PER_PT;
const fromPt = (pt: number) => pt * PX_PER_PT;
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Number field that keeps the user's draft while typing (e.g. "12," or "12.")
 * and only reports valid numbers. Accepts both decimal comma and point.
 */
const NumberInput: React.FC<{
  value: number | undefined;
  onChange: (v: number) => void;
  min?: number;
  step?: number;
}> = ({ value, onChange, min, step = 0.5 }) => {
  const display = value === undefined ? '' : String(round1(value)).replace('.', ',');
  const [draft, setDraft] = useState<string | null>(null);

  const commit = (text: string) => {
    const n = Number(text.replace(',', '.'));
    if (text.trim() === '' || !Number.isFinite(n)) return;
    onChange(min !== undefined ? Math.max(min, n) : n);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      className={inputClass}
      value={draft ?? display}
      onFocus={() => setDraft(display)}
      onChange={(e) => {
        setDraft(e.target.value);
        commit(e.target.value);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const base = value ?? 0;
        const next = round1(base + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1));
        const clamped = min !== undefined ? Math.max(min, next) : next;
        setDraft(String(clamped).replace('.', ','));
        onChange(clamped);
      }}
    />
  );
};

const ColorInput: React.FC<{ value: string | undefined; fallback: string; onChange: (v: string) => void }> = ({ value, fallback, onChange }) => (
  <div className="flex items-center gap-2 border border-gray-200 rounded-lg px-2 py-1">
    <input
      type="color"
      value={value || fallback}
      onChange={(e) => onChange(e.target.value)}
      className="h-6 w-6 rounded cursor-pointer border-none bg-transparent p-0"
    />
    <span className="text-xs text-gray-600 font-mono">{value || fallback}</span>
  </div>
);

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({ element, onUpdate, onDelete, onDuplicate }) => {
  const [openVariableGroup, setOpenVariableGroup] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!element) {
    return (
      <div className="h-full p-8 flex flex-col items-center justify-center text-center text-gray-400 no-print">
        <MousePointerClick size={32} className="mb-3 opacity-40" />
        <p className="font-medium text-gray-500">Kein Element ausgewählt</p>
        <p className="text-xs mt-1">Klicke ein Element auf der Seite an oder füge links ein neues hinzu.</p>
      </div>
    );
  }

  const handleStyleChange = (key: keyof InvoiceElement['style'], value: unknown) => {
    onUpdate(element.id, { style: { ...element.style, [key]: value } });
  };

  /** Insert at the cursor position of the content field (falls back to appending). */
  const insertVariable = (variableKey: string) => {
    const placeholder = `{{${variableKey}}}`;
    const content = element.content || '';
    const ta = textareaRef.current;
    const start = ta ? ta.selectionStart : content.length;
    const end = ta ? ta.selectionEnd : content.length;
    const next = content.slice(0, start) + placeholder + content.slice(end);
    onUpdate(element.id, { content: next });
    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      const pos = start + placeholder.length;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(pos, pos);
    });
  };

  const handleImageFile = (file: File | undefined) => {
    setImageError(null);
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setImageError('Bitte eine Bilddatei wählen (PNG, JPG, SVG).');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setImageError('Bild ist größer als 1 MB – bitte verkleinern.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      const img = new Image();
      img.onload = () => {
        // Keep the current width and derive the height from the aspect ratio.
        const width = element.style.width || 200;
        const height = Math.round((width * img.naturalHeight) / Math.max(1, img.naturalWidth));
        onUpdate(element.id, { src, style: { ...element.style, width, height } });
      };
      img.onerror = () => onUpdate(element.id, { src });
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  // --- Table columns ---
  const handleUpdateColumn = <K extends keyof TableColumn>(index: number, field: K, value: TableColumn[K]) => {
    if (!element.tableData?.columns) return;
    const newColumns = [...element.tableData.columns];
    newColumns[index] = { ...newColumns[index]!, [field]: value };
    onUpdate(element.id, { tableData: { ...element.tableData, columns: newColumns } });
  };

  const totalColumnWidth =
    element.tableData?.columns?.filter((c) => c.visible).reduce((acc, c) => acc + (c.width || 0), 0) || 0;
  const containerWidth = element.style.width || 0;
  const isOverflowing = totalColumnWidth > containerWidth;

  const fitColumnsToWidth = () => {
    if (!element.tableData || totalColumnWidth === 0) return;
    const factor = containerWidth / totalColumnWidth;
    onUpdate(element.id, {
      tableData: {
        ...element.tableData,
        columns: element.tableData.columns.map((c) => (c.visible ? { ...c, width: Math.floor(c.width * factor) } : c)),
      },
    });
  };

  const hasHeight =
    element.type === ElementType.IMAGE ||
    element.type === ElementType.BOX ||
    element.type === ElementType.TEXT;

  return (
    <div className="h-full flex flex-col no-print">
      <div className="px-5 pt-5 pb-3 border-b border-gray-100">
        <p className="text-sm font-bold text-black truncate">{getElementDisplayName(element)}</p>
        <p className="text-[11px] text-gray-400">
          {{ TEXT: 'Text', IMAGE: 'Bild', BOX: 'Fläche', TABLE: 'Tabelle', LINE: 'Linie', QRCODE: 'GiroCode (nicht mehr unterstützt – bitte löschen)' }[element.type] ?? element.type}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-6">
        {/* Text content */}
        {element.type === ElementType.TEXT && (
          <Section title="Inhalt">
            <textarea
              ref={textareaRef}
              className={`${inputClass} min-h-[110px] resize-y font-mono text-xs leading-relaxed`}
              value={element.content ?? ''}
              onChange={(e) => onUpdate(element.id, { content: e.target.value })}
              placeholder="Text eingeben…"
            />
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <p className="px-3 py-2 text-[11px] text-gray-500 bg-gray-50 border-b border-gray-200">
                Platzhalter an der Cursorposition einfügen
              </p>
              {VARIABLE_GROUPS.map((group) => {
                const open = openVariableGroup === group.title;
                return (
                  <div key={group.title} className="border-b border-gray-100 last:border-b-0">
                    <button
                      onClick={() => setOpenVariableGroup(open ? null : group.title)}
                      className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-semibold text-gray-700 hover:bg-gray-50"
                    >
                      {group.title}
                      {open ? <ChevronDown size={12} className="text-gray-400" /> : <ChevronRight size={12} className="text-gray-400" />}
                    </button>
                    {open && (
                      <div className="px-2 pb-2 flex flex-wrap gap-1">
                        {group.variables.map((v) => (
                          <button
                            key={v.key}
                            // Keep the textarea's selection when clicking a chip.
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertVariable(v.key)}
                            className="px-2 py-1 rounded-md bg-gray-100 hover:bg-accent text-[11px] font-medium text-gray-700 hover:text-black transition-colors"
                            title={`${v.description} – {{${v.key}}}`}
                          >
                            {v.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {/* Image */}
        {element.type === ElementType.IMAGE && (
          <Section title="Bild">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/svg+xml,image/webp"
              className="hidden"
              onChange={(e) => {
                handleImageFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 border border-dashed border-gray-300 rounded-lg py-3 text-xs font-bold text-gray-600 hover:border-black hover:text-black transition-colors"
            >
              <Upload size={14} />
              {element.src ? 'Anderes Bild wählen' : 'Bild hochladen'}
            </button>
            {imageError && <p className="text-[11px] text-error">{imageError}</p>}
            {element.src && (
              <button onClick={() => onUpdate(element.id, { src: undefined })} className="text-[11px] text-gray-500 hover:text-error">
                Bild entfernen
              </button>
            )}
          </Section>
        )}

        {/* Table columns */}
        {element.type === ElementType.TABLE && element.tableData?.columns && (
          <Section title="Spalten">
            <div
              className={`text-[11px] font-medium px-2.5 py-2 rounded-lg flex items-center gap-2 ${
                isOverflowing ? 'bg-error-bg text-error' : 'bg-gray-50 text-gray-500'
              }`}
            >
              {isOverflowing && <AlertTriangle size={12} />}
              <span className="flex-1">
                Spaltenbreite {round1(toMm(totalColumnWidth)).toLocaleString('de-DE')} / {round1(toMm(containerWidth)).toLocaleString('de-DE')} mm
              </span>
              {Math.abs(totalColumnWidth - containerWidth) > 1 && (
                <button onClick={fitColumnsToWidth} className="font-bold underline underline-offset-2">
                  Anpassen
                </button>
              )}
            </div>
            <div className="space-y-2">
              {element.tableData.columns.map((col, idx) => (
                <div key={col.id ?? idx} className={`p-2.5 rounded-lg border ${col.visible ? 'border-gray-200' : 'border-dashed border-gray-200 opacity-60'}`}>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={col.label}
                      onChange={(e) => handleUpdateColumn(idx, 'label', e.target.value)}
                      className="flex-1 min-w-0 text-xs font-bold bg-transparent outline-none border-b border-transparent focus:border-accent"
                      aria-label="Spaltentitel"
                    />
                    <button
                      onClick={() => handleUpdateColumn(idx, 'visible', !col.visible)}
                      className="p-1 rounded hover:bg-gray-100 text-gray-500"
                      title={col.visible ? 'Spalte ausblenden' : 'Spalte einblenden'}
                    >
                      {col.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                  </div>
                  {col.visible && (
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <NumberInput value={toMm(col.width)} min={3} onChange={(v) => handleUpdateColumn(idx, 'width', fromMm(v))} />
                      <div className="flex bg-gray-100 rounded-lg p-0.5">
                        {(['left', 'center', 'right'] as const).map((align) => (
                          <button
                            key={align}
                            onClick={() => handleUpdateColumn(idx, 'align', align)}
                            className={`flex-1 flex justify-center items-center rounded-md ${col.align === align ? 'bg-white shadow-sm text-black' : 'text-gray-400'}`}
                            title={{ left: 'Links', center: 'Zentriert', right: 'Rechts' }[align]}
                          >
                            {align === 'left' && <AlignLeft size={12} />}
                            {align === 'center' && <AlignCenter size={12} />}
                            {align === 'right' && <AlignRight size={12} />}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* Position & size */}
        <Section title="Position & Größe">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Von links" unit="mm">
              <NumberInput value={toMm(element.x)} onChange={(v) => onUpdate(element.id, { x: fromMm(v) })} />
            </Field>
            <Field label="Von oben" unit="mm">
              <NumberInput value={toMm(element.y)} onChange={(v) => onUpdate(element.id, { y: fromMm(v) })} />
            </Field>
            <Field label="Breite" unit="mm">
              <NumberInput
                value={element.style.width === undefined ? undefined : toMm(element.style.width)}
                min={1}
                onChange={(v) => handleStyleChange('width', fromMm(v))}
              />
            </Field>
            {hasHeight && (
              <Field label="Höhe" unit="mm">
                <NumberInput
                  value={element.style.height === undefined ? undefined : toMm(element.style.height)}
                  min={1}
                  onChange={(v) => handleStyleChange('height', fromMm(v))}
                />
              </Field>
            )}
            {element.type === ElementType.LINE && (
              <Field label="Stärke" unit="mm">
                <NumberInput
                  value={toMm(element.style.height ?? 1)}
                  min={0.1}
                  step={0.1}
                  onChange={(v) => handleStyleChange('height', fromMm(v))}
                />
              </Field>
            )}
          </div>
        </Section>

        {/* Typography */}
        {(element.type === ElementType.TEXT || element.type === ElementType.TABLE) && (
          <Section title="Schrift">
            <Field label="Schriftart">
              <select
                value={element.style.fontFamily || 'Inter, sans-serif'}
                onChange={(e) => handleStyleChange('fontFamily', e.target.value)}
                className={inputClass}
              >
                <option value="Inter, sans-serif">Inter</option>
                <option value="Arial, sans-serif">Arial</option>
                <option value="Times New Roman, serif">Times New Roman</option>
                <option value="Courier New, monospace">Courier New</option>
              </select>
            </Field>
            <div className="grid grid-cols-[1fr_5rem] gap-3">
              <Field label="Farbe">
                <ColorInput value={element.style.color} fallback="#000000" onChange={(v) => handleStyleChange('color', v)} />
              </Field>
              <Field label="Größe" unit="pt">
                <NumberInput
                  value={toPt(element.style.fontSize ?? 12)}
                  min={4}
                  onChange={(v) => handleStyleChange('fontSize', fromPt(v))}
                />
              </Field>
            </div>
            <div className="flex bg-gray-100 rounded-lg p-1 gap-1">
              {(['left', 'center', 'right'] as const).map((align) => {
                const Icon = { left: AlignLeft, center: AlignCenter, right: AlignRight }[align];
                return (
                  <button
                    key={align}
                    onClick={() => handleStyleChange('textAlign', align)}
                    title={{ left: 'Linksbündig', center: 'Zentriert', right: 'Rechtsbündig' }[align]}
                    className={`flex-1 py-1.5 rounded-md flex justify-center ${
                      (element.style.textAlign ?? 'left') === align ? 'bg-white shadow-sm text-black' : 'text-gray-500 hover:text-black'
                    }`}
                  >
                    <Icon size={16} />
                  </button>
                );
              })}
              <div className="w-px bg-gray-300 mx-1 my-1" />
              <button
                onClick={() => handleStyleChange('fontWeight', element.style.fontWeight === 'bold' ? 'normal' : 'bold')}
                title="Fett"
                className={`flex-1 py-1.5 rounded-md flex justify-center ${
                  element.style.fontWeight === 'bold' ? 'bg-white shadow-sm text-black' : 'text-gray-500 hover:text-black'
                }`}
              >
                <Bold size={16} />
              </button>
            </div>
          </Section>
        )}

        {/* Fill colour */}
        {(element.type === ElementType.BOX || element.type === ElementType.LINE || element.type === ElementType.TEXT) && (
          <Section title={element.type === ElementType.TEXT ? 'Hintergrund' : 'Farbe'}>
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <ColorInput
                  value={element.style.backgroundColor}
                  fallback={element.type === ElementType.TEXT ? '#ffffff' : '#000000'}
                  onChange={(v) => handleStyleChange('backgroundColor', v)}
                />
              </div>
              {element.type === ElementType.TEXT && element.style.backgroundColor && (
                <button onClick={() => handleStyleChange('backgroundColor', undefined)} className="text-[11px] text-gray-500 hover:text-black">
                  Entfernen
                </button>
              )}
            </div>
          </Section>
        )}
      </div>

      <div className="p-4 border-t border-gray-100 grid grid-cols-2 gap-2">
        {onDuplicate ? (
          <button
            onClick={() => onDuplicate(element.id)}
            className="flex items-center justify-center gap-2 border border-gray-200 hover:border-black py-2 rounded-lg text-xs font-bold text-gray-700 transition-colors"
            title="Duplizieren (Strg+D)"
          >
            <Copy size={14} />
            Duplizieren
          </button>
        ) : (
          <span />
        )}
        <button
          onClick={() => onDelete(element.id)}
          className="flex items-center justify-center gap-2 text-error border border-error-border hover:bg-error-bg py-2 rounded-lg text-xs font-bold transition-colors"
          title="Löschen (Entf)"
        >
          <Trash2 size={14} />
          Löschen
        </button>
      </div>
    </div>
  );
};
