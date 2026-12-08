import type { CurrentUser, Session } from '@fsm/contract';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * Both apps can be served from one origin (technician at `/`, console at `/console/`),
 * so the console keeps its session under its own localStorage key.
 */
export const SESSION_STORAGE_KEY = 'fsm.console.session';

interface SessionState {
  token: string | null;
  user: CurrentUser | null;
  signIn: (session: Session) => void;
  setUser: (user: CurrentUser) => void;
  signOut: () => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      signIn: (session) => set({ token: session.token, user: session.user }),
      setUser: (user) => set({ user }),
      signOut: () => set({ token: null, user: null }),
    }),
    {
      name: SESSION_STORAGE_KEY,
      version: 1,
      partialize: (state) => ({ token: state.token, user: state.user }),
    },
  ),
);

export function useCurrentUser(): CurrentUser | null {
  return useSession((state) => state.user);
}
