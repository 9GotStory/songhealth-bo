import { LogOut, Menu, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import { BrandMark, BrandName } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface MenuItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** A short name, which also gives the page a place in the bottom bar. Three pages at most. */
  tab?: string;
}

export interface MenuSection {
  /** Heads the group. The first group, which everyone has, needs none. */
  label?: string;
  items: MenuItem[];
}

interface AppShellProps {
  person: { name: string; position: string; department?: string };
  menu: MenuSection[];
  /** What people come to do most. It follows the second tab, so three tabs put it in the middle. */
  action?: Omit<MenuItem, 'tab'> & {
    /** What its page is told about where it was opened from. */
    state?: object;
  };
  onSignOut: () => void;
  isSigningOut?: boolean;
  children: ReactNode;
}

/**
 * The frame of every page behind sign-in. Below `lg` a bar at the bottom of the screen, in reach of
 * the thumb, holds the pages used most and the button that opens the rest of the menu above it. From `lg`
 * the menu stands at the left and there is no bar.
 */
export function AppShell({
  person,
  menu,
  action,
  onSignOut,
  isSigningOut,
  children,
}: AppShellProps) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const headerRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const shownPath = useRef(pathname);

  const tabs = menu.flatMap((section) => section.items).filter((item) => item.tab);
  const beforeAction = tabs.slice(0, 2);
  const afterAction = tabs.slice(2);

  // Choosing the current page's own link changes no path, and closing the menu hides that link.
  const showPage = () => {
    setOpen(false);
    mainRef.current?.focus({ preventScroll: true });
  };

  // A followed link changes the page without a reload, so the shell does what a reload would: it
  // starts at the top and moves a keyboard or screen reader user to the new content. A page that has
  // already put focus on something of its own, such as what was just saved, keeps it there.
  useEffect(() => {
    if (shownPath.current === pathname) {
      return;
    }
    shownPath.current = pathname;
    document.documentElement.scrollTop = 0;
    if (!mainRef.current?.contains(document.activeElement)) {
      mainRef.current?.focus({ preventScroll: true });
    }
  }, [pathname]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // The menu lies over the page, so it closes first and what is open on the page stays.
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', closeOnEscape, { capture: true });
    return () => document.removeEventListener('keydown', closeOnEscape, { capture: true });
  }, [open]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[18rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="pointer-events-none fixed top-3 left-4 z-30 flex min-h-11 items-center rounded-pill bg-accent-warm px-4 py-2 text-14 font-medium text-text-primary opacity-0 focus:pointer-events-auto focus:opacity-100"
      >
        ข้ามไปยังเนื้อหาหลัก
      </a>
      {open && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-10 bg-brand-dark/25 lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}
      <header
        ref={headerRef}
        className="relative z-20 bg-surface-base shadow-header lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:border-r lg:shadow-none"
        onBlur={(event) => {
          // The open menu must not cover what has focus behind it (WCAG 2.2 SC 2.4.11).
          if (event.relatedTarget && !headerRef.current?.contains(event.relatedTarget)) {
            setOpen(false);
          }
        }}
      >
        <div className="flex min-h-[60px] items-center gap-3 px-4 py-2 md:px-6 lg:px-5 lg:pt-6 lg:pb-4">
          <BrandMark />
          <BrandName />
        </div>
        <div className="fixed inset-x-0 bottom-0 lg:static">
          <nav
            aria-label="เมนูลัด"
            className="border-t bg-surface-base pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] lg:hidden"
          >
            <ul className="mx-auto grid max-w-xl auto-cols-fr grid-flow-col">
              {beforeAction.map((item) => (
                <Tab key={item.to} item={item} onFollow={showPage} />
              ))}
              {action && (
                <li>
                  <NavLink
                    to={action.to}
                    state={action.state}
                    onClick={showPage}
                    className={cn(tabClass, 'font-semibold')}
                  >
                    <span className="-mt-6 flex size-[52px] items-center justify-center rounded-pill border-2 border-surface-base bg-brand-dark text-surface-base shadow-lift group-hover:bg-brand-primary motion-safe:transition-colors">
                      <action.icon aria-hidden="true" className="size-[24px]" />
                    </span>
                    {action.label}
                  </NavLink>
                </li>
              )}
              {afterAction.map((item) => (
                <Tab key={item.to} item={item} onFollow={showPage} />
              ))}
              <li>
                <button
                  ref={buttonRef}
                  type="button"
                  aria-expanded={open}
                  aria-controls="main-menu"
                  className={cn(tabClass, 'w-full cursor-pointer', open && 'font-semibold')}
                  onClick={() => setOpen((current) => !current)}
                >
                  <TabIcon icon={open ? X : Menu} marked={open} />
                  เมนู
                </button>
              </li>
            </ul>
          </nav>
          <div
            id="main-menu"
            className={cn(
              'max-lg:absolute max-lg:inset-x-2 max-lg:bottom-full max-lg:mb-6 max-lg:max-h-[calc(100dvh-8rem)] max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:rounded-28 max-lg:border max-lg:border-transparent max-lg:bg-surface-base max-lg:p-4 max-lg:shadow-lift md:max-lg:left-auto md:max-lg:w-96 lg:px-3 lg:pb-6',
              !open && 'max-lg:hidden',
            )}
          >
            <div className="border-b px-3 pt-1 pb-4 wrap-anywhere">
              <p className="font-heading text-row-title text-brand-dark">{person.name}</p>
              <p className="text-14 text-text-secondary">{person.position}</p>
              {person.department && (
                <p className="text-14 text-text-secondary">{person.department}</p>
              )}
            </div>
            <nav
              aria-label="เมนูหลัก"
              className={cn('mt-3', menu.every(isAllTabs) && 'max-lg:hidden')}
            >
              {menu.map((section) => (
                <div
                  key={section.label ?? 'everyone'}
                  className={cn('not-first:mt-4', isAllTabs(section) && 'max-lg:hidden')}
                >
                  {section.label && (
                    <h2 className="px-3 pb-1 font-sans text-14 font-medium text-text-secondary">
                      {section.label}
                    </h2>
                  )}
                  <ul className="space-y-1">
                    {section.items.map(({ to, label, icon: Icon, tab }) => (
                      // What the bottom bar shows is not repeated right above it.
                      <li key={to} className={cn(tab && 'max-lg:hidden')}>
                        <NavLink
                          to={to}
                          onClick={showPage}
                          className={({ isActive }) =>
                            cn(
                              'flex min-h-12 items-center gap-3 rounded-14 px-3 py-2 text-brand-dark hover:bg-surface-soft motion-safe:transition-colors',
                              isActive ? 'bg-surface-soft font-semibold' : 'font-medium',
                            )
                          }
                        >
                          <Icon aria-hidden="true" className="size-5 shrink-0 text-brand-primary" />
                          {label}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
            <div
              className={cn(
                'mt-4 border-t pt-3',
                menu.every(isAllTabs) && 'max-lg:mt-0 max-lg:border-t-0',
              )}
            >
              <Button
                variant="ghost"
                className="w-full justify-start px-2.5"
                disabled={isSigningOut}
                onClick={() => {
                  // Nothing may cover what the page says next, and a disabled button loses focus.
                  showPage();
                  onSignOut();
                }}
              >
                <LogOut aria-hidden="true" />
                {isSigningOut ? 'กำลังออกจากระบบ…' : 'ออกจากระบบ'}
              </Button>
            </div>
          </div>
        </div>
      </header>
      <main id="main" ref={mainRef} tabIndex={-1} className="min-w-0">
        <div className="mx-auto w-full max-w-5xl px-4 pt-6 pb-[calc(7rem+env(safe-area-inset-bottom))] md:px-6 lg:px-10 lg:py-10">
          {children}
        </div>
      </main>
    </div>
  );
}

/** Such a group stands in the bottom bar whole, so the phone's menu leaves it out, heading and all. */
const isAllTabs = (section: MenuSection) => section.items.every((item) => item.tab);

const tabClass =
  'group flex min-h-16 flex-col items-center rounded-14 -outline-offset-3 justify-end gap-1 px-0.5 pt-2 pb-1.5 text-center text-tab text-brand-dark';

function Tab({ item, onFollow }: { item: MenuItem; onFollow: () => void }) {
  return (
    <li>
      <NavLink
        to={item.to}
        onClick={onFollow}
        className={({ isActive }) => cn(tabClass, isActive && 'font-semibold')}
      >
        {({ isActive }) => (
          <>
            <TabIcon icon={item.icon} marked={isActive} />
            {item.tab}
          </>
        )}
      </NavLink>
    </li>
  );
}

function TabIcon({ icon: Icon, marked }: { icon: LucideIcon; marked: boolean }) {
  return (
    <span
      className={cn(
        'flex h-[30px] w-[52px] items-center justify-center rounded-pill group-hover:bg-surface-soft motion-safe:transition-colors',
        marked && 'bg-brand-dark text-surface-base group-hover:bg-brand-dark',
      )}
    >
      <Icon aria-hidden="true" className="size-[20px]" />
    </span>
  );
}
