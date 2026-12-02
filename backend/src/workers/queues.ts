import { Queue, type ConnectionOptions } from 'bullmq';

export const QUEUE = {
  siem: 'siem-dispatch',
  partner: 'partner-webhooks',
  dunning: 'dunning',
  campaigns: 'campaigns',
  mailImport: 'mail-import',
  attackSim: 'attack-sim',
} as const;

export function redisConnection(): ConnectionOptions | null {
  if (
    (process.env.NODE_ENV === 'test' || process.env.VITEST) &&
    process.env.WORKER_ENABLED !== '1'
  ) {
    return null;
  }
  const url = process.env.REDIS_URL?.trim() ?? '';
  if (!url || url.includes('CHANGE_ME')) return null;
  try {
    const parsed = new URL(url);
    return {
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      maxRetriesPerRequest: null,
    };
  } catch {
    return null;
  }
}

export function createQueue(name: string): Queue | null {
  const connection = redisConnection();
  if (!connection) return null;
  return new Queue(name, { connection });
}
