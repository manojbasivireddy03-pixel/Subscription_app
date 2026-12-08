import { brand } from '@fsm/brand';
import logoUrl from '@fsm/brand/logo-on-dark.png';
import { CallUs } from '@/components/ui/CallLink';

/** Top bar of the three main tabs: the logo left, "Call us" right. Dark, like the logo. */
export function AppBar() {
  return (
    <header className="sticky top-(--banner-h) z-20 border-b-2 border-brand-500 bg-chrome pt-safe group-data-[banner=true]/frame:pt-0">
      <div className="flex min-h-14 items-center justify-between gap-3 pr-3 pl-4">
        <img src={logoUrl} alt={brand.name} className="h-7 w-auto min-w-0" />
        <CallUs />
      </div>
    </header>
  );
}
