import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export const UnsavedChangesDialog: React.FC<{
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}> = ({ saving, onSave, onDiscard, onCancel }) => {
  const saveRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    saveRef.current?.focus();
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onCancel();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onCancel, saving]);

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-title"
        aria-describedby="unsaved-text"
        className="bg-white text-gray-900 rounded-3xl shadow-2xl w-full max-w-lg p-8"
      >
        <h2 id="unsaved-title" className="text-xl font-bold">Ungespeicherte Änderungen</h2>
        <p id="unsaved-text" className="text-sm text-gray-600 mt-2">
          Du hast Einstellungen geändert, aber noch nicht gespeichert. Was soll damit passieren?
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={saving}
            className="px-5 py-3 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-50"
          >
            Abbrechen
          </button>
          <button
            onClick={onDiscard}
            disabled={saving}
            className="px-5 py-3 rounded-xl text-sm font-bold bg-white border border-gray-200 text-error hover:bg-error-bg transition-colors disabled:opacity-50"
          >
            Verwerfen
          </button>
          <button
            ref={saveRef}
            onClick={onSave}
            disabled={saving}
            className="px-5 py-3 rounded-xl text-sm font-bold bg-black text-accent hover:bg-gray-800 transition-colors disabled:opacity-50"
          >
            {saving ? 'Speichert…' : 'Speichern'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
