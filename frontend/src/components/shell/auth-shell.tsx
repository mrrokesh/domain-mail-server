import { Link } from 'react-router-dom';
import { BrandMark } from '../ui/logo';
import { PageBoundary } from './page-boundary';
import { useLoginBrand } from '../../features/auth/use-brand';
import { ThemeToggle } from '../ui/theme-toggle';

export function AuthShell() {
  const brand = useLoginBrand();
  return (
    <div className="auth-shell">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" to="/">
            {brand.logoUrl ? (
              <img className="brand-logo" src={brand.logoUrl} alt="" referrerPolicy="no-referrer" />
            ) : (
              <BrandMark />
            )}
            <span>{brand.productName}</span>
          </Link>
          <div className="nav-tools">
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main id="content" className="auth-main">
        <div className="auth-card">
          <PageBoundary reserve="21rem" />
        </div>
      </main>
    </div>
  );
}
