import { createHash, createHmac, randomUUID } from 'node:crypto';
import { QUEUE, createQueue } from './queues';

export async function enqueueSiemDispatch(job: {
  organizationId: string;
  destinationId: string;
  kind: 'webhook' | 'syslog';
  target: string;
  event: Record<string, unknown>;
}): Promise<{ queued: boolean }> {
  // Unsigned events cannot be trusted by the receiver, so nothing is sent without a secret.
  if (!siemSigningSecret()) return { queued: false };
  const queue = createQueue(QUEUE.siem);
  if (!queue) return { queued: false };
  await queue.add('dispatch', job, {
    removeOnComplete: 100,
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
  });
  await queue.close();
  return { queued: true };
}

export async function enqueuePartnerWebhook(job: {
  organizationId: string;
  url: string;
  signingSecret: string;
  payload: Record<string, unknown>;
}): Promise<{ queued: boolean }> {
  const queue = createQueue(QUEUE.partner);
  if (!queue) return { queued: false };
  await queue.add('dispatch', job, {
    removeOnComplete: 100,
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
  });
  await queue.close();
  return { queued: true };
}

export async function enqueueCampaignSend(job: {
  organizationId: string;
  campaignId: string;
  ownerUserId: string;
  fromAddress: string;
  to: string[];
  subject: string;
  text: string;
}): Promise<{ queued: boolean }> {
  const queue = createQueue(QUEUE.campaigns);
  if (!queue) return { queued: false };
  await queue.add('send', job, { removeOnComplete: 50, attempts: 2 });
  await queue.close();
  return { queued: true };
}

export async function enqueueMailImport(job: {
  organizationId: string;
  userId: string;
  provider: 'imap' | 'google' | 'm365';
}): Promise<{ queued: boolean; status: 'queued' | 'pending_oauth' | 'not_available' }> {
  // The import worker is not built yet, so nothing is queued for it.
  if (process.env.MAIL_IMPORT_ENABLED !== '1') return { queued: false, status: 'not_available' };
  const google = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const m365 = process.env.M365_OAUTH_CLIENT_ID?.trim();
  if (job.provider === 'google' && (!google || google.includes('CHANGE_ME'))) {
    return { queued: false, status: 'pending_oauth' };
  }
  if (job.provider === 'm365' && (!m365 || m365.includes('CHANGE_ME'))) {
    return { queued: false, status: 'pending_oauth' };
  }
  const queue = createQueue(QUEUE.mailImport);
  if (!queue) return { queued: false, status: 'pending_oauth' };
  await queue.add('import', job, { removeOnComplete: 50, attempts: 2 });
  await queue.close();
  return { queued: true, status: 'queued' };
}

export async function enqueueAttackSim(job: {
  organizationId: string;
  simulationId: string;
  toEmail: string;
  principalId: string;
  fromAddress: string;
  title: string;
}): Promise<{ queued: boolean }> {
  const queue = createQueue(QUEUE.attackSim);
  if (!queue) return { queued: false };
  await queue.add('send-one', job, { removeOnComplete: 20, attempts: 1 });
  await queue.close();
  return { queued: true };
}

export function siemSigningSecret(): string | null {
  const secret = process.env.SIEM_SIGNING_SECRET?.trim() ?? '';
  return secret.length >= 16 && !secret.includes('CHANGE_ME') ? secret : null;
}

export function signBody(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export function contentHash(body: string): string {
  return createHash('sha256').update(body).digest('hex');
}

export function newJobId(): string {
  return randomUUID();
}
