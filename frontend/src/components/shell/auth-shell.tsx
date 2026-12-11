import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLoginBrand } from '../../features/auth/use-brand';
import { Icon } from '../ui/icon';
import { BrandMark } from '../ui/logo';
import { ThemeToggle } from '../ui/theme-toggle';
import { PageBoundary } from './page-boundary';

const PERKS = [
  '3 free mailboxes, 5 GB each',
  'Email on your own domain, like you@yourcompany.com',
  'Guided DNS setup with SPF, DKIM and DMARC',
  'Encrypted in transit, with two-factor sign-in',
];

/** Focused sign-in frame: the form on one side, a calm value panel on the other (desktop only). */
export function AuthShell() {
  const brand = useLoginBrand();
  return (
    <div className="auth-shell">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <div className="auth-pane">
        <header className="auth-top">
          <Link className="brand" to="/">
            {brand.logoUrl ? (
              <img className="brand-logo" src={brand.logoUrl} alt="" referrerPolicy="no-referrer" />
            ) : (
              <BrandMark />
            )}
            <span>{brand.productName}</span>
          </Link>
          <ThemeToggle />
        </header>
        <main id="content" className="auth-main">
          <div className="auth-card">
            <PageBoundary reserve="21rem" />
          </div>
        </main>
        <footer className="auth-foot">
          <Link to="/security">Security</Link>
          <Link to="/docs">Help</Link>
          <Link to="/pricing">Pricing</Link>
        </footer>
      </div>
      <aside className="auth-aside" aria-label="About MR Rokesh Mail">
        <div className="auth-aside-inner">
          <p className="auth-aside-title">Business email on your own domain, set up in minutes.</p>
          <ul className="auth-perks">
            {PERKS.map((perk) => (
              <li key={perk}>
                <span className="auth-perk-icon">
                  <Icon icon={Check} size={14} />
                </span>
                {perk}
              </li>
            ))}
          </ul>
          <p className="caption muted">
            No credit card needed. Upgrade only when you outgrow Free.
          </p>
        </div>
      </aside>
    </div>
  );
}
