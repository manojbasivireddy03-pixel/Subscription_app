import { createHash, randomBytes } from 'node:crypto';
import { brand } from '@fsm/brand';
import {
  type ForgotPasswordResponse,
  PASSWORD_LINK_HOURS,
  type ResetPasswordBody,
} from '@fsm/contract';
import { and, eq, gt } from 'drizzle-orm';
import type { z } from 'zod';
import type { Ctx } from '../../core/context';
import { AppError } from '../../core/errors';
import { users } from '../../db/schema';
import { hashPassword } from './service';

const HOUR_MS = 60 * 60 * 1000;

/** Tokens are stored only as their hash, so a copy of the database cannot set passwords. */
const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function passwordEmail(name: string, link: string) {
  const subject = `Set your ${brand.name} password`;
  const text = [
    `Hi ${name},`,
    '',
    `Someone asked to reset the password of your ${brand.name} technician app account.`,
    '',
    `Set your password: ${link}`,
    '',
    `The link works once and expires in ${PASSWORD_LINK_HOURS} hours. Until you use it, your current password and phone sign-in keep working.`,
    '',
    'If it was not you, ignore this email: nothing changes.',
  ].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2933">
<p>Hi ${escapeHtml(name)},</p>
<p>Someone asked to reset the password of your <strong>${escapeHtml(brand.name)}</strong> technician app account.</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#c45500;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold">Set your password</a></p>
<p style="color:#52606d;font-size:13px">Or open this address: ${escapeHtml(link)}</p>
<p style="color:#52606d;font-size:13px">The link works once and expires in ${PASSWORD_LINK_HOURS} hours. Until you use it, your current password and phone sign-in keep working. If it was not you, ignore this email: nothing changes.</p>
</div>`;
  return { subject, text, html };
}

/**
 * "Forgot password" from the technician app. A technician with this email gets a one-time
 * link; anyone else gets nothing, and the answer is the same either way so the form cannot be
 * used to find out who is registered. A new link replaces any earlier one.
 */
export async function requestPasswordReset(
  ctx: Ctx,
  email: string,
): Promise<ForgotPasswordResponse> {
  if (!ctx.mailer.delivers && ctx.config.isProduction) {
    throw new AppError(
      'INTERNAL',
      'Password emails are not set up on this server yet. Ask your admin to reset your password.',
    );
  }
  const [technician] = await ctx.db
    .select()
    .from(users)
    .where(and(eq(users.email, email), eq(users.role, 'TECHNICIAN'), eq(users.active, true)))
    .limit(1);
  if (!technician?.email) return {};

  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(ctx.clock.now().getTime() + PASSWORD_LINK_HOURS * HOUR_MS);
  await ctx.db
    .update(users)
    .set({ passwordResetHash: hashToken(token), passwordResetExpiresAt: expiresAt })
    .where(eq(users.id, technician.id));

  const link = `${ctx.config.technicianAppUrl}/reset-password?token=${token}`;
  await ctx.mailer.send({ to: technician.email, ...passwordEmail(technician.name, link) });
  return !ctx.mailer.delivers && !ctx.config.isProduction ? { devLink: link } : {};
}

/** Set a new password with a link token. The token works once. */
export async function resetPassword(
  ctx: Ctx,
  body: z.output<typeof ResetPasswordBody>,
): Promise<{ ok: true }> {
  const passwordHash = await hashPassword(body.password);
  const [updated] = await ctx.db
    .update(users)
    .set({ passwordHash, passwordResetHash: null, passwordResetExpiresAt: null })
    .where(
      and(
        eq(users.passwordResetHash, hashToken(body.token)),
        gt(users.passwordResetExpiresAt, ctx.clock.now()),
        eq(users.active, true),
      ),
    )
    .returning({ id: users.id });
  if (!updated) {
    throw new AppError(
      'INVALID_STATE',
      'This link has expired or has already been used. Ask for a new one from the sign-in screen.',
    );
  }
  return { ok: true };
}
