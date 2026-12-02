import type { AppDeps } from '../app-deps';
import type { InvoiceRecord } from '../store/types';

export async function sendPaymentReceipt(
  deps: AppDeps,
  input: {
    organizationId: string;
    principalId: string;
    fromAddress: string;
    toEmail: string;
    invoice: InvoiceRecord;
    orgName: string;
  },
): Promise<{ sent: boolean }> {
  const total = (input.invoice.totalPaise / 100).toFixed(2);
  const body = [
    `Hi,`,
    ``,
    `Payment received for ${input.orgName}.`,
    `Invoice ${input.invoice.invoiceNumber} — INR ${total}.`,
    input.invoice.pdfPath
      ? `A GST PDF invoice was generated for your records.`
      : `Your subscription is active.`,
    ``,
    `— MR Rokesh Mail Billing`,
  ].join('\n');
  try {
    await deps.mail.submitMessage({
      organizationId: input.organizationId,
      principalId: input.principalId,
      mailboxAddress: input.fromAddress,
      from: input.fromAddress,
      to: [input.toEmail],
      subject: `Receipt ${input.invoice.invoiceNumber}`,
      text: body,
      sizeBytes: Buffer.byteLength(body),
    });
    return { sent: true };
  } catch {
    return { sent: false };
  }
}
