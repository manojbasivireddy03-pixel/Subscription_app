import { createHmac, timingSafeEqual } from 'node:crypto';
import { API_PREFIX } from '@fsm/contract';
import type { Clock } from '../core/clock';

/**
 * Links stay valid for 30 to 60 minutes. Expiry is rounded to a 30-minute boundary so the
 * same photo keeps the same URL across refetches and the browser can reuse its cached copy.
 */
const EXPIRY_BUCKET_SECONDS = 30 * 60;

/** HMAC-signed, expiring photo URLs, so `<img>` tags work without an Authorization header. */
export class UrlSigner {
  constructor(
    private readonly secret: string,
    private readonly clock: Clock,
  ) {}

  signedPath(photoId: string): string {
    const exp = this.nextExpiry();
    const query = new URLSearchParams({ exp: String(exp), sig: this.signature(photoId, exp) });
    return `${API_PREFIX}/files/${encodeURIComponent(photoId)}?${query.toString()}`;
  }

  /** True only for an untampered signature that has not expired. */
  verify(photoId: string, exp: number, sig: string): boolean {
    if (!Number.isSafeInteger(exp) || exp * 1000 <= this.clock.now().getTime()) return false;
    const expected = Buffer.from(this.signature(photoId, exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  private nextExpiry(): number {
    const nowSeconds = Math.floor(this.clock.now().getTime() / 1000);
    return (Math.floor(nowSeconds / EXPIRY_BUCKET_SECONDS) + 2) * EXPIRY_BUCKET_SECONDS;
  }

  private signature(photoId: string, exp: number): string {
    return createHmac('sha256', this.secret).update(`${photoId}.${exp}`).digest('base64url');
  }
}
