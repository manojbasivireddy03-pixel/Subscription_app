import { API_URL, BASE_URL, SEEDED, STAFF, STAFF_PASSWORD } from './support/env';

interface TicketStatusBody {
  status: string;
}

async function ticketStatus(token: string, id: number): Promise<string> {
  const response = await fetch(`${API_URL}/tickets/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`GET /tickets/${id} answered ${response.status}`);
  return ((await response.json()) as TicketStatusBody).status;
}

/**
 * The specs finish seeded tickets, so they need the demo data exactly as it is seeded.
 * A server started by Playwright always is; one left running from an earlier run is not.
 * Fail here, with the fix, instead of in eight confusing places.
 */
export default async function globalSetup(): Promise<void> {
  const login = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: STAFF.admin.email, password: STAFF_PASSWORD }),
  });
  if (!login.ok) {
    throw new Error(
      `Could not sign in to the API at ${BASE_URL} (${login.status}). Is it the seeded demo server?`,
    );
  }
  const { token } = (await login.json()) as { token: string };

  const expected: Array<[number, string]> = [
    [SEEDED.fuelInstall.id, 'IN_PROGRESS'],
    [SEEDED.staleService.id, 'ASSIGNED'],
    [SEEDED.untouchedInstall.id, 'ASSIGNED'],
    [SEEDED.inReview.id, 'IN_REVIEW'],
    [SEEDED.dashcamOffer.id, 'OPEN'],
  ];
  const stale: string[] = [];
  for (const [id, status] of expected) {
    const actual = await ticketStatus(token, id);
    if (actual !== status) stale.push(`ticket ${id} is ${actual}, expected ${status}`);
  }
  if (stale.length > 0) {
    throw new Error(
      `The server at ${BASE_URL} is not freshly seeded (${stale.join('; ')}). ` +
        'Stop it and run `npm run e2e` again: Playwright starts a clean one by itself.',
    );
  }
}
