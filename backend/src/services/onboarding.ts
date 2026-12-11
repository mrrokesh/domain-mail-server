import type { AppDeps } from '../app-deps';
import type { TenantContext } from './access';

export type OnboardingStepId = 'verify_email' | 'add_domain' | 'dns' | 'mailbox';

export interface OnboardingStep {
  id: OnboardingStepId;
  done: boolean;
}

/**
 * Where a new workspace is in setup. Derived from real data, so it can never drift from what
 * the account actually has: the wizard is just a view over this.
 */
export async function onboardingStatus(deps: AppDeps, tenant: TenantContext) {
  const [domains, mailboxes] = await Promise.all([
    deps.store.listDomains(tenant.org.id),
    deps.store.listMailboxes(tenant.org.id),
  ]);
  const ready = (d: (typeof domains)[number]) =>
    d.isVerified && d.mxVerified && d.spfVerified && d.dkimVerified;
  const userMailboxes = mailboxes.filter((row) => row.kind === 'user');
  const steps: OnboardingStep[] = [
    { id: 'verify_email', done: tenant.user.emailVerifiedAt !== null },
    { id: 'add_domain', done: domains.length > 0 },
    { id: 'dns', done: domains.some(ready) },
    { id: 'mailbox', done: userMailboxes.length > 0 },
  ];
  const next = steps.find((step) => !step.done);
  return {
    complete: next === undefined,
    nextStep: next?.id ?? null,
    steps,
    domains: domains.map((d) => ({
      id: d.id,
      domainName: d.domainName,
      ownershipVerified: d.isVerified,
      mxVerified: d.mxVerified,
      spfVerified: d.spfVerified,
      dkimVerified: d.dkimVerified,
      dmarcVerified: d.dmarcVerified,
      ready: ready(d),
    })),
    mailboxes: {
      count: userMailboxes.length,
      limit: tenant.limits.maxUsers,
      quotaGb: tenant.limits.storageGbPerSeat,
    },
  };
}
