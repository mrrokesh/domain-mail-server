import { Worker, Queue } from 'bullmq';
import { loadEnvFile } from '../config';
import { QUEUE, redisConnection } from './queues';
import {
  processAttackSim,
  processCampaign,
  processDunning,
  processMailImport,
  processPartner,
  processSiem,
} from './processors';

loadEnvFile();

const connection = redisConnection();
if (!connection) {
  console.error('REDIS_URL is required for the worker process');
  process.exit(1);
}

const workers = [
  new Worker(QUEUE.siem, processSiem, { connection }),
  new Worker(QUEUE.partner, processPartner, { connection }),
  new Worker(QUEUE.campaigns, processCampaign, { connection }),
  new Worker(QUEUE.mailImport, processMailImport, { connection }),
  new Worker(QUEUE.attackSim, processAttackSim, { connection }),
  new Worker(QUEUE.dunning, processDunning, { connection }),
];

const dunning = new Queue(QUEUE.dunning, { connection });
await dunning.upsertJobScheduler(
  'dunning-hourly',
  { every: 60 * 60 * 1000 },
  {
    name: 'scan',
    data: { at: new Date().toISOString() },
    opts: { removeOnComplete: 20 },
  },
);

for (const worker of workers) {
  worker.on('failed', (job, err) => {
    console.error(`job failed ${job?.queueName}/${job?.id}`, err.message);
  });
  worker.on('completed', (job) => {
    console.log(`job completed ${job.queueName}/${job.id}`);
  });
}

console.log('MR Rokesh workers listening on', Object.values(QUEUE).join(', '));

async function shutdown() {
  await Promise.all(workers.map((worker) => worker.close()));
  await dunning.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
