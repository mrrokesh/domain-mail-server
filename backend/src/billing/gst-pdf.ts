import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { InvoiceRecord } from '../store/types';

/**
 * The built-in PDF fonts (Helvetica) have no glyph for the rupee sign, so a
 * "₹" would print as a broken character. Amounts use the INR code instead,
 * with Indian digit grouping (1,23,456.00).
 */
export function paiseToInr(paise: number): string {
  const rupees = (paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `INR ${rupees}`;
}

export async function writeGstInvoicePdf(invoice: InvoiceRecord, orgName: string): Promise<string> {
  const root = process.env.INVOICE_PDF_DIR?.trim() || 'data/invoices';
  const filePath = join(root, invoice.organizationId, `${invoice.invoiceNumber}.pdf`);
  mkdirSync(dirname(filePath), { recursive: true });

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const stream = createWriteStream(filePath);
    doc.pipe(stream);
    doc.fontSize(18).text('Tax Invoice — MR Rokesh Mail', { align: 'left' });
    doc.moveDown();
    doc.fontSize(11).text(`Invoice: ${invoice.invoiceNumber}`);
    doc.text(`Date: ${invoice.createdAt.toISOString().slice(0, 10)}`);
    doc.text(`Bill to: ${orgName}`);
    if (invoice.gstin) doc.text(`GSTIN: ${invoice.gstin}`);
    doc.text(`Place of supply: ${invoice.placeOfSupply}`);
    doc.text(`SAC: ${invoice.sacCode}`);
    doc.moveDown();
    doc.text(`Taxable: ${paiseToInr(invoice.taxablePaise)}`);
    if (invoice.igstPaise > 0) {
      doc.text(`IGST: ${paiseToInr(invoice.igstPaise)}`);
    } else {
      doc.text(`CGST: ${paiseToInr(invoice.cgstPaise)}`);
      doc.text(`SGST: ${paiseToInr(invoice.sgstPaise)}`);
    }
    doc.fontSize(13).text(`Total: ${paiseToInr(invoice.totalPaise)}`);
    doc.moveDown();
    doc.fontSize(9).fillColor('#666').text('This is a computer-generated GST invoice.');
    doc.end();
    stream.on('finish', () => resolve());
    stream.on('error', reject);
  });

  return filePath;
}
