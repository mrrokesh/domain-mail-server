# Limits

Last updated: 2026-11-26 · v0.1.0

Prices below are proposals from `PROJECT_BRIEF.md`, in INR per user per month, including 18% GST. They are not a published price list until billing ships.

Tiers are Free, Starter, Business, Business Plus, and Enterprise. Privacy is an add-on on Starter, Business, and Business Plus, and is included in Enterprise.

|                                     | Free                 | Starter              | Business             | Business Plus                             | Enterprise                           | Privacy add-on           |
| ----------------------------------- | -------------------- | -------------------- | -------------------- | ----------------------------------------- | ------------------------------------ | ------------------------ |
| Annual plan, billed monthly         | 0                    | 69                   | 149                  | 349                                       | from 699 (contract)                  | 99                       |
| Month-to-month                      | 0                    | 85                   | 179                  | 419                                       | n/a                                  | 119                      |
| Users                               | up to 3              | up to 300 self-serve | up to 300 self-serve | up to 300 self-serve                      | unlimited                            | per user                 |
| Mail storage                        | 10 GB (mail + drive) | 15 GB                | 50 GB                | 100 GB + auto-expanding archive to 1.5 TB | 100 GB + 1.5 TB archive              | n/a                      |
| Drive                               | shared 10 GB         | 5 GB                 | 50 GB                | 1 TB                                      | 5 TB pooled                          | n/a                      |
| Native attachment                   | 25 MB                | 50 MB                | 100 MB               | 150 MB                                    | 150 MB                               | n/a                      |
| Large-file link                     | none                 | 1 GB                 | 5 GB                 | 10 GB                                     | 10 GB                                | n/a                      |
| Messages sent per day               | 100                  | 500                  | 2,000                | 2,000                                     | custom                               | n/a                      |
| Recipients per day (all / external) | 300 / 100            | 2,000 / 1,000        | 10,000 / 3,000       | 10,000 / 3,000                            | custom, tenant cap scales with seats | n/a                      |
| Recipients per message              | 50                   | 100                  | 500                  | 1,000                                     | 1,000                                | n/a                      |
| Message rate                        | 10 a minute          | 20 a minute          | 30 a minute          | 30 a minute                               | 30 a minute                          | n/a                      |
| Aliases per user                    | 5                    | 50                   | 300                  | 300                                       | 400                                  | unlimited masked aliases |
| Domains per tenant                  | 1                    | 3                    | 10                   | 50                                        | unlimited                            | n/a                      |
| Catch-all                           | no                   | yes                  | yes                  | yes                                       | yes                                  | n/a                      |
| IMAP/POP/SMTP                       | no (web + app only)  | yes                  | yes                  | yes                                       | yes                                  | n/a                      |
| ActiveSync/EWS                      | no                   | no                   | yes                  | yes                                       | yes                                  | n/a                      |

Trial and new-tenant limits: 200 external recipients per tenant per day until the first successful payment and 7 days of clean sending. Trial and free tenants send from a separate IP pool.

Extra storage: 10 GB for 99 rupees a year including GST. AI Pro add-on: 199 rupees a month including GST (proposed).

Ex-GST equivalents called out in the brief: Starter 58.47, Business 126.27, Business Plus 295.76, Enterprise 592.37, Privacy 83.90.

v1 gates in the API: Drive upload is 250 MB on Free, 1 GB on Starter, 5 GB on Business, and 10 GB on Business Plus and Enterprise. Share links start at Starter. Docs and ActiveSync/EWS start at Business. Meet, booking, and basic AI start at Starter (one booking page on Starter). Archive, retention, eDiscovery, legal hold, journaling, SSO, and SCIM start at Business Plus. AI over the daily cap returns `API-QUOTA-006`. An owner or security admin can turn AI off.
