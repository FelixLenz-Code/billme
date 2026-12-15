import type { NormalizedEinvoice } from './normalizeInvoiceForEinvoice';

const xmlEscape = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

const formatAmount = (value: number): string => value.toFixed(2);
const formatQuantity = (value: number): string => Number(value.toFixed(6)).toString();

export const buildZugferdXml = (doc: NormalizedEinvoice): string => {
  const linesXml = doc.lines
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
          <ram:ChargeAmount>${formatAmount(line.netUnitPrice)}</ram:ChargeAmount>
        </ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery>
        <ram:BilledQuantity unitCode="${xmlEscape(line.unitCode)}">${formatQuantity(line.quantity)}</ram:BilledQuantity>
      </ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>${line.taxCategoryCode}</ram:CategoryCode>
          <ram:RateApplicablePercent>${formatAmount(line.taxRate)}</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>${formatAmount(line.netLineTotal)}</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>`,
    )
    .join('\n');

  // CII order: CalculatedAmount, TypeCode, ExemptionReason, BasisAmount, …
  const exemptionXml = doc.lines[0]?.taxExemptionReason
    ? `
        <ram:ExemptionReason>${xmlEscape(doc.lines[0].taxExemptionReason)}</ram:ExemptionReason>`
    : '';

  const precedingXml = doc.precedingInvoice
    ? `
      <ram:InvoiceReferencedDocument>
        <ram:IssuerAssignedID>${xmlEscape(doc.precedingInvoice.number)}</ram:IssuerAssignedID>${
          doc.precedingInvoice.issueDate
            ? `
        <ram:FormattedIssueDateTime>
          <qdt:DateTimeString format="102">${doc.precedingInvoice.issueDate.replaceAll('-', '')}</qdt:DateTimeString>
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
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${xmlEscape(doc.invoiceNumber)}</ram:ID>
    <ram:TypeCode>${doc.typeCode}</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">${doc.issueDate.replaceAll('-', '')}</udt:DateTimeString>
    </ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
${linesXml}
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>${
        // BR-CO-26: without VAT ID the seller needs another identifier; the
        // tax number (Steuernummer) is stated as seller identifier (BT-29).
        !doc.seller.vatId && doc.seller.taxId
          ? `
        <ram:ID>${xmlEscape(doc.seller.taxId)}</ram:ID>`
          : ''
      }
        <ram:Name>${xmlEscape(doc.seller.name)}</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>${xmlEscape(doc.seller.postalCode)}</ram:PostcodeCode>
          <ram:LineOne>${xmlEscape(doc.seller.street)}</ram:LineOne>
          <ram:CityName>${xmlEscape(doc.seller.city)}</ram:CityName>
          <ram:CountryID>${xmlEscape(doc.seller.countryCode)}</ram:CountryID>
        </ram:PostalTradeAddress>
        ${doc.seller.vatId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${xmlEscape(doc.seller.vatId)}</ram:ID></ram:SpecifiedTaxRegistration>` : ''}
        ${doc.seller.taxId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${xmlEscape(doc.seller.taxId)}</ram:ID></ram:SpecifiedTaxRegistration>` : ''}
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>${xmlEscape(doc.buyer.name)}</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>${xmlEscape(doc.buyer.postalCode)}</ram:PostcodeCode>
          <ram:LineOne>${xmlEscape(doc.buyer.street)}</ram:LineOne>
          <ram:CityName>${xmlEscape(doc.buyer.city)}</ram:CityName>
          <ram:CountryID>${xmlEscape(doc.buyer.countryCode)}</ram:CountryID>
        </ram:PostalTradeAddress>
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
      <ram:SpecifiedTradeSettlementPaymentMeans>${
        // 58 = SEPA credit transfer requires the IBAN (BR-CO-27); without a
        // configured IBAN the means is "not defined" (1).
        doc.payment
          ? `
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount>
          <ram:IBANID>${xmlEscape(doc.payment.iban)}</ram:IBANID>${
            doc.payment.accountName
              ? `
          <ram:AccountName>${xmlEscape(doc.payment.accountName)}</ram:AccountName>`
              : ''
          }
        </ram:PayeePartyCreditorFinancialAccount>${
          doc.payment.bic
            ? `
        <ram:PayeeSpecifiedCreditorFinancialInstitution>
          <ram:BICID>${xmlEscape(doc.payment.bic)}</ram:BICID>
        </ram:PayeeSpecifiedCreditorFinancialInstitution>`
            : ''
        }`
          : `
        <ram:TypeCode>1</ram:TypeCode>`
      }
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>${formatAmount(doc.totals.taxTotal)}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>${exemptionXml}
        <ram:BasisAmount>${formatAmount(doc.totals.lineNetTotal)}</ram:BasisAmount>
        <ram:CategoryCode>${doc.lines[0]?.taxCategoryCode ?? 'S'}</ram:CategoryCode>
        <ram:RateApplicablePercent>${formatAmount(doc.lines[0]?.taxRate ?? 0)}</ram:RateApplicablePercent>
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
        <ram:DueDateDateTime>
          <udt:DateTimeString format="102">${doc.dueDate.replaceAll('-', '')}</udt:DateTimeString>
        </ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${formatAmount(doc.totals.lineNetTotal)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${formatAmount(doc.totals.lineNetTotal)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="${doc.currency}">${formatAmount(doc.totals.taxTotal)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${formatAmount(doc.totals.grandTotal)}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>${formatAmount(doc.totals.grandTotal)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>${precedingXml}
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
};
