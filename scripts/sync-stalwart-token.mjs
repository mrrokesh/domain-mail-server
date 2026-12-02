import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const logs = execSync('docker logs mrrokesh-mail-stalwart-1', {
  encoding: 'utf8',
  maxBuffer: 10 * 1024 * 1024,
});

const patterns = [
  /Admin password:\s*(\S+)/i,
  /temporary password[:\s]+(\S+)/i,
  /password[:\s]+([A-Za-z0-9+/=_-]{8,})/i,
  /"password"\s*:\s*"([^"]+)"/,
];

let pw = null;
for (const pattern of patterns) {
  const match = logs.match(pattern);
  if (match?.[1]) {
    pw = match[1].replace(/["'`]/g, '');
    break;
  }
}

let env = readFileSync('.env', 'utf8');
if (!pw) {
  console.log('stalwart_token=not_found_in_logs');
  process.exit(0);
}

if (/^STALWART_ADMIN_TOKEN=/m.test(env)) {
  env = env.replace(/^STALWART_ADMIN_TOKEN=.*$/m, `STALWART_ADMIN_TOKEN=${pw}`);
} else {
  env += `\nSTALWART_ADMIN_TOKEN=${pw}\n`;
}
if (/^MAIL_PLANE=/m.test(env)) {
  env = env.replace(/^MAIL_PLANE=.*$/m, 'MAIL_PLANE=http');
} else {
  env += '\nMAIL_PLANE=http\n';
}
writeFileSync('.env', env);
console.log('stalwart_token=written mail_plane=http');
