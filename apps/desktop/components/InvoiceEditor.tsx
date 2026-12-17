import React, { useState, useRef, useEffect, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { CanvasElement } from './CanvasElement';
import { PropertiesPanel } from './PropertiesPanel';
import { LayersPanel } from './LayersPanel';
import { Toolbar } from './Toolbar';
import { Toast } from './Toast';
import type { DocumentTemplate, InvoiceElement, SnapGuide } from '../types';
import { ElementType } from '../types';
import {
  INITIAL_INVOICE_TEMPLATE,
  INITIAL_OFFER_TEMPLATE,
  A4_WIDTH_PX,
  A4_HEIGHT_PX,
  DEFAULT_TEXT_STYLE,
  DIN_ZONES,
  MM_TO_PX,
} from '../constants';
import {
  Layers,
  SlidersHorizontal,
  ArrowLeft,
  ZoomIn,
  ZoomOut,
  Maximize,
  CheckCircle,
  AlertTriangle,
  Undo2,
  Redo2,
  X,
  Star,
  Copy,
} from 'lucide-react';
import {
  useActiveTemplateQuery,
  useSetActiveTemplateMutation,
  useTemplatesQuery,
  useUpsertTemplateMutation,
} from '../hooks/useTemplates';
import { useToast } from '../hooks/useToast';

interface InvoiceEditorProps {
  onBack: () => void;
  templateType?: 'invoice' | 'offer';
  /** Template to edit. Without an id the editor starts from the built-in default layout. */
  templateId?: string;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const HISTORY_LIMIT = 100;
const clampZoom = (z: number) => Math.min(Math.max(MIN_ZOOM, Math.round(z * 100) / 100), MAX_ZOOM);

const isTypingTarget = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  );
};

const defaultElementsFor = (kind: 'invoice' | 'offer') =>
  kind === 'offer' ? INITIAL_OFFER_TEMPLATE : INITIAL_INVOICE_TEMPLATE;
const defaultNameFor = (kind: 'invoice' | 'offer') =>
  kind === 'offer' ? 'Angebotsvorlage' : 'Rechnungsvorlage';

const hasPlaceholder = (elements: InvoiceElement[], ...keys: string[]) =>
  elements.some((e) => e.content && keys.some((k) => e.content!.includes(`{{${k}}}`)));

