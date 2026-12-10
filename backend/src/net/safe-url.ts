import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Guards for URLs that customers give us and that our servers then call
 * (SIEM and partner webhooks). Without these, a customer could make the API
 * or the worker reach internal services such as Redis, the Stalwart admin
 * port or a cloud metadata endpoint.
 */

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp'];

/** True for loopback, private, link-local, CGNAT, multicast and other non-public ranges. */
export function isPrivateAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) {
    const [a = 0, b = 0] = address.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (kind === 6) {
    const lower = address.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped?.[1]) return isPrivateAddress(mapped[1]);
    return (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('ff')
    );
  }
  return false;
}

/**
 * Checks the URL text alone: https, no login in the URL, default port, and a
 * public-looking host. Returns a reason when it is not allowed.
 */
export function publicHttpsUrlProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'Use a full https URL.';
  }
  if (url.protocol !== 'https:') return 'Use an https URL.';
  if (url.username || url.password) return 'Do not put a login in the URL.';
  if (url.port && url.port !== '443') return 'Use the standard https port.';
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isIP(host)) return isPrivateAddress(host) ? 'Use a public address.' : null;
  if (host === 'localhost' || !host.includes('.')) return 'Use a public host name.';
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return 'Use a public host name.';
  return null;
}

/**
 * Full check right before a call: the URL text, then every address the host
 * resolves to. Throws when the call must not be made.
 */
export async function assertPublicHttpsUrl(
  raw: string,
  resolve: (host: string) => Promise<{ address: string }[]> = (host) =>
    lookup(host, { all: true, verbatim: true }),
): Promise<URL> {
  const problem = publicHttpsUrlProblem(raw);
  if (problem) throw new Error(problem);
  const url = new URL(raw);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return url;
  const addresses = await resolve(host);
  if (addresses.length === 0 || addresses.some((row) => isPrivateAddress(row.address))) {
    throw new Error('Host resolves to a private address.');
  }
  return url;
}
