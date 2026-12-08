import clsx from 'clsx';
import { ChevronDown, ChevronLeft, KeyRound, Search } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChangePasswordDialog } from '@/features/auth/components/ChangePasswordDialog';
import { NotificationBell } from '@/features/notifications/components/NotificationBell';
import { ROLE_LABEL } from '@/lib/labels';
import { usePageHeadingStore } from '@/lib/pageHeading';
import { useSession } from '@/lib/session';

/** Jump to the ticket list filtered by a vehicle number, ticket ID or fleet owner. */
function QuickSearch() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const input = useRef<HTMLInputElement>(null);

  // "/" jumps to the search box from anywhere that is not already a text field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      input.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const q = value.trim();
    if (!q) return;
    void navigate({ pathname: '/tickets', search: `?${new URLSearchParams({ q }).toString()}` });
    setValue('');
  };
  return (
    <form role="search" onSubmit={submit} className="relative w-full">
      <Search
        size={16}
        strokeWidth={2}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted"
      />
      <input
        ref={input}
        type="search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-label="Search tickets by vehicle, ticket ID or fleet owner"
        placeholder="Search vehicle, ticket ID or fleet owner"
        data-testid="topbar-search"
        className="peer h-11 w-full rounded-full border border-line bg-surface pr-12 pl-11 shadow-[inset_0_1px_2px_rgb(0_0_0/0.04)] text-sm text-ink transition-colors placeholder:text-muted hover:border-ink/20 focus:border-brand-500 focus:bg-card focus:ring-4 focus:ring-brand-500/15 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3.5 flex h-6 min-w-6 -translate-y-1/2 items-center justify-center rounded-md border border-line bg-card px-1.5 text-[12px] font-semibold text-muted peer-focus:hidden"
      >
        /
      </kbd>
    </form>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')
  ).toUpperCase();
}

/** Who is signed in; change password behind it. Sign out is at the foot of the sidebar. */
function UserMenu() {
  const user = useSession((state) => state.user);
  const [open, setOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="user-menu"
        className={clsx(
          'flex h-11 items-center gap-2.5 rounded-full border border-transparent py-1 pr-3 pl-1 transition-colors hover:border-line hover:bg-surface',
          open && 'border-line bg-surface',
        )}
      >
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-[13px] font-bold text-white"
        >
          {initials(user.name)}
        </span>
        <span className="hidden min-w-0 text-left sm:block" data-testid="current-user">
          <span
            className="block max-w-40 truncate text-sm leading-tight font-semibold text-ink"
            data-testid="current-user-name"
          >
            {user.name}
          </span>
          <span
            className="block text-[12px] leading-tight text-muted"
            data-testid="current-user-role"
          >
            {ROLE_LABEL[user.role]}
          </span>
        </span>
        <ChevronDown
          size={15}
          strokeWidth={2.25}
          aria-hidden="true"
          className={clsx('text-muted transition-transform', open && 'rotate-180')}
        />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Your account"
          className="absolute top-full right-0 z-40 mt-3 w-64 animate-pop-in overflow-hidden rounded-card border border-line bg-card shadow-lg"
        >
          <div className="flex items-center gap-3 bg-surface px-4 py-3.5">
            <span
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-[13px] font-bold text-white"
            >
              {initials(user.name)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
              <p className="text-[12px] text-muted">{ROLE_LABEL[user.role]}</p>
            </div>
          </div>
          <div className="p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setChangingPassword(true);
              }}
              data-testid="change-password"
              className="flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-left text-sm font-semibold text-ink transition-colors hover:bg-surface"
            >
              <KeyRound size={16} strokeWidth={2} aria-hidden="true" className="text-ink-soft" />
              Change password
            </button>
          </div>
        </div>
      ) : null}
      {changingPassword ? (
        <ChangePasswordDialog onClose={() => setChangingPassword(false)} />
      ) : null}
    </div>
  );
}

/**
 * The current page's title, big. Its description is not shown in the bar: it is the title's
 * tooltip, and is read out to screen readers.
 */
function PageHeading() {
  const title = usePageHeadingStore((state) => state.title);
  const description = usePageHeadingStore((state) => state.description);
  const location = useLocation();
  const navigate = useNavigate();
  const fromNotification =
    typeof location.state === 'object' &&
    location.state !== null &&
    'fromNotification' in location.state &&
    location.state.fromNotification === true;
  const showBack = location.pathname.endsWith('/notifications') || fromNotification;
  if (!title && !showBack) return <span aria-hidden="true" />;
  return (
    <div className="flex min-w-0 items-center gap-3" data-testid="page-heading">
      {showBack ? (
        <button
          type="button"
          onClick={() => (location.key === 'default' ? navigate('/') : navigate(-1))}
          aria-label="Go back"
          title="Go back"
          data-testid="navbar-back"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line text-ink-soft transition-colors hover:bg-surface hover:text-ink focus-visible:outline-brand-500"
        >
          <ChevronLeft size={19} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}
      {title ? (
        <div className="min-w-0">
          <h1
            className="truncate text-[22px] leading-tight font-bold tracking-tight text-ink"
            title={typeof description === 'string' ? description : undefined}
          >
            {title}
          </h1>
          {description ? (
            <p className="sr-only" data-testid="page-description">
              {description}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The bar over every page: the page's title and description, ticket search in the middle, then
 * alerts and who is signed in. Sign out is at the foot of the sidebar.
 */
export function TopBar() {
  return (
    <header
      className="relative z-10 grid h-16 shrink-0 grid-cols-[1fr_minmax(0,26rem)_1fr] 2xl:grid-cols-[1fr_minmax(0,34rem)_1fr] items-center gap-6 border-b border-line bg-card px-8 shadow-[0_1px_3px_rgb(0_0_0/0.04)]"
      data-testid="topbar"
    >
      <PageHeading />
      <QuickSearch />
      <div className="flex items-center justify-end gap-3">
        <NotificationBell />
        <span aria-hidden="true" className="h-8 w-px bg-line" />
        <UserMenu />
      </div>
    </header>
  );
}
