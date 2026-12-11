/** How each DNS record we generate is explained to a customer, in the order they should add them. */
export interface RecordInfo {
  purpose: string;
  title: string;
  why: string;
  tier: 'verify' | 'receive' | 'send' | 'recommended';
}

export const RECORD_INFO: RecordInfo[] = [
  {
    purpose: 'ownership',
    title: 'Prove you own the domain',
    why: 'A TXT record only you can add. We look for it, then unlock your mailboxes.',
    tier: 'verify',
  },
  {
    purpose: 'mx',
    title: 'Receive email (MX)',
    why: 'Tells the internet to deliver mail for your domain to our servers.',
    tier: 'receive',
  },
  {
    purpose: 'spf',
    title: 'Allow us to send for you (SPF)',
    why: 'Lists who may send mail as your domain, so it is not marked as spam.',
    tier: 'send',
  },
  {
    purpose: 'dkim',
    title: 'Sign your mail (DKIM)',
    why: 'A digital signature that proves your messages were not changed on the way.',
    tier: 'send',
  },
  {
    purpose: 'dmarc',
    title: 'Block spoofing (DMARC)',
    why: 'Tells receivers what to do with mail that fails SPF or DKIM. Starts in monitor mode.',
    tier: 'recommended',
  },
  {
    purpose: 'autoconfig',
    title: 'Auto-setup for Thunderbird and phones',
    why: 'Lets mail apps find the right server settings from just your email address.',
    tier: 'recommended',
  },
  {
    purpose: 'autodiscover',
    title: 'Auto-setup for Outlook',
    why: 'Same, for Outlook and Exchange-style clients.',
    tier: 'recommended',
  },
  {
    purpose: 'mta-sts',
    title: 'Force encrypted delivery (MTA-STS)',
    why: 'Requires other mail servers to use TLS when sending to you.',
    tier: 'recommended',
  },
  {
    purpose: 'tls-rpt',
    title: 'TLS failure reports',
    why: 'Sends you a report if encrypted delivery to your domain fails.',
    tier: 'recommended',
  },
];

export const TIER_TITLE: Record<RecordInfo['tier'], { title: string; hint: string }> = {
  verify: { title: '1. Verify your domain', hint: 'Required to create mailboxes.' },
  receive: { title: '2. Receive mail', hint: 'Required for incoming mail.' },
  send: { title: '3. Send mail that lands in the inbox', hint: 'Required for outgoing mail.' },
  recommended: { title: '4. Recommended', hint: 'Better security and easier app setup.' },
};

export interface DnsRecord {
  type: string;
  host: string;
  value: string;
  purpose: string;
}

/** `_dmarc.example.com` on `example.com` becomes `_dmarc`; the bare domain becomes `@`. */
export function relativeHost(host: string, domain: string): string {
  if (host === domain) return '@';
  return host.endsWith(`.${domain}`) ? host.slice(0, -(domain.length + 1)) : host;
}

/** MX values come as "10 mx1.example.com". Split them for registrars with a priority field. */
export function splitMx(value: string): { priority: string; target: string } {
  const [priority, ...rest] = value.split(/\s+/);
  return { priority: priority ?? '10', target: rest.join(' ') };
}

export const REGISTRAR_TIPS: Array<{ name: string; tip: string }> = [
  {
    name: 'GoDaddy, Namecheap, Hostinger, BigRock',
    tip: 'Open the domain, then DNS or Advanced DNS, and choose Add record. Put the short name in Host and the long text in Value. Use @ for the bare domain.',
  },
  {
    name: 'Cloudflare',
    tip: 'Open DNS, then Records. Keep the orange proxy cloud off (DNS only) for the mail, autoconfig and autodiscover records.',
  },
  {
    name: 'Google Domains or Squarespace',
    tip: 'Open DNS, then Custom records. Host name is the short name. Data is the value.',
  },
  {
    name: 'Anything else',
    tip: 'Look for DNS, Zone editor, or Manage DNS. If the host already ends in your domain, enter only the short name.',
  },
];
