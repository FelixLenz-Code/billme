import { describe, expect, it } from 'vitest';
import { INITIAL_INVOICE_TEMPLATE, INITIAL_OFFER_TEMPLATE } from '../constants';
import type { InvoiceElement } from '../types';
import { parseTemplateFile, serializeTemplate, templateFileName } from './templateTransfer';

describe('templateTransfer', () => {
  it('round-trips a template', () => {
    const elements = structuredClone(INITIAL_OFFER_TEMPLATE) as InvoiceElement[];
    const text = serializeTemplate({ kind: 'offer', name: 'Mein Angebot', elements });
    const parsed = parseTemplateFile(text);
    expect(parsed.kind).toBe('offer');
    expect(parsed.name).toBe('Mein Angebot');
    expect(parsed.elements).toEqual(elements);
  });

  it('rejects files that are not templates', () => {
    expect(() => parseTemplateFile('kein json')).toThrow(/JSON/);
    expect(() => parseTemplateFile('{"foo":1}')).toThrow(/keine Billme-Vorlage/);
    expect(() =>
      parseTemplateFile(JSON.stringify({ format: 'billme-template', version: 1, template: { kind: 'brief', name: 'x', elements: [] } })),
    ).toThrow(/Vorlagenart/);
    expect(() =>
      parseTemplateFile(JSON.stringify({ format: 'billme-template', version: 1, template: { kind: 'invoice', name: 'x', elements: [{ id: 1 }] } })),
    ).toThrow(/beschädigt/);
  });

  it('rejects files from a newer format version', () => {
    const text = JSON.stringify({
      format: 'billme-template',
      version: 99,
      template: { kind: 'invoice', name: 'x', elements: INITIAL_INVOICE_TEMPLATE },
    });
    expect(() => parseTemplateFile(text)).toThrow(/neueren/);
  });

  it('falls back to a default name', () => {
    const text = JSON.stringify({
      format: 'billme-template',
      version: 1,
      template: { kind: 'invoice', name: '   ', elements: INITIAL_INVOICE_TEMPLATE },
    });
    expect(parseTemplateFile(text).name).toBe('Importierte Vorlage');
  });

  it('builds safe file names', () => {
    expect(templateFileName('Rechnung: 2026/01')).toBe('Rechnung_ 2026_01.billme-vorlage.json');
    expect(templateFileName('')).toBe('Vorlage.billme-vorlage.json');
  });
});
