import { Link } from 'react-router-dom';
import { useSession } from '../../lib/session';
import { BrandMark } from '../ui/logo';
import { ThemeToggle } from '../ui/theme-toggle';
import { PageBoundary } from './page-boundary';

/** A focused frame for first-run setup: no workspace sidebar to distract from the next step. */
export function OnboardingShell() {
  const { user, signOut } = useSession();
  return (
    <div className="marketing">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" to="/">
            <BrandMark />
            <span>MR Rokesh</span>
          </Link>
          <div className="nav-tools">
            <span className="caption muted desktop-only">{user?.email}</span>
            <ThemeToggle />
            <button className="btn btn-text" type="button" onClick={signOut}>
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main id="content" className="onboard-main">
        <PageBoundary />
      </main>
    </div>
  );
}
