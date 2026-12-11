import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { z } from 'zod';
import { readLive } from '../../lib/api';
import { useSession } from '../../lib/session';

const schema = z.object({
  complete: z.boolean(),
  nextStep: z.string().nullable(),
  domains: z.array(z.object({ ready: z.boolean() })),
});

const COPY: Record<string, string> = {
  add_domain: 'Add your domain to start using your own email address.',
  dns: 'Finish your DNS records so mail can be sent and received.',
  mailbox: 'Create your first mailbox.',
};

/** Nudges owners and admins back into setup until a domain is live and a mailbox exists. */
export function SetupBanner() {
  const { user } = useSession();
  const location = useLocation();
  const allowed = user?.role === 'owner' || user?.role === 'user_admin';
  const status = useQuery({
    queryKey: ['onboarding'],
    queryFn: () =>
      readLive('/onboarding', (input) => {
        const parsed = schema.safeParse(input);
        return parsed.success ? parsed.data : null;
      }),
    enabled: allowed,
    staleTime: 60_000,
    retry: false,
  });
  if (!allowed || !status.data || status.data.complete || !status.data.nextStep) return null;
  const message = COPY[status.data.nextStep];
  if (!message || location.pathname.startsWith('/admin/domains')) return null;
  return (
    <div className="setup-banner" role="status">
      <span>
        <strong>Finish setting up.</strong> {message}
      </span>
      <Link className="btn btn-primary btn-pill btn-sm" to="/onboarding">
        Continue setup
      </Link>
    </div>
  );
}
