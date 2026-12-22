// Export / import of document templates as JSON files, e.g. to move a layout to
// another computer or to share it. The file holds only the layout: name, kind
// and elements (images such as a logo are embedded as data URLs).

import { templateSchema } from '../ipc/schemas';
import type { DocumentTemplate, InvoiceElement } from '../types';

export const TEMPLATE_FILE_FORMAT = 'billme-template';
export const TEMPLATE_FILE_VERSION = 1;
export const TEMPLATE_FILE_EXTENSION = '.billme-vorlage.json';

export type TemplateFile = {
  format: typeof TEMPLATE_FILE_FORMAT;
  version: number;
  exportedAt: string;
  template: {
    kind: DocumentTemplate['kind'];
    name: string;
    elements: InvoiceElement[];
  };
};

export type ImportedTemplate = TemplateFile['template'];

export const serializeTemplate = (
  template: Pick<DocumentTemplate, 'kind' | 'name' | 'elements'>,
  now: Date = new Date(),
): string => {
  const file: TemplateFile = {
    format: TEMPLATE_FILE_FORMAT,
    version: TEMPLATE_FILE_VERSION,
    exportedAt: now.toISOString(),
    template: {
      kind: template.kind,
      name: template.name,
      elements: template.elements as InvoiceElement[],
    },
  };
  return JSON.stringify(file, null, 2);
};

export const templateFileName = (name: string): string => {
  const safe = name
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${safe || 'Vorlage'}${TEMPLATE_FILE_EXTENSION}`;
};

const elementsSchema = templateSchema.shape.elements;
const kindSchema = templateSchema.shape.kind;

/** Reads a template file; throws an Error with a German message if it is not one. */
export const parseTemplateFile = (text: string): ImportedTemplate => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist keine gültige JSON-Datei.');
  }
  if (!data || typeof data !== 'object') throw new Error('Die Datei enthält keine Billme-Vorlage.');
  const file = data as Partial<TemplateFile>;
  if (file.format !== TEMPLATE_FILE_FORMAT || !file.template) {
    throw new Error('Die Datei enthält keine Billme-Vorlage.');
  }
  if (typeof file.version !== 'number' || file.version > TEMPLATE_FILE_VERSION) {
    throw new Error('Die Vorlage stammt aus einer neueren Billme-Version. Bitte Billme aktualisieren.');
  }
  const kind = kindSchema.safeParse(file.template.kind);
  if (!kind.success) throw new Error('Unbekannte Vorlagenart (erwartet Rechnung oder Angebot).');
  const elements = elementsSchema.safeParse(file.template.elements);
  if (!elements.success) throw new Error('Die Elemente der Vorlage sind beschädigt oder unvollständig.');
  const name = typeof file.template.name === 'string' && file.template.name.trim()
    ? file.template.name.trim().slice(0, 200)
    : 'Importierte Vorlage';
  return { kind: kind.data, name, elements: elements.data as InvoiceElement[] };
};
