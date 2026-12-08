import { test as base, type BrowserContext } from '@playwright/test';
import { ConsoleApp } from './console';
import { CITY_CENTRE, type StaffKey, TECHNICIANS, type TechnicianKey } from './env';
import { TechnicianApp } from './technician';

export interface PhoneOptions {
  /** City the phone reports as its position. `null` leaves location permission off. */
  location?: keyof typeof CITY_CENTRE | null;
  /** Skip the sign-in, e.g. to test a signed-out deep link. */
  signedOut?: boolean;
}

interface Fixtures {
  /** A phone-sized browser, signed in to the technician app as a seeded technician. */
  openPhone: (who: TechnicianKey, options?: PhoneOptions) => Promise<TechnicianApp>;
  /** A desktop browser, signed in to the console as a seeded member of staff. */
  openConsole: (who: StaffKey, options?: { signedOut?: boolean }) => Promise<ConsoleApp>;
}

/**
 * Every actor gets a browser context of their own (separate storage, separate realtime
 * stream), which is what makes "two technicians and a reviewer at once" possible in one test.
 */
export const test = base.extend<Fixtures>({
  openPhone: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (who, options = {}) => {
      const city = options.location === undefined ? TECHNICIANS[who].city : options.location;
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        ...(city ? { geolocation: CITY_CENTRE[city], permissions: ['geolocation'] } : {}),
      });
      contexts.push(context);
      const app = new TechnicianApp(await context.newPage());
      if (!options.signedOut) {
        await app.page.goto('/');
        await app.signIn(TECHNICIANS[who].phone);
      }
      return app;
    });
    for (const context of contexts) await context.close();
  },

  openConsole: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (who, options = {}) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      contexts.push(context);
      const app = new ConsoleApp(await context.newPage());
      if (!options.signedOut) {
        await app.goto('/');
        await app.signIn(who);
      }
      return app;
    });
    for (const context of contexts) await context.close();
  },
});

export { expect } from '@playwright/test';
