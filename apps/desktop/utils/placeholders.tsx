import type { AppSettings, Invoice } from '../types';
import {
  VARIABLE_GROUPS,
  replacePlaceholders as sharedReplacePlaceholders,
  renderTextWithPlaceholders,
  toServiceMonth,
  effectiveServiceMonth,
} from '@billme/desktop-utils/placeholders';

export { VARIABLE_GROUPS, renderTextWithPlaceholders, toServiceMonth, effectiveServiceMonth };
export const replacePlaceholders = (text: string, invoice: Invoice, settings: AppSettings): string =>
  sharedReplacePlaceholders(text, invoice, settings);

