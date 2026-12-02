# Live DNS checklist (`rokeshcloud.com`)

Use with the Domains DNS wizard and [dns-setup.md](./dns-setup.md). Local Docker binds SMTP to loopback; publish MX hosts only on a public mail edge.

| Record  | Expected                                                          | Verify                                  |
| ------- | ----------------------------------------------------------------- | --------------------------------------- |
| MX      | `mx1.rokeshcloud.com` (priority 10)                               | Wizard check + `dig MX rokeshcloud.com` |
| SPF     | `v=spf1 include:spf.rokeshcloud.com -all`                         | Wizard + external checkers              |
| DKIM    | Selector TXT from tenant DKIM keys                                | Wizard after domain create              |
| DMARC   | `v=DMARC1; p=none; rua=mailto:dmarc@rokeshcloud.com` then tighten | Wizard                                  |
| MTA-STS | Policy host + `/.well-known/mta-sts.txt`                          | Browser + wizard                        |
| TLS-RPT | `rua=mailto:tlsrpt@rokeshcloud.com`                               | DNS TXT                                 |

Smarthost / public SMTP: configure Stalwart outbound relay on the deploy host after PTR matches HELO. See [deliverability.md](./deliverability.md).
