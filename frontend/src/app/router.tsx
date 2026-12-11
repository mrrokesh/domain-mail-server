import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthShell } from '../components/shell/auth-shell';
import { MarketingShell } from '../components/shell/marketing-shell';
import { RequireSession } from '../components/shell/require-session';
import { WorkspaceShell } from '../components/shell/workspace-shell';
import { OnboardingShell } from '../components/shell/onboarding-shell';
import { NotFoundPage } from './not-found-page';

const VerifyEmailPage = lazy(() =>
  import('../features/auth/verify-email-page').then((m) => ({ default: m.VerifyEmailPage })),
);
const ResetPasswordPage = lazy(() =>
  import('../features/auth/reset-password-page').then((m) => ({ default: m.ResetPasswordPage })),
);
const OnboardingPage = lazy(() =>
  import('../features/onboarding/onboarding-page').then((m) => ({ default: m.OnboardingPage })),
);
const BrandPage = lazy(() =>
  import('../features/admin/brand-page').then((m) => ({ default: m.BrandPage })),
);
const BookingJoinPage = lazy(() =>
  import('../features/booking/booking-join-page').then((m) => ({ default: m.BookingJoinPage })),
);
const CompliancePage = lazy(() =>
  import('../features/admin/compliance-page').then((m) => ({ default: m.CompliancePage })),
);
const EnterprisePage = lazy(() =>
  import('../features/admin/enterprise-page').then((m) => ({ default: m.EnterprisePage })),
);
const OperatorPage = lazy(() =>
  import('../features/admin/operator-page').then((m) => ({ default: m.OperatorPage })),
);
const PartnerPage = lazy(() =>
  import('../features/admin/partner-page').then((m) => ({ default: m.PartnerPage })),
);
const DnsWizardPage = lazy(() =>
  import('../features/admin/dns-wizard-page').then((m) => ({ default: m.DnsWizardPage })),
);
const DomainsPage = lazy(() =>
  import('../features/admin/domains-page').then((m) => ({ default: m.DomainsPage })),
);
const SsoPage = lazy(() =>
  import('../features/admin/sso-page').then((m) => ({ default: m.SsoPage })),
);
const UsersPage = lazy(() =>
  import('../features/admin/users-page').then((m) => ({ default: m.UsersPage })),
);
const AiPage = lazy(() => import('../features/ai/ai-page').then((m) => ({ default: m.AiPage })));
const CampaignsPage = lazy(() =>
  import('../features/campaigns/campaigns-page').then((m) => ({ default: m.CampaignsPage })),
);
const ChatPage = lazy(() =>
  import('../features/chat/chat-page').then((m) => ({ default: m.ChatPage })),
);
const BookingPage = lazy(() =>
  import('../features/booking/booking-page').then((m) => ({ default: m.BookingPage })),
);
const PublicBookingPage = lazy(() =>
  import('../features/booking/public-booking-page').then((m) => ({ default: m.PublicBookingPage })),
);
const BillingPage = lazy(() =>
  import('../features/billing/billing-page').then((m) => ({ default: m.BillingPage })),
);
const DocumentsPage = lazy(() =>
  import('../features/docs/documents-page').then((m) => ({ default: m.DocumentsPage })),
);
const EditorPage = lazy(() =>
  import('../features/docs/editor-page').then((m) => ({ default: m.EditorPage })),
);
const DrivePage = lazy(() =>
  import('../features/drive/drive-page').then((m) => ({ default: m.DrivePage })),
);
const MeetPage = lazy(() =>
  import('../features/meet/meet-page').then((m) => ({ default: m.MeetPage })),
);
const PrivacyPage = lazy(() =>
  import('../features/privacy/privacy-page').then((m) => ({ default: m.PrivacyPage })),
);
const NotesPage = lazy(() =>
  import('../features/tasks/tasks-page').then((m) => ({ default: m.NotesPage })),
);
const TasksPage = lazy(() =>
  import('../features/tasks/tasks-page').then((m) => ({ default: m.TasksPage })),
);
const ForgotPage = lazy(() =>
  import('../features/auth/forgot-page').then((m) => ({ default: m.ForgotPage })),
);
const LoginPage = lazy(() =>
  import('../features/auth/login-page').then((m) => ({ default: m.LoginPage })),
);
const SignupPage = lazy(() =>
  import('../features/auth/signup-page').then((m) => ({ default: m.SignupPage })),
);
const CalendarPage = lazy(() =>
  import('../features/calendar/calendar-page').then((m) => ({ default: m.CalendarPage })),
);
const ContactsPage = lazy(() =>
  import('../features/contacts/contacts-page').then((m) => ({ default: m.ContactsPage })),
);
const MailPage = lazy(() =>
  import('../features/mail/mail-page').then((m) => ({ default: m.MailPage })),
);
const HomePage = lazy(() =>
  import('../features/marketing/home-page').then((m) => ({ default: m.HomePage })),
);
const PricingPage = lazy(() =>
  import('../features/marketing/pricing-page').then((m) => ({ default: m.PricingPage })),
);
const SecurityPage = lazy(() =>
  import('../features/marketing/security-page').then((m) => ({ default: m.SecurityPage })),
);
const DocsPage = lazy(() =>
  import('../pages/docs/docs-page').then((m) => ({ default: m.DocsPage })),
);

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<MarketingShell />}>
        <Route index element={<HomePage />} />
        <Route path="pricing" element={<PricingPage />} />
        <Route path="security" element={<SecurityPage />} />
        <Route path="docs" element={<DocsPage />} />
        <Route path="docs/*" element={<DocsPage />} />
        <Route path="book/:slug" element={<PublicBookingPage />} />
        <Route path="book/:slug/join/:bookingId" element={<BookingJoinPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route element={<AuthShell />}>
        <Route path="login" element={<LoginPage />} />
        <Route path="signup" element={<SignupPage />} />
        <Route path="forgot-password" element={<ForgotPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route path="verify-email" element={<VerifyEmailPage />} />
      </Route>
      <Route element={<RequireSession />}>
        <Route element={<OnboardingShell />}>
          <Route path="onboarding" element={<OnboardingPage />} />
        </Route>
        <Route element={<WorkspaceShell />}>
          <Route path="mail" element={<MailPage />} />
          <Route path="chat" element={<ChatPage />} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="contacts" element={<ContactsPage />} />
          <Route path="drive" element={<DrivePage />} />
          <Route path="documents" element={<DocumentsPage />} />
          <Route path="documents/:documentId" element={<EditorPage />} />
          <Route path="meet" element={<MeetPage />} />
          <Route path="billing" element={<BillingPage />} />
          <Route path="booking" element={<BookingPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="notes" element={<NotesPage />} />
          <Route path="ai" element={<AiPage />} />
          <Route path="privacy" element={<PrivacyPage />} />
          <Route path="campaigns" element={<CampaignsPage />} />
          <Route path="admin" element={<Navigate to="/admin/domains" replace />} />
          <Route path="admin/domains" element={<DomainsPage />} />
          <Route path="admin/domains/:domainId" element={<DnsWizardPage />} />
          <Route path="admin/users" element={<UsersPage />} />
          <Route path="admin/compliance" element={<CompliancePage />} />
          <Route path="admin/sso" element={<SsoPage />} />
          <Route path="admin/enterprise" element={<EnterprisePage />} />
          <Route path="admin/brand" element={<BrandPage />} />
          <Route path="admin/partner" element={<PartnerPage />} />
          <Route path="partner" element={<Navigate to="/admin/partner" replace />} />
          <Route path="operator" element={<OperatorPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
