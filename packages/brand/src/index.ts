/**
 * Rebrand here. Everything customer-facing reads from this object and from
 * theme.css next to it; nothing else in the repo hard-codes the product name.
 *
 * To rebrand:
 *   1. change the strings below
 *   2. change the colour scale and font in theme.css
 *   3. replace icon.svg and the two logo PNGs, then run `npm run icons -w @fsm/technician`
 */
export const brand = {
  /** Company / product name shown in headers and on the login screen. */
  name: 'Hexigo',
  /** Installed-app name of the technician PWA. */
  technicianAppName: 'Hexigo Technician',
  /** Home-screen label (keep under 12 characters). */
  technicianAppShortName: 'Technician',
  consoleName: 'Hexigo Console',
  tagline: 'Field service for connected fleets',
  /** "Call us" button target. E.164 format. */
  supportPhone: '+918000000000',
  supportEmail: 'support@example.com',
  /** Browser/OS chrome colour; keep in sync with --color-chrome in theme.css. */
  themeColor: '#111214',
  backgroundColor: '#F6F6F7',
  /** Country calling code prefixed to 10-digit numbers for tel: links. */
  dialPrefix: '+91',
} as const;

export type Brand = typeof brand;

/** tel: link for a stored 10-digit number or an E.164 number. */
export function telHref(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  return `tel:${digits.startsWith('+') ? digits : `${brand.dialPrefix}${digits}`}`;
}
