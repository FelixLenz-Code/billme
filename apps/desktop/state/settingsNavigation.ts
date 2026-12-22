// Remembers where the template editor was opened from (the templates page or
// the settings), so "Zurück" leads there and the settings reopen on the
// templates tab.

export type TemplateEditorOrigin = 'templates' | 'settings';

let editorOrigin: TemplateEditorOrigin = 'templates';
let pendingSettingsTab: string | null = null;

export const setTemplateEditorOrigin = (origin: TemplateEditorOrigin) => {
  editorOrigin = origin;
};

/** Path to return to from the editor; arms the settings tab if needed. */
export const takeTemplateEditorReturnPath = (): '/templates' | '/settings' => {
  const origin = editorOrigin;
  editorOrigin = 'templates';
  if (origin === 'settings') {
    pendingSettingsTab = 'templates';
    return '/settings';
  }
  return '/templates';
};

/** Tab the settings should open with once, or null for the default. */
export const consumePendingSettingsTab = (): string | null => {
  const tab = pendingSettingsTab;
  pendingSettingsTab = null;
  return tab;
};

// Templates list: last shown kind, so returning from the editor shows the same list.
let templatesKind: 'invoice' | 'offer' = 'invoice';
export const getTemplatesKind = () => templatesKind;
export const setTemplatesKind = (kind: 'invoice' | 'offer') => {
  templatesKind = kind;
};
