import type { AppDeps } from '../app-deps';
import type { InvoiceRecord } from '../store/types';

export async function sendPaymentReceipt(
  deps: AppDeps,
  input: {
    organizationId: string;
    toEmail: string;
    invoice: InvoiceRecord;
    orgName: string;
  },
): Promise<{ sent: boolean; reason?: 'no_sender' | 'send_failed' }> {
  // Receipts come from the platform's own billing mailbox, which must exist on
  // the mail engine (for example billing@rokeshcloud.com). Without it, skip.
  const fromAddress = billingFromAddress();
  if (!fromAddress) return { sent: false, reason: 'no_sender' };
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
      principalId: 'platform-billing',
      mailboxAddress: fromAddress,
      from: fromAddress,
      to: [input.toEmail],
      subject: `Receipt ${input.invoice.invoiceNumber}`,
      text: body,
      sizeBytes: Buffer.byteLength(body),
    });
    return { sent: true };
  } catch {
    return { sent: false, reason: 'send_failed' };
  }
}

export function billingFromAddress(): string | null {
  const value = process.env.BILLING_FROM_ADDRESS?.trim().toLowerCase() ?? '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}
