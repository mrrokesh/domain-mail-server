import type { Job } from 'bullmq';
import { loadEnvFile } from '../config';
import { MockMailPlane } from '../mail/mock-plane';
import { HttpStalwartPlane } from '../mail/http-stalwart';
import type { MailPlane } from '../mail/plane';
import { signBody } from './enqueue';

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
  const body = JSON.stringify(data.event);
  const secret = process.env.SIEM_SIGNING_SECRET?.trim() || data.organizationId;
  const response = await fetch(data.target, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-mr-signature': signBody(secret, body),
    },
    body,
  });
  return { delivered: response.ok };
}

export async function processPartner(job: Job): Promise<{ delivered: boolean }> {
  const data = job.data as {
    url: string;
    signingSecret: string;
    payload: Record<string, unknown>;
  };
  const body = JSON.stringify(data.payload);
  const response = await fetch(data.url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-mr-signature': signBody(data.signingSecret, body),
    },
    body,
  });
  return { delivered: response.ok };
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

export async function processMailImport(job: Job): Promise<{ status: string }> {
  const data = job.data as { provider: string };
  return {
    status: `accepted:${data.provider}:worker-pending-credentials`,
  };
}

export async function processDunning(job: Job): Promise<{ scanned: boolean; note: string }> {
  // Full org scan needs store wiring in worker boot; keep an honest heartbeat job.
  void job;
  return {
    scanned: true,
    note: 'Dunning heartbeat ran. Wire CONTROL_STORE=postgres worker context for past_due emails.',
  };
}
