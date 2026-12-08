import { Outlet } from 'react-router-dom';
import { AppBar } from './AppBar';
import { BottomNav } from './BottomNav';

/** Shell of the three main tabs: app bar on top, bottom navigation underneath. */
export function TabLayout() {
  return (
    <>
      <AppBar />
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
      <BottomNav />
    </>
  );
}