export const InvoiceEditor: React.FC<InvoiceEditorProps> = ({
  onBack,
  templateType = 'invoice',
  templateId: initialTemplateId,
}) => {
  const docLabel = templateType === 'offer' ? 'Angebot' : 'Rechnung';

  const { data: templates, isLoading: templatesLoading } = useTemplatesQuery(templateType);
  const { data: activeTemplate } = useActiveTemplateQuery(templateType);
  const upsertTemplate = useUpsertTemplateMutation();
  const setActiveTemplate = useSetActiveTemplateMutation();
  const { toast, toastState, closeToast } = useToast();

  const [templateId, setTemplateId] = useState<string | null>(initialTemplateId ?? null);
  const [templateName, setTemplateName] = useState<string>(defaultNameFor(templateType));
  const [elements, setElements] = useState<InvoiceElement[]>(defaultElementsFor(templateType));
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');
  const [loaded, setLoaded] = useState(false);

  // Load the requested template exactly once. Background refetches must never
  // overwrite unsaved work in the editor.
  useEffect(() => {
    if (loaded || templatesLoading) return;
    const tpl = initialTemplateId ? templates?.find((t) => t.id === initialTemplateId) : undefined;
    const initialElements = (tpl?.elements as InvoiceElement[] | undefined) ?? defaultElementsFor(templateType);
    const initialName = tpl?.name ?? defaultNameFor(templateType);
    setTemplateId(tpl?.id ?? null);
    setTemplateName(initialName);
    setElements(initialElements);
    setSavedSnapshot(JSON.stringify({ n: initialName, e: initialElements }));
    setLoaded(true);
  }, [loaded, templatesLoading, templates, initialTemplateId, templateType]);

  const isDirty = loaded && JSON.stringify({ n: templateName, e: elements }) !== savedSnapshot;
  const isActive = !!templateId && activeTemplate?.id === templateId;

  // --- Undo / Redo ---------------------------------------------------------
  const pastRef = useRef<InvoiceElement[][]>([]);
  const futureRef = useRef<InvoiceElement[][]>([]);
  const lastCommitRef = useRef<{ key: string; at: number } | null>(null);
  const [, forceHistoryRender] = useState(0);

  /**
   * Apply a change to the element list and record it for undo. Rapid updates
   * with the same `coalesceKey` (dragging, typing) are merged into one step.
   */
  // Always-current copy of the elements, so history bookkeeping happens
  // outside of React state updaters (which may run twice in StrictMode).
  const elementsRef = useRef(elements);
  elementsRef.current = elements;

  const replaceElements = useCallback((next: InvoiceElement[]) => {
    elementsRef.current = next;
    setElements(next);
  }, []);

  const changeElements = useCallback(
    (updater: (prev: InvoiceElement[]) => InvoiceElement[], coalesceKey?: string) => {
      const prev = elementsRef.current;
      const next = updater(prev);
      if (next === prev) return;
      const now = Date.now();
      const last = lastCommitRef.current;
      const coalesce = !!coalesceKey && !!last && last.key === coalesceKey && now - last.at < 1000;
      if (!coalesce) {
        pastRef.current = [...pastRef.current.slice(-HISTORY_LIMIT + 1), prev];
        futureRef.current = [];
        forceHistoryRender((n) => n + 1);
      }
      lastCommitRef.current = coalesceKey ? { key: coalesceKey, at: now } : null;
      replaceElements(next);
    },
    [replaceElements],
  );

  const undo = useCallback(() => {
    const prev = pastRef.current[pastRef.current.length - 1];
    if (!prev) return;
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [elementsRef.current, ...futureRef.current];
    lastCommitRef.current = null;
    forceHistoryRender((n) => n + 1);
    replaceElements(prev);
  }, [replaceElements]);

  const redo = useCallback(() => {
    const next = futureRef.current[0];
    if (!next) return;
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [...pastRef.current, elementsRef.current];
    lastCommitRef.current = null;
    forceHistoryRender((n) => n + 1);
    replaceElements(next);
  }, [replaceElements]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [activeTab, setActiveTab] = useState<'properties' | 'layers'>('properties');

  // --- View state (zoom / pan) ---------------------------------------------
  const canvasRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number } | null>(null);

  const fitToView = useCallback(() => {
    const node = canvasRef.current;
    if (!node) return;
    const padding = 64;
    const z = Math.min(
      (node.clientWidth - padding) / A4_WIDTH_PX,
      (node.clientHeight - padding) / A4_HEIGHT_PX,
    );
    setZoom(clampZoom(z));
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    fitToView();
  }, [fitToView]);

  // --- Legal check ----------------------------------------------------------
  const [validationIssues, setValidationIssues] = useState<string[] | null>(null);

  const selectedElement = elements.find((el) => el.id === selectedId) || null;

  // --- Save -------------------------------------------------------------------
  const isSaving = upsertTemplate.isPending || setActiveTemplate.isPending;

  const handleSaveTemplate = async (mode: 'overwrite' | 'copy' = 'overwrite') => {
    const baseName = templateName.trim() || defaultNameFor(templateType);
    const name = mode === 'copy' ? `${baseName} (Kopie)` : baseName;
    const idToSave = mode === 'copy' || !templateId ? uuidv4() : templateId;
    const now = new Date().toISOString();
    const payload: DocumentTemplate = {
      id: idToSave,
      kind: templateType,
      name,
      elements,
      createdAt: now, // ignored by the repository on update
      updatedAt: now,
    };

    try {
      const saved = await upsertTemplate.mutateAsync(payload);
      // Only make it the default automatically if there is no default yet –
      // saving must not silently switch which template new documents use.
      if (!activeTemplate) {
        await setActiveTemplate.mutateAsync({ kind: templateType, templateId: saved.id });
      }
      setTemplateId(saved.id);
      setTemplateName(saved.name);
      setSavedSnapshot(JSON.stringify({ n: saved.name, e: elements }));
      toast({
        title: mode === 'copy' ? 'Kopie gespeichert' : 'Vorlage gespeichert',
        description: saved.name,
        variant: 'success',
      });
    } catch (e) {
      toast({ title: 'Speichern fehlgeschlagen', description: String(e), variant: 'destructive', duration: 6000 });
    }
  };

  const handleMakeDefault = async () => {
    if (!templateId) return;
    try {
      await setActiveTemplate.mutateAsync({ kind: templateType, templateId });
      toast({ title: 'Als Standard festgelegt', description: templateName, variant: 'success' });
    } catch (e) {
      toast({ title: 'Fehler', description: String(e), variant: 'destructive' });
    }
  };

  const handleBack = () => {
    if (isDirty && !window.confirm('Es gibt ungespeicherte Änderungen. Editor trotzdem verlassen?')) return;
    onBack();
  };

  // --- Element operations ---------------------------------------------------
  const handleAddElement = (type: ElementType) => {
    const maxZ = elements.length > 0 ? Math.max(...elements.map((e) => e.zIndex)) : 0;
    // Place new elements in the middle of the page so they are visible at any zoom.
    const width =
      type === ElementType.LINE ? 200 : type === ElementType.TABLE ? 500 : DEFAULT_TEXT_STYLE.width ?? 200;
    const newElement: InvoiceElement = {
      id: uuidv4(),
      type,
      x: Math.round((A4_WIDTH_PX - width) / 2),
      y: Math.round(A4_HEIGHT_PX / 2 - 50),
      zIndex: maxZ + 1,
      content: type === ElementType.TEXT ? 'Neuer Text' : undefined,
      style: {
        ...DEFAULT_TEXT_STYLE,
        width,
        height:
          type === ElementType.LINE
            ? 2
            : type === ElementType.IMAGE || type === ElementType.BOX
              ? 100
              : DEFAULT_TEXT_STYLE.height,
        backgroundColor: type === ElementType.BOX ? '#eeeeee' : type === ElementType.LINE ? '#000000' : undefined,
      },
      tableData:
        type === ElementType.TABLE
          ? {
              columns: [
                { id: 'c1', label: 'Spalte 1', width: 166, visible: true, align: 'left' },
                { id: 'c2', label: 'Spalte 2', width: 167, visible: true, align: 'left' },
                { id: 'c3', label: 'Spalte 3', width: 167, visible: true, align: 'left' },
              ],
              rows: [{ id: uuidv4(), cells: ['Daten', 'Daten', 'Daten'] }],
            }
          : undefined,
    };
    changeElements((prev) => [...prev, newElement]);
    setSelectedId(newElement.id);
    setActiveTab('properties');
  };

  const handleUpdateElement = useCallback(
    (id: string, updates: Partial<InvoiceElement>) => {
      changeElements(
        (prev) => prev.map((el) => (el.id === id ? { ...el, ...updates } : el)),
        `update:${id}:${Object.keys(updates).sort().join(',')}`,
      );
    },
    [changeElements],
  );

  const handleDeleteElement = useCallback(
    (id: string) => {
      changeElements((prev) => prev.filter((el) => el.id !== id));
      setSelectedId((sel) => (sel === id ? null : sel));
    },
    [changeElements],
  );

  const handleDuplicateElement = useCallback(
    (id: string) => {
      const source = elements.find((el) => el.id === id);
      if (!source) return;
      const maxZ = Math.max(...elements.map((e) => e.zIndex));
      const copy: InvoiceElement = {
        ...structuredClone(source),
        id: uuidv4(),
        label: undefined,
        x: source.x + 16,
        y: source.y + 16,
        zIndex: maxZ + 1,
      };
      changeElements((prev) => [...prev, copy]);
      setSelectedId(copy.id);
    },
    [elements, changeElements],
  );

  const handleReorderElement = (id: string, direction: 'up' | 'down' | 'front' | 'back') => {
    changeElements((prev) => {
      // Normalise to a dense, sorted stack so up/down always swap with a neighbour.
      const stack = [...prev].sort((a, b) => a.zIndex - b.zIndex).map((el) => el.id);
      const idx = stack.indexOf(id);
      if (idx === -1) return prev;
      stack.splice(idx, 1);
      const target =
        direction === 'front'
          ? stack.length
          : direction === 'back'
            ? 0
            : direction === 'up'
              ? Math.min(idx + 1, stack.length)
              : Math.max(idx - 1, 0);
      stack.splice(target, 0, id);
      const zById = new Map(stack.map((elId, i) => [elId, i + 1]));
      return prev.map((el) => ({ ...el, zIndex: zById.get(el.id) ?? el.zIndex }));
    });
  };

  // --- Keyboard & wheel -------------------------------------------------------
  const handleSaveRef = useRef(handleSaveTemplate);
  handleSaveRef.current = handleSaveTemplate;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveRef.current('overwrite');
        return;
      }

      // Everything below must not interfere with typing in inputs.
      if (isTypingTarget(e.target)) return;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (e.key === 'Escape') {
        setSelectedId(null);
        return;
      }
      if (!selectedId) return;

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateElement(selectedId);
        return;
      }

      const moveAmount = (e.shiftKey ? 10 : 1) * MM_TO_PX;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -moveAmount;
      if (e.key === 'ArrowRight') dx = moveAmount;
      if (e.key === 'ArrowUp') dy = -moveAmount;
      if (e.key === 'ArrowDown') dy = moveAmount;

      if (dx !== 0 || dy !== 0) {
        e.preventDefault();
        changeElements(
          (prev) => prev.map((el) => (el.id === selectedId ? { ...el, x: el.x + dx, y: el.y + dy } : el)),
          `move:${selectedId}`,
        );
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteElement(selectedId);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedId, undo, redo, changeElements, handleDeleteElement, handleDuplicateElement]);

  useEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.1 : 0.1;
      setZoom((prev) => clampZoom(prev + delta));
    };
    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => node.removeEventListener('wheel', handleWheel);
  }, []);

  // --- Legal check ----------------------------------------------------------
  const handleLegalCheck = () => {
    const issues: string[] = [];
    const has = (...keys: string[]) => hasPlaceholder(elements, ...keys);

    if (!elements.some((e) => e.label === 'sender_company') && !has('my.name')) {
      issues.push('Absender fehlt ({{my.name}} und Anschrift).');
    }
    if (!elements.some((e) => e.label === 'recipient_block') && !has('client.address', 'client.company')) {
      issues.push('Empfängeradresse fehlt (Anschriftenfeld, {{client.address}}).');
    }
    if (!has('invoice.number')) issues.push(`${docLabel}snummer fehlt ({{invoice.number}}).`);
    if (!has('invoice.date')) issues.push(`${docLabel}sdatum fehlt ({{invoice.date}}).`);
    if (!elements.some((e) => e.type === ElementType.TABLE)) issues.push('Positionstabelle fehlt.');

    if (!has('total.tax', 'total.taxRate', 'invoice.taxExemptionReason', 'invoice.taxModeLabel')) {
      issues.push('Steuerangabe fehlt (z. B. {{total.tax}} oder {{invoice.taxExemptionReason}}).');
    }

    if (templateType === 'invoice') {
      if (!has('my.taxId', 'my.vatId')) issues.push('Steuernummer oder USt-IdNr. fehlt ({{my.taxId}} / {{my.vatId}}).');
      if (!has('invoice.servicePeriod')) issues.push('Leistungszeitpunkt/-zeitraum fehlt ({{invoice.servicePeriod}}).');
    }

    setValidationIssues(issues);
  };

  // --- Pan ------------------------------------------------------------------
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
      setIsPanning(true);
      panStartRef.current = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    } else {
      setSelectedId(null);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    if (isPanning && panStartRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
      panStartRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleCanvasMouseUp = () => {
    setIsPanning(false);
    panStartRef.current = null;
  };

  const iconButton =
    'p-2 rounded-lg text-gray-500 hover:text-black hover:bg-gray-100 transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed';

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-[#f3f4f6] font-sans text-gray-900">
      {/* Top bar: one place for navigation, name, history and saving */}
      <header className="no-print flex items-center gap-3 h-16 px-4 bg-white border-b border-gray-200 z-30">
        <button
          onClick={handleBack}
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-gray-500 hover:text-black hover:bg-gray-100 transition-colors text-sm font-medium"
        >
          <ArrowLeft size={16} />
          Vorlagen
        </button>
        <div className="w-px h-6 bg-gray-200" />
        <span className="text-xs font-bold px-2 py-1 rounded-md bg-gray-100 text-gray-600">
          {templateType === 'offer' ? 'Angebotsvorlage' : 'Rechnungsvorlage'}
        </span>
        <input
          value={templateName}
          onChange={(e) => setTemplateName(e.target.value)}
          aria-label="Name der Vorlage"
          className="min-w-0 w-72 bg-transparent border border-transparent hover:border-gray-200 focus:border-gray-300 focus:bg-white rounded-lg px-3 py-2 text-sm font-bold outline-none transition-colors"
          placeholder={defaultNameFor(templateType)}
        />
        {isDirty ? (
          <span className="text-xs text-gray-400 whitespace-nowrap">Ungespeicherte Änderungen</span>
        ) : templateId ? (
          <span className="text-xs text-gray-400 whitespace-nowrap">Gespeichert</span>
        ) : null}

        <div className="flex items-center gap-1 ml-auto">
          <button onClick={undo} disabled={pastRef.current.length === 0} className={iconButton} title="Rückgängig (Strg+Z)">
            <Undo2 size={16} />
          </button>
          <button onClick={redo} disabled={futureRef.current.length === 0} className={iconButton} title="Wiederholen (Strg+Umschalt+Z)">
            <Redo2 size={16} />
          </button>
          <div className="w-px h-6 bg-gray-200 mx-2" />
          {templateId &&
            (isActive ? (
              <span className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-gray-600">
                <Star size={14} className="fill-accent text-black" />
                Standard
              </span>
            ) : (
              <button
                onClick={() => void handleMakeDefault()}
                disabled={isSaving}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-50"
                title="Neue Dokumente verwenden diese Vorlage"
              >
                <Star size={14} />
                Als Standard
              </button>
            ))}
          <button
            onClick={() => void handleSaveTemplate('copy')}
            disabled={isSaving}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-50"
            title="Als neue Vorlage speichern"
          >
            <Copy size={14} />
            Als Kopie speichern
          </button>
          <button
            onClick={() => void handleSaveTemplate('overwrite')}
            disabled={isSaving || (!isDirty && !!templateId)}
            className="ml-1 bg-accent hover:bg-accent-hover text-black text-sm px-5 py-2 rounded-lg font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            title="Speichern (Strg+S)"
          >
            Speichern
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Left: elements & checks */}
        <aside className="no-print w-60 bg-white border-r border-gray-200 z-20">
          <Toolbar onAddElement={handleAddElement} onLegalCheck={handleLegalCheck} />
        </aside>

        {/* Canvas */}
        <div
          ref={canvasRef}
          className={`flex-1 overflow-hidden relative flex items-center justify-center ${isPanning ? 'cursor-grabbing' : 'cursor-default'}`}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={handleCanvasMouseUp}
          onMouseLeave={handleCanvasMouseUp}
        >
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center',
            }}
          >
            <div
              className="bg-white shadow-xl relative print-area"
              style={{ width: `${A4_WIDTH_PX}px`, height: `${A4_HEIGHT_PX}px` }}
              onMouseDown={(e) => {
                if (e.button === 1 || e.shiftKey) return; // let panning bubble up
                e.stopPropagation();
                setSelectedId(null);
              }}
            >
              {/* DIN 5008 zones */}
              {DIN_ZONES.map((zone, i) => (
                <div
                  key={i}
                  className="absolute border border-dashed border-sky-400/40 pointer-events-none no-print"
                  style={{ left: zone.x, top: zone.y, width: zone.width, height: zone.height }}
                >
                  {zone.height > 10 && (
                    <span className="text-[9px] text-sky-500/70 absolute -top-3.5 left-0 whitespace-nowrap">{zone.label}</span>
                  )}
                </div>
              ))}

              {elements.map((el) => (
                <CanvasElement
                  key={el.id}
                  element={el}
                  elements={elements}
                  isSelected={selectedId === el.id}
                  onSelect={setSelectedId}
                  onUpdate={handleUpdateElement}
                  onDelete={handleDeleteElement}
                  onSnap={setSnapGuides}
                  scale={zoom}
                />
              ))}

              {snapGuides.map((guide, i) => (
                <div
                  key={i}
                  className="absolute bg-pink-500 z-[10000] pointer-events-none no-print"
                  style={{
                    left: guide.orientation === 'vertical' ? `${guide.position}px` : 0,
                    top: guide.orientation === 'horizontal' ? `${guide.position}px` : 0,
                    width: guide.orientation === 'vertical' ? '1px' : '100%',
                    height: guide.orientation === 'horizontal' ? '1px' : '100%',
                  }}
                />
              ))}
            </div>
          </div>

          {/* Zoom controls */}
          <div
            className="no-print absolute bottom-6 left-6 flex items-center gap-1 bg-white p-1 rounded-xl border border-gray-200 shadow-md z-20"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button onClick={() => setZoom((z) => clampZoom(z - 0.1))} className={iconButton} title="Verkleinern (Strg+Mausrad)">
              <ZoomOut size={16} />
            </button>
            <button onClick={() => setZoom(1)} className="text-xs font-mono w-14 text-center py-2 rounded-lg hover:bg-gray-100" title="100 %">
              {Math.round(zoom * 100)}%
            </button>
            <button onClick={() => setZoom((z) => clampZoom(z + 0.1))} className={iconButton} title="Vergrößern (Strg+Mausrad)">
              <ZoomIn size={16} />
            </button>
            <div className="w-px h-5 bg-gray-200 mx-1" />
            <button onClick={fitToView} className={iconButton} title="Seite einpassen">
              <Maximize size={16} />
            </button>
          </div>

          {/* Legal check result (stays until closed) */}
          {validationIssues && (
            <div
              className="no-print absolute top-6 left-1/2 -translate-x-1/2 bg-white rounded-xl shadow-2xl border border-gray-200 p-4 z-50 animate-enter w-[26rem]"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 mb-2 font-bold text-black">
                {validationIssues.length === 0 ? (
                  <CheckCircle size={18} className="text-success" />
                ) : (
                  <AlertTriangle size={18} className="text-warning" />
                )}
                <span className="flex-1">
                  {validationIssues.length === 0 ? 'Alle Pflichtangaben vorhanden' : `${validationIssues.length} Hinweis(e)`}
                </span>
                <button onClick={() => setValidationIssues(null)} className="p-1 rounded hover:bg-gray-100 text-gray-400" aria-label="Schließen">
                  <X size={16} />
                </button>
              </div>
              {validationIssues.map((issue, i) => (
                <p key={i} className="text-xs text-gray-700 flex items-start gap-2 mt-1.5">
                  <span className="w-1.5 h-1.5 mt-1.5 shrink-0 rounded-full bg-warning" />
                  {issue}
                </p>
              ))}
              <p className="text-[10px] text-gray-400 mt-3">Automatische Prüfung anhand der Platzhalter – keine Rechtsberatung.</p>
            </div>
          )}
        </div>

        {/* Right: properties / layers */}
        <aside className="no-print flex flex-col bg-white border-l border-gray-200 w-80 z-20">
          <div className="flex border-b border-gray-200 p-1 gap-1">
            {(
              [
                { id: 'properties', label: 'Eigenschaften', icon: SlidersHorizontal },
                { id: 'layers', label: `Ebenen (${elements.length})`, icon: Layers },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
                  activeTab === tab.id ? 'bg-gray-100 text-black' : 'text-gray-500 hover:text-black'
                }`}
              >
                <tab.icon size={14} />
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {activeTab === 'properties' ? (
              <PropertiesPanel
                element={selectedElement}
                onUpdate={handleUpdateElement}
                onDelete={handleDeleteElement}
                onDuplicate={handleDuplicateElement}
              />
            ) : (
              <LayersPanel
                elements={elements}
                selectedId={selectedId}
                onSelect={(id) => {
                  setSelectedId(id);
                }}
                onReorder={handleReorderElement}
                onDelete={handleDeleteElement}
              />
            )}
          </div>
        </aside>
      </div>

      <Toast message={toastState.message} type={toastState.type} isVisible={toastState.isVisible} onClose={closeToast} />
    </div>
  );
};
