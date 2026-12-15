// XRechnung 3.0 (CII syntax). Builds on the normalized e-invoice model and
// adds the German CIUS requirements (BR-DE-*): buyer reference (Leitweg-ID),
// seller contact, electronic addresses and IBAN for SEPA credit transfer.
import type { AppSettings, Client, Invoice } from '../../types';
import { normalizeInvoiceForEinvoice, type NormalizedEinvoice } from './normalizeInvoiceForEinvoice';

export const XRECHNUNG_GUIDELINE_ID = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
const PEPPOL_BUSINESS_PROCESS = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

export interface XRechnungExtras {
  buyerReference: string; // BT-10
  sellerContact: { name: string; phone: string; email: string }; // BT-41..43
  sellerEmail: string; // BT-34
  buyerEmail: string; // BT-49
  iban: string; // BT-84
  bic?: string; // BT-86
  accountName?: string; // BT-85
}

const xmlEscape = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

const amount = (value: number): string => value.toFixed(2);
const quantity = (value: number): string => Number(value.toFixed(6)).toString();
const date102 = (iso: string): string => iso.replaceAll('-', '');

const fail = (label: string, where: string): never => {
  throw new Error(`XRechnung fehlgeschlagen: „${label}“ fehlt (${where}).`);
};

// Collects and checks everything XRechnung needs in addition to EN 16931.
export const prepareXRechnung = (
  invoice: Invoice,
  settings: AppSettings,
  client: Pick<Client, 'leitwegId' | 'customerNumber' | 'email'> | null,
): { doc: NormalizedEinvoice; extras: XRechnungExtras } => {
  const doc = normalizeInvoiceForEinvoice(invoice, settings);
  const company = settings.company;
  const iban = settings.finance.iban.replace(/\s+/g, '').toUpperCase();
  const buyerEmail = (invoice.clientEmail || client?.email || '').trim();
  // BT-10 is mandatory. Public authorities give a Leitweg-ID; for business
  // customers any agreed reference is fine – the customer number is used.
  const buyerReference = (client?.leitwegId || client?.customerNumber || invoice.clientNumber || '').trim();

  const extras: XRechnungExtras = {
    buyerReference: buyerReference || fail('Leitweg-ID oder Kundennummer', 'Kunde'),
    sellerContact: {
      name: company.owner.trim() || company.name.trim() || fail('Inhaber/Ansprechpartner', 'Einstellungen → Firma'),
      phone: company.phone.trim() || fail('Telefon', 'Einstellungen → Firma'),
      email: company.email.trim() || fail('E-Mail', 'Einstellungen → Firma'),
    },
    sellerEmail: company.email.trim() || fail('E-Mail', 'Einstellungen → Firma'),
    buyerEmail: buyerEmail || fail('E-Mail des Kunden', 'Rechnung/Kunde'),
    iban: iban || fail('IBAN', 'Einstellungen → Finanzen'),
    bic: settings.finance.bic.trim() || undefined,
    accountName: company.name.trim() || undefined,
  };
  if (!doc.seller.vatId && !doc.seller.taxId) fail('Steuernummer oder USt-IdNr.', 'Einstellungen → Finanzen');
  return { doc, extras };
};

