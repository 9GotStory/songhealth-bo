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
}

export interface MenuSection {
  /** Heads the group. The first group, which everyone has, needs none. */
  label?: string;
  items: MenuItem[];
}

interface AppShellProps {
  person: { name: string; position: string; department?: string };
  menu: MenuSection[];
  onSignOut: () => void;
  children: ReactNode;
}

/**
 * The frame of every page behind sign-in. Below `lg` it is a white bar whose button opens the menu
 * over the page; from `lg` the same menu stands at the left.
 */
export function AppShell({ person, menu, onSignOut, children }: AppShellProps) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const headerRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const shownPath = useRef(pathname);

  // A followed link changes the page without a reload, so the shell does what a reload would: it
  // starts at the top and moves a keyboard or screen reader user to the new content.
  useEffect(() => {
    if (shownPath.current === pathname) {
      return;
    }
    shownPath.current = pathname;
    document.documentElement.scrollTop = 0;
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[18rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="pointer-events-none fixed top-20 left-4 z-30 flex min-h-11 items-center rounded-pill bg-accent-warm px-4 py-2 text-14 font-medium text-text-primary opacity-0 focus:pointer-events-auto focus:opacity-100"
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
        className="relative top-0 z-20 bg-surface-base shadow-header lg:sticky lg:h-dvh lg:overflow-y-auto lg:border-r lg:shadow-none [@media(height>=30rem)]:sticky"
        onBlur={(event) => {
          // The open menu must not cover what has focus behind it (WCAG 2.2 SC 2.4.11).
          if (event.relatedTarget && !headerRef.current?.contains(event.relatedTarget)) {
            setOpen(false);
          }
        }}
      >
        {/* Gaps and the mark are in px, and the button drops under the name when a larger text size
            leaves both no room on one line. */}
        <div className="flex min-h-[68px] flex-wrap items-center gap-[12px] px-[16px] py-[6px] md:px-[24px] lg:px-5 lg:pt-6 lg:pb-4">
          <div className="flex min-w-0 flex-[1_1_10.5rem] items-center gap-[12px]">
            <BrandMark />
            <BrandName />
          </div>
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={open}
            aria-controls="main-menu"
            className="ml-auto flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-pill border border-transparent bg-brand-dark pr-4 pl-3 font-semibold text-surface-base hover:bg-brand-primary motion-safe:transition-colors lg:hidden"
            onClick={() => setOpen((current) => !current)}
          >
            {open ? (
              <X aria-hidden="true" className="size-5 shrink-0" />
            ) : (
              <Menu aria-hidden="true" className="size-5 shrink-0" />
            )}
            เมนู
          </button>
        </div>
        <div
          id="main-menu"
          className={cn(
            'max-lg:absolute max-lg:inset-x-2 max-lg:top-full max-lg:mt-2 max-lg:max-h-[calc(100dvh-5.75rem)] max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:rounded-28 max-lg:border max-lg:border-transparent max-lg:bg-surface-base max-lg:p-4 max-lg:shadow-lift md:max-lg:left-auto md:max-lg:w-96 lg:px-3 lg:pb-6',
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
          <nav aria-label="เมนูหลัก" className="mt-3">
            {menu.map((section) => (
              <div key={section.label ?? 'everyone'} className="not-first:mt-4">
                {section.label && (
                  <h2 className="px-3 pb-1 font-sans text-14 font-medium text-text-secondary">
                    {section.label}
                  </h2>
                )}
                <ul className="space-y-1">
                  {section.items.map(({ to, label, icon: Icon }) => (
                    <li key={to}>
                      <NavLink
                        to={to}
                        onClick={() => {
                          setOpen(false);
                          // The current page's own link changes no path, and closing the menu hides it.
                          mainRef.current?.focus({ preventScroll: true });
                        }}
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
          <div className="mt-4 border-t pt-3">
            <Button variant="ghost" className="w-full justify-start px-2.5" onClick={onSignOut}>
              <LogOut aria-hidden="true" />
              ออกจากระบบ
            </Button>
          </div>
        </div>
      </header>
      <main id="main" ref={mainRef} tabIndex={-1} className="min-w-0">
        <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-6 lg:px-10 lg:py-10">
          {children}
        </div>
      </main>
    </div>
  );
}
