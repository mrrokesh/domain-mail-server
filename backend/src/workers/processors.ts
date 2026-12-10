import type { Job } from 'bullmq';
import { loadEnvFile } from '../config';
import { MockMailPlane } from '../mail/mock-plane';
import { HttpStalwartPlane } from '../mail/http-stalwart';
import type { MailPlane } from '../mail/plane';
import { assertPublicHttpsUrl } from '../net/safe-url';
import { siemSigningSecret, signBody } from './enqueue';

loadEnvFile();

function mailPlane(): MailPlane {
  const token = process.env.STALWART_ADMIN_TOKEN ?? '';
  if (process.env.MAIL_PLANE === 'http' && token && !token.includes('CHANGE_ME')) {
    return new HttpStalwartPlane(
      process.env.STALWART_API_URL ?? 'http://127.0.0.1:8081',
      token,
      fetch,
    );
  }
  return new MockMailPlane();
}

export async function processSiem(job: Job): Promise<{ delivered: boolean }> {
  const data = job.data as {
    kind: 'webhook' | 'syslog';
    target: string;
    event: Record<string, unknown>;
    organizationId: string;
  };
  if (data.kind !== 'webhook') {
    return { delivered: false };
  }
  const secret = siemSigningSecret();
  if (!secret) return { delivered: false };
  const body = JSON.stringify(data.event);
  return postSigned(data.target, body, signBody(secret, body));
}

export async function processPartner(job: Job): Promise<{ delivered: boolean }> {
  const data = job.data as {
    url: string;
    signingSecret: string;
    payload: Record<string, unknown>;
  };
  const body = JSON.stringify(data.payload);
  return postSigned(data.url, body, signBody(data.signingSecret, body));
}

/**
 * Posts to a customer URL only after checking it still resolves to a public
 * address. Redirects are not followed, so a public URL cannot bounce the call
 * to an internal one.
 */
export async function postSigned(
  target: string,
  body: string,
  signature: string,
  fetchImpl: typeof fetch = fetch,
  resolve?: (host: string) => Promise<{ address: string }[]>,
): Promise<{ delivered: boolean }> {
  try {
    const url = await assertPublicHttpsUrl(target, resolve);
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mr-signature': signature },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    return { delivered: response.ok };
  } catch {
    return { delivered: false };
  }
}

export async function processCampaign(job: Job): Promise<{ sent: number }> {
  const data = job.data as {
    organizationId: string;
    ownerUserId: string;
    fromAddress: string;
    to: string[];
    subject: string;
    text: string;
  };
  const mail = mailPlane();
  let sent = 0;
  for (const to of data.to.slice(0, 50)) {
    try {
      await mail.submitMessage({
        organizationId: data.organizationId,
        principalId: data.ownerUserId,
        mailboxAddress: data.fromAddress,
        from: data.fromAddress,
        to: [to],
        subject: data.subject,
        text: data.text,
        sizeBytes: Buffer.byteLength(data.text),
      });
      sent += 1;
    } catch {
      // continue remaining recipients
    }
  }
  return { sent };
}

export async function processAttackSim(job: Job): Promise<{ sent: boolean }> {
  const data = job.data as {
    organizationId: string;
    principalId: string;
    fromAddress: string;
    toEmail: string;
    title: string;
  };
  const notice = `Attack simulation drill (authorized): ${data.title}. No action required.`;
  try {
    await mailPlane().submitMessage({
      organizationId: data.organizationId,
      principalId: data.principalId,
      mailboxAddress: data.fromAddress,
      from: data.fromAddress,
      to: [data.toEmail],
      subject: `[Simulation] ${data.title}`,
      text: notice,
      sizeBytes: Buffer.byteLength(notice),
    });
    return { sent: true };
  } catch {
    return { sent: false };
  }
}

export async function processMailImport(job: Job): Promise<never> {
  const data = job.data as { provider: string };
  // Not built yet: fail the job visibly instead of reporting it as accepted.
  throw new Error(`Mail import from ${data.provider} is not implemented yet.`);
}

export async function processDunning(job: Job): Promise<{ scanned: boolean; note: string }> {
  // Full org scan needs store wiring in worker boot; keep an honest heartbeat job.
  void job;
  return {
    scanned: false,
    note: 'Dunning is not implemented yet: no accounts were checked and no reminders were sent.',
  };
}
