import { createApiClient } from '@fsm/contract';
import { useSession } from './session';

/**
 * The only door to the API. Paths are same-origin (`/api/v1/...`): the dev server
 * proxies them and in production the API serves this app.
 */
export const api = createApiClient({
  baseUrl: '',
  getToken: () => useSession.getState().token,
  onUnauthorized: () => {
    if (useSession.getState().token) useSession.getState().signOut();
  },
  // Opt-in contract check: parse every response with its zod schema.
  validateResponses: import.meta.env.VITE_VALIDATE_RESPONSES === 'true',
});

export const routes = api.routes;
