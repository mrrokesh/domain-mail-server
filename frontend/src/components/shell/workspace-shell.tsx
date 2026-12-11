import { PLAN_TIER_LABEL } from '@mrrokesh/shared';
import {
  BookOpen,
  Calendar,
  CalendarClock,
  CheckSquare,
  CreditCard,
  FileText,
  Globe,
  HardDrive,
  Inbox,
  LayoutGrid,
  Lock,
  Mail,
  Megaphone,
  MessageSquare,
  Search,
  Shield,
  Sparkles,
  StickyNote,
  Users,
  Video,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { PageBoundary } from './page-boundary';
import { OnboardingGate, SetupBanner } from './setup-banner';
import { setLocale } from '../../i18n';
import { useSession } from '../../lib/session';
import { Icon } from '../ui/icon';
import { Avatar, Badge, CommandPalette } from '../ui/primitives';
import { ThemeToggle } from '../ui/theme-toggle';

const RAIL = [
  { to: '/mail', labelKey: 'nav.mail', icon: Inbox },
  { to: '/calendar', labelKey: 'nav.calendar', icon: Calendar },
  { to: '/contacts', labelKey: 'nav.contacts', icon: Users },
  { to: '/drive', labelKey: 'nav.drive', icon: HardDrive },
  { to: '/tasks', labelKey: 'nav.tasks', icon: CheckSquare },
] as const;

const ADMIN_RAIL = [
  { to: '/admin/domains', labelKey: 'nav.domains', icon: Globe },
  { to: '/billing', labelKey: 'nav.billing', icon: CreditCard },
] as const;

const MORE = [
  { to: '/chat', labelKey: 'nav.chat', icon: MessageSquare },
  { to: '/documents', labelKey: 'nav.docs', icon: FileText },
  { to: '/meet', labelKey: 'nav.meet', icon: Video },
  { to: '/booking', labelKey: 'nav.booking', icon: CalendarClock },
  { to: '/notes', labelKey: 'nav.notes', icon: StickyNote },
  { to: '/ai', labelKey: 'nav.ai', icon: Sparkles },
  { to: '/privacy', labelKey: 'nav.privacy', icon: Lock },
  { to: '/campaigns', labelKey: 'nav.campaigns', icon: Megaphone },
  { to: '/admin/users', labelKey: 'nav.users', icon: Users },
  { to: '/admin/compliance', labelKey: 'nav.compliance', icon: Shield },
  { to: '/admin/partner', labelKey: 'nav.partner', icon: Globe },
  { to: '/operator', labelKey: 'nav.operator', icon: Lock },
  { to: '/docs', labelKey: 'nav.help', icon: BookOpen },
] as const;

export function WorkspaceShell() {
  const { t, i18n } = useTranslation();
  const { user, signOut } = useSession();
  const location = useLocation();
  const admin = location.pathname.startsWith('/admin') || location.pathname.startsWith('/operator');
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCmdOpen((open) => !open);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="workspace app-frame">
      <a className="skip" href="#content">
        {t('skip')}
      </a>
      <nav className="rail" aria-label="Workspace apps">
        <Link className="rail-brand" to="/mail" title={t('brand')} aria-label={t('brand')}>
          <Icon icon={Mail} size={20} />
        </Link>
        {RAIL.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            title={t(item.labelKey)}
            aria-label={t(item.labelKey)}
            className={({ isActive }) => `rail-link${isActive ? ' is-active' : ''}`}
          >
            <Icon icon={item.icon} size={20} />
          </NavLink>
        ))}
        <div className="rail-divider" aria-hidden="true" />
        {ADMIN_RAIL.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            title={t(item.labelKey)}
            aria-label={t(item.labelKey)}
            className={({ isActive }) => `rail-link${isActive ? ' is-active' : ''}`}
          >
            <Icon icon={item.icon} size={20} />
          </NavLink>
        ))}
        <details className="rail-more">
          <summary className="rail-link" aria-label={t('nav.more')} title={t('nav.more')}>
            <Icon icon={LayoutGrid} size={20} />
          </summary>
          <div className="rail-menu">
            {MORE.map((item) => (
              <NavLink key={item.to} to={item.to}>
                <Icon icon={item.icon} size={16} />
                <span>{t(item.labelKey)}</span>
              </NavLink>
            ))}
          </div>
        </details>
      </nav>
      <header className="app-top">
        <div className="app-top-left">
          <span className="strong truncate">{user?.organization ?? 'MR Rokesh'}</span>
          {user ? <Badge tone="brand">{PLAN_TIER_LABEL[user.plan]}</Badge> : null}
        </div>
        <div className="nav-tools">
          <button
            type="button"
            className="cmdk-trigger"
            onClick={() => setCmdOpen(true)}
            aria-label="Open command palette"
          >
            <span className="cluster-2">
              <Icon icon={Search} size={16} />
              <span className="cmdk-trigger-label">Jump to mail, domains, users...</span>
            </span>
            <kbd className="kbd">Ctrl K</kbd>
          </button>
          <label
            className="caption muted"
            style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
          >
            <span>{t('language')}</span>
            <select
              aria-label={t('language')}
              value={i18n.language.startsWith('hi') ? 'hi' : 'en'}
              onChange={(event) => setLocale(event.target.value === 'hi' ? 'hi' : 'en')}
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </select>
          </label>
          <ThemeToggle />
          <details className="account">
            <summary aria-label="Account menu">
              <Avatar name={user?.name ?? 'User'} size="sm" />
              <span className="caption strong truncate account-name">
                {user?.name ?? 'Account'}
              </span>
            </summary>
            <div className="account-menu">
              <div className="cluster">
                <Avatar name={user?.name ?? 'User'} />
                <div className="stack-2" style={{ minWidth: 0 }}>
                  <p className="caption strong truncate">{user?.name}</p>
                  <p className="caption muted break">{user?.email}</p>
                </div>
              </div>
              <div className="spread">
                <Badge>{user?.role ?? 'member'}</Badge>
                {user ? <Badge tone="brand">{PLAN_TIER_LABEL[user.plan]}</Badge> : null}
              </div>
              <Link className="btn btn-quiet btn-sm" to="/admin/domains">
                Domain &amp; DNS health
              </Link>
              <Link className="btn btn-quiet btn-sm" to="/docs">
                Help &amp; client setup
              </Link>
              <button type="button" className="btn btn-danger btn-sm" onClick={signOut}>
                Sign out
              </button>
            </div>
          </details>
        </div>
      </header>
      <div className="workspace-body">
        {admin ? (
          <nav className="subnav" aria-label="Admin console">
            <NavLink to="/admin/domains">Domains &amp; DNS</NavLink>
            <NavLink to="/admin/users">Users &amp; Roles</NavLink>
            <NavLink to="/admin/compliance">Compliance</NavLink>
            <NavLink to="/admin/sso">SSO &amp; SCIM</NavLink>
            <NavLink to="/admin/enterprise">Enterprise</NavLink>
            <NavLink to="/admin/brand">Brand</NavLink>
            <NavLink to="/admin/partner">Partner</NavLink>
            {user?.isOperator ? <NavLink to="/operator">Operator</NavLink> : null}
          </nav>
        ) : null}
        <main id="content" className="operate">
          <OnboardingGate>
            <SetupBanner />
            <PageBoundary />
          </OnboardingGate>
        </main>
      </div>
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}