export const buildXRechnungXml = (doc: NormalizedEinvoice, extras: XRechnungExtras): string => {
  const category = doc.lines[0]?.taxCategoryCode ?? 'S';
  const rate = doc.lines[0]?.taxRate ?? 0;
  const exemptionReason = doc.lines[0]?.taxExemptionReason;

  const lines = doc.lines
    .map(
      (line) => `    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument>
        <ram:LineID>${xmlEscape(line.lineId)}</ram:LineID>
      </ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>
        <ram:Name>${xmlEscape(line.name)}</ram:Name>
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice>
          <ram:ChargeAmount>${amount(line.netUnitPrice)}</ram:ChargeAmount>
        </ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery>
        <ram:BilledQuantity unitCode="${xmlEscape(line.unitCode)}">${quantity(line.quantity)}</ram:BilledQuantity>
      </ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>${line.taxCategoryCode}</ram:CategoryCode>
          <ram:RateApplicablePercent>${amount(line.taxRate)}</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>${amount(line.netLineTotal)}</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>`,
    )
    .join('\n');

  const taxRegistrations = [
    doc.seller.vatId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${xmlEscape(doc.seller.vatId)}</ram:ID></ram:SpecifiedTaxRegistration>` : '',
    doc.seller.taxId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${xmlEscape(doc.seller.taxId)}</ram:ID></ram:SpecifiedTaxRegistration>` : '',
  ]
    .filter(Boolean)
    .join('\n        ');

  const preceding = doc.precedingInvoice
    ? `
      <ram:InvoiceReferencedDocument>
        <ram:IssuerAssignedID>${xmlEscape(doc.precedingInvoice.number)}</ram:IssuerAssignedID>${
          doc.precedingInvoice.issueDate
            ? `
        <ram:FormattedIssueDateTime>
          <qdt:DateTimeString format="102">${date102(doc.precedingInvoice.issueDate)}</qdt:DateTimeString>
        </ram:FormattedIssueDateTime>`
            : ''
        }
      </ram:InvoiceReferencedDocument>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"
  xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:BusinessProcessSpecifiedDocumentContextParameter>
      <ram:ID>${PEPPOL_BUSINESS_PROCESS}</ram:ID>
    </ram:BusinessProcessSpecifiedDocumentContextParameter>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>${XRECHNUNG_GUIDELINE_ID}</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${xmlEscape(doc.invoiceNumber)}</ram:ID>
    <ram:TypeCode>${doc.typeCode}</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">${date102(doc.issueDate)}</udt:DateTimeString>
    </ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
${lines}
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>${xmlEscape(extras.buyerReference)}</ram:BuyerReference>
      <ram:SellerTradeParty>${
        // BR-CO-26: without VAT ID the seller needs another identifier; the
        // tax number (Steuernummer) is stated as seller identifier (BT-29).
        !doc.seller.vatId && doc.seller.taxId
          ? `
        <ram:ID>${xmlEscape(doc.seller.taxId)}</ram:ID>`
          : ''
      }
        <ram:Name>${xmlEscape(doc.seller.name)}</ram:Name>
        <ram:DefinedTradeContact>
          <ram:PersonName>${xmlEscape(extras.sellerContact.name)}</ram:PersonName>
          <ram:TelephoneUniversalCommunication>
            <ram:CompleteNumber>${xmlEscape(extras.sellerContact.phone)}</ram:CompleteNumber>
          </ram:TelephoneUniversalCommunication>
          <ram:EmailURIUniversalCommunication>
            <ram:URIID>${xmlEscape(extras.sellerContact.email)}</ram:URIID>
          </ram:EmailURIUniversalCommunication>
        </ram:DefinedTradeContact>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>${xmlEscape(doc.seller.postalCode)}</ram:PostcodeCode>
          <ram:LineOne>${xmlEscape(doc.seller.street)}</ram:LineOne>
          <ram:CityName>${xmlEscape(doc.seller.city)}</ram:CityName>
          <ram:CountryID>${xmlEscape(doc.seller.countryCode)}</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:URIUniversalCommunication>
          <ram:URIID schemeID="EM">${xmlEscape(extras.sellerEmail)}</ram:URIID>
        </ram:URIUniversalCommunication>
        ${taxRegistrations}
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>${xmlEscape(doc.buyer.name)}</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>${xmlEscape(doc.buyer.postalCode)}</ram:PostcodeCode>
          <ram:LineOne>${xmlEscape(doc.buyer.street)}</ram:LineOne>
          <ram:CityName>${xmlEscape(doc.buyer.city)}</ram:CityName>
          <ram:CountryID>${xmlEscape(doc.buyer.countryCode)}</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:URIUniversalCommunication>
          <ram:URIID schemeID="EM">${xmlEscape(extras.buyerEmail)}</ram:URIID>
        </ram:URIUniversalCommunication>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery>${
      doc.billingPeriod
        ? ''
        : `
      <ram:ActualDeliverySupplyChainEvent>
        <ram:OccurrenceDateTime>
          <udt:DateTimeString format="102">${doc.deliveryDate.replaceAll('-', '')}</udt:DateTimeString>
        </ram:OccurrenceDateTime>
      </ram:ActualDeliverySupplyChainEvent>`
    }
    </ram:ApplicableHeaderTradeDelivery>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>${doc.currency}</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount>
          <ram:IBANID>${xmlEscape(extras.iban)}</ram:IBANID>${
            extras.accountName
              ? `
          <ram:AccountName>${xmlEscape(extras.accountName)}</ram:AccountName>`
              : ''
          }
        </ram:PayeePartyCreditorFinancialAccount>${
          extras.bic
            ? `
        <ram:PayeeSpecifiedCreditorFinancialInstitution>
          <ram:BICID>${xmlEscape(extras.bic)}</ram:BICID>
        </ram:PayeeSpecifiedCreditorFinancialInstitution>`
            : ''
        }
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>${amount(doc.totals.taxTotal)}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>${
          exemptionReason
            ? `
        <ram:ExemptionReason>${xmlEscape(exemptionReason)}</ram:ExemptionReason>`
            : ''
        }
        <ram:BasisAmount>${amount(doc.totals.lineNetTotal)}</ram:BasisAmount>
        <ram:CategoryCode>${category}</ram:CategoryCode>
        <ram:RateApplicablePercent>${amount(rate)}</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
${
        doc.billingPeriod
          ? `      <ram:BillingSpecifiedPeriod>
        <ram:StartDateTime>
          <udt:DateTimeString format="102">${doc.billingPeriod.start.replaceAll('-', '')}</udt:DateTimeString>
        </ram:StartDateTime>
        <ram:EndDateTime>
          <udt:DateTimeString format="102">${doc.billingPeriod.end.replaceAll('-', '')}</udt:DateTimeString>
        </ram:EndDateTime>
      </ram:BillingSpecifiedPeriod>
`
          : ''
      }      <ram:SpecifiedTradePaymentTerms>
        <ram:Description>Zahlbar bis ${doc.dueDate.split('-').reverse().join('.')} ohne Abzug.</ram:Description>
        <ram:DueDateDateTime>
          <udt:DateTimeString format="102">${date102(doc.dueDate)}</udt:DateTimeString>
        </ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${amount(doc.totals.lineNetTotal)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${amount(doc.totals.lineNetTotal)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="${doc.currency}">${amount(doc.totals.taxTotal)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${amount(doc.totals.grandTotal)}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>${amount(doc.totals.grandTotal)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>${preceding}
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
};
