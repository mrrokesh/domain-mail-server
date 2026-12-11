import crypto from 'node:crypto';
import type { AppDeps } from '../app-deps';
import { ApiError } from '../errors';
import type { UserRecord } from '../store/types';
import { writeAudit } from './access';

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;

interface VerifyClaims {
  /** user id */
  u: string;
  /** organization id */
  o: string;
  /** email the link was issued for, so a changed address invalidates old links */
  e: string;
  /** expiry, ms since epoch */
  x: number;
}

function signingKey(deps: AppDeps): string {
  return `${deps.config.jwtSecret}:email-verify:v1`;
}

function sign(deps: AppDeps, body: string): string {
  return crypto.createHmac('sha256', signingKey(deps)).update(body).digest('base64url');
}

export function issueVerificationToken(deps: AppDeps, user: UserRecord): string {
  const claims: VerifyClaims = {
    u: user.id,
    o: user.organizationId,
    e: user.email.toLowerCase(),
    x: deps.now().getTime() + VERIFY_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${body}.${sign(deps, body)}`;
}

function readToken(deps: AppDeps, token: string): VerifyClaims {
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) throw new ApiError('API-AUTH-005');
  const expected = Buffer.from(sign(deps, body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
    throw new ApiError('API-AUTH-005');
  }
  let claims: VerifyClaims;
  try {
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as VerifyClaims;
  } catch {
    throw new ApiError('API-AUTH-005');
  }
  if (
    typeof claims.u !== 'string' ||
    typeof claims.o !== 'string' ||
    typeof claims.e !== 'string' ||
    typeof claims.x !== 'number' ||
    claims.x <= deps.now().getTime()
  ) {
    throw new ApiError('API-AUTH-005');
  }
  return claims;
}

export function verificationLink(deps: AppDeps, token: string): string {
  return `${deps.config.webOrigin.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(token)}`;
}

/** Emails the verification link. Never throws: a mail outage must not block sign-up. */
export async function sendVerificationEmail(
  deps: AppDeps,
  user: UserRecord,
): Promise<{ sent: boolean }> {
  const link = verificationLink(deps, issueVerificationToken(deps, user));
  const firstName = user.fullName.split(' ')[0] || 'there';
  try {
    await deps.mailer.send({
      to: user.email,
      subject: 'Verify your email for MR Rokesh Mail',
      text: [
        `Hi ${firstName},`,
        '',
        'Confirm your email address to finish setting up your MR Rokesh Mail workspace:',
        link,
        '',
        'This link works for 24 hours. If you did not create this account, ignore this email.',
      ].join('\n'),
      html: `<p>Hi ${escapeHtml(firstName)},</p><p>Confirm your email address to finish setting up your MR Rokesh Mail workspace.</p><p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#5b5bf7;color:#fff;border-radius:999px;text-decoration:none;font-weight:600">Verify email</a></p><p style="color:#6e6e73;font-size:13px">This link works for 24 hours. If you did not create this account, ignore this email.</p>`,
    });
    return { sent: true };
  } catch (error) {
    console.error('verification email failed', error instanceof Error ? error.message : error);
    return { sent: false };
  }
}

export async function sendPasswordResetEmail(
  deps: AppDeps,
  user: UserRecord,
  resetToken: string,
): Promise<void> {
  const link = `${deps.config.webOrigin.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(resetToken)}`;
  try {
    await deps.mailer.send({
      to: user.email,
      subject: 'Reset your MR Rokesh Mail password',
      text: `Use this link to choose a new password. It works for 30 minutes.\n\n${link}\n\nIf you did not ask for this, ignore this email.`,
    });
  } catch (error) {
    console.error('password reset email failed', error instanceof Error ? error.message : error);
  }
}

export async function verifyEmail(
  deps: AppDeps,
  token: string,
  meta: { requestId: string; ip: string | null },
): Promise<{ verified: true; alreadyVerified: boolean }> {
  const claims = readToken(deps, token);
  const user = await deps.store.findUser(claims.o, claims.u);
  if (!user || user.deletedAt || user.email.toLowerCase() !== claims.e) {
    throw new ApiError('API-AUTH-005');
  }
  if (user.emailVerifiedAt) return { verified: true, alreadyVerified: true };
  const now = deps.now();
  await deps.store.updateUser(user.organizationId, user.id, { emailVerifiedAt: now });
  await writeAudit(deps.store, {
    at: now,
    organizationId: user.organizationId,
    actorUserId: user.id,
    requestId: meta.requestId,
    action: 'auth.email_verified',
    targetType: 'user',
    targetId: user.id,
    ipAddress: meta.ip,
    metadata: {},
  });
  return { verified: true, alreadyVerified: false };
}

/** Blocks actions that need a proven email address (adding a domain, creating mailboxes). */
export function assertEmailVerified(user: UserRecord): void {
  if (!user.emailVerifiedAt) throw new ApiError('API-AUTH-004');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
