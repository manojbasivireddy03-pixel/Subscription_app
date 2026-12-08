import type { CurrentUser, Session } from '@fsm/contract';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface SessionState {
  token: string | null;
  user: CurrentUser | null;
  signIn: (session: Session) => void;
  /** Keep the stored profile in step with the API (e.g. after toggling availability). */
  setUser: (user: CurrentUser) => void;
  signOut: () => void;
}

/** Who is signed in. Persisted so the installed app opens straight to the ticket list. */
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
      name: 'fsm.technician.session',
      version: 1,
      partialize: (state) => ({ token: state.token, user: state.user }),
    },
  ),
);
