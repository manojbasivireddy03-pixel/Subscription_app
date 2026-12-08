import { createApiClient } from '@fsm/contract';
import { useSession } from './session';

/**
 * The one API client. Everything goes through the contract's typed `call`,
 * `completeStep`, `uploadPhoto` and `subscribe`; a 401 from any of them signs the user out.
 */
export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
  getToken: () => useSession.getState().token,
  onUnauthorized: () => useSession.getState().signOut(),
  validateResponses: import.meta.env.VITE_VALIDATE_RESPONSES === 'true',
});

export const routes = api.routes;
