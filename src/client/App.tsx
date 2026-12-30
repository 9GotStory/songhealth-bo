import type { StaffIdentity } from '@shared/schemas/staff';
import {
  Building2,
  CalendarDays,
  CircleUserRound,
  ContactRound,
  History,
  IdCard,
  Link2,
  Plus,
  Users,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useEffectEvent, useRef, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { AppShell, type MenuItem, type MenuSection } from '@/components/app-shell';
import { SYSTEM_NAME } from '@/components/brand';
import { ErrorBoundary } from '@/components/error-boundary';
import { Notice } from '@/components/notice';
import { LoadError } from '@/components/states';
import { failureAdvice } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { HistoryPage } from '@/modules/audit/history-page';
import { LineBindingCard } from '@/modules/auth/line-binding-card';
import { useSession, useSignOut } from '@/modules/auth/queries';
import { ReviewPages } from '@/modules/auth/review-pages';
import { SignInPage } from '@/modules/auth/sign-in-page';
import { CategoryPages } from '@/modules/staff/category-pages';
import { DirectoryPage } from '@/modules/staff/directory-page';
import { ProfilePage } from '@/modules/staff/profile-page';
import { StaffPages } from '@/modules/staff/staff-pages';
import { OPEN_TRIAL_PATH, OpenTrialPage } from '@/modules/open-trial/open-trial-page';
import { EditTaskPage } from '@/modules/tasks/edit-task-page';
import { useOpenedFrom } from '@/modules/tasks/schedule-address';
import { SchedulePage } from '@/modules/tasks/schedule-page';
import { TaskFormPage } from '@/modules/tasks/task-form-page';
import { TaskPage } from '@/modules/tasks/task-page';
import { RoleOnlyPage } from '@/routes/role-only-page';
import { NotFoundPage } from '@/components/not-found-page';

// The build replaces `import.meta.env.DEV` with `false`, so no deployed bundle holds the samples.
const DesignSample = import.meta.env.DEV
  ? lazy(async () => ({ default: (await import('@/routes/design/design-sample')).DesignSample }))
  : null;

export function App() {
  return (
    <Routes>
      {DesignSample && (
        <Route
          path="/design/*"
          element={
            <Suspense fallback={null}>
              <DesignSample />
            </Suspense>
          }
        />
      )}
      <Route path="*" element={<Office />} />
    </Routes>
  );
}

/**
 * Every address needs a session. Without one the sign-in page stands at the same address, so signing
 * in opens the page that was asked for.
 */
function Office() {
  const session = useSession();
  const isSignedIn = session.data === undefined ? undefined : session.data !== null;
  const shownSignedIn = useRef(isSignedIn);

  // Signing in or out replaces the whole screen without a reload, so this does what a reload would.
  useEffect(() => {
    if (shownSignedIn.current !== undefined && shownSignedIn.current !== isSignedIn) {
      document.documentElement.scrollTop = 0;
      document.querySelector('main')?.focus({ preventScroll: true });
    }
    shownSignedIn.current = isSignedIn;
  }, [isSignedIn]);

  if (session.data) {
    return <SignedInOffice key={session.data.id} staff={session.data} />;
  }
  if (session.data === null) {
    return <SignInPage />;
  }
  return (
    <main tabIndex={-1} className="mx-auto w-full max-w-3xl px-4 py-12 md:px-6">
      <h1 lang="en" className="sr-only">
        {SYSTEM_NAME}
      </h1>
      {session.isError ? (
        <LoadError
          title="เปิดระบบไม่สำเร็จ"
          retryLabel="เปิดระบบอีกครั้ง"
          onRetry={() => void session.refetch()}
        >
          {failureAdvice(session.error)}
        </LoadError>
      ) : (
        <p role="status" className="text-center text-text-secondary">
          กำลังเปิดระบบ…
        </p>
      )}
    </main>
  );
}

const EVERYONE: MenuItem[] = [
  { to: '/tasks', label: 'ตารางงาน', icon: CalendarDays, tab: 'ตารางงาน' },
  { to: '/me', label: 'ข้อมูลของฉัน', icon: CircleUserRound, tab: 'ข้อมูลของฉัน' },
  { to: '/directory', label: 'ทำเนียบบุคลากร', icon: ContactRound, tab: 'ทำเนียบ' },
];

// Hiding these is a convenience. The API is what refuses someone who is not an admin.
const ADMIN_ONLY: (MenuItem & { page: ReactNode })[] = [
  {
    to: '/staff',
    label: 'บุคลากร',
    icon: Users,
    page: <StaffPages accountCard={(staff) => <LineBindingCard staff={staff} />} />,
  },
  {
    to: '/departments',
    label: 'กลุ่มงาน',
    icon: Building2,
    page: <CategoryPages type="departments" />,
  },
  {
    to: '/employment-types',
    label: 'ประเภทบุคลากร',
    icon: IdCard,
    page: <CategoryPages type="employment-types" />,
  },
  {
    to: '/binding-requests',
    label: 'คำขอผูก LINE',
    icon: Link2,
    page: <ReviewPages />,
  },
];

/** For an admin, and for a schedule manager as far as it is about Tasks. */
const HISTORY: MenuItem = { to: '/history', label: 'ประวัติการแก้ไข', icon: History };

function SignedInOffice({ staff }: { staff: StaffIdentity }) {
  const { pathname } = useLocation();
  const signOut = useSignOut();
  const openedFrom = useOpenedFrom();
  // A failure belongs to the page it was shown on. A request still under way keeps its answer.
  const dropSignOutFailure = useEffectEvent(() => {
    if (signOut.isError) {
      signOut.reset();
    }
  });
  useEffect(() => dropSignOutFailure(), [pathname]);

  const isAdmin = staff.roles.includes('admin');
  const readsHistory = isAdmin || staff.roles.includes('schedule_manager');
  const grants = staff.roles.join();
  const shownGrants = useRef(grants);
  // A Role Grant that goes takes the open page with it, and whatever had focus there.
  useEffect(() => {
    if (shownGrants.current !== grants && document.activeElement === document.body) {
      document.querySelector('main')?.focus({ preventScroll: true });
    }
    shownGrants.current = grants;
  }, [grants]);

  const menu: MenuSection[] = [{ items: EVERYONE }];
  if (isAdmin) {
    menu.push({ label: 'สำหรับ admin', items: [...ADMIN_ONLY, HISTORY] });
  } else if (readsHistory) {
    menu.push({ label: 'สำหรับผู้ดูแลตารางงาน', items: [HISTORY] });
  }

  return (
    <AppShell
      person={{
        name: staff.name,
        // There is room for one position, so the main assigned one stands for the rest.
        position: staff.assignedPositions[0] ?? staff.position,
        department: staff.department ?? undefined,
      }}
      menu={menu}
      action={{ to: '/new-task', label: 'เพิ่มงาน', icon: Plus, state: openedFrom }}
      onSignOut={() => signOut.mutate()}
      isSigningOut={signOut.isPending}
    >
      {signOut.isError && (
        <Notice tone="error" title="ยังออกจากระบบไม่ได้" ref={focusOnMount}>
          {failureAdvice(signOut.error)}
        </Notice>
      )}
      {/* Keyed by path so navigating away from a crashed page clears the fallback. */}
      <ErrorBoundary key={pathname}>
        <Routes>
          <Route path="/" element={<FirstPage />} />
          <Route path="/tasks" element={<SchedulePage viewerId={staff.id} />} />
          <Route path="/tasks/:id" element={<TaskPage showsHistory={readsHistory} />} />
          <Route path="/tasks/:id/edit" element={<EditTaskPage />} />
          <Route path="/new-task" element={<TaskFormPage />} />
          <Route path="/me" element={<ProfilePage />} />
          <Route path="/directory" element={<DirectoryPage />} />
          {ADMIN_ONLY.map(({ to, page }) => (
            <Route
              key={to}
              path={`${to}/*`}
              element={isAdmin ? page : <RoleOnlyPage title="หน้านี้สำหรับ admin" />}
            />
          ))}
          <Route
            path={`${HISTORY.to}/*`}
            element={
              readsHistory ? (
                <HistoryPage readsEverything={isAdmin} />
              ) : (
                <RoleOnlyPage title="หน้านี้สำหรับผู้ดูแลตารางงานและ admin" />
              )
            }
          />
          <Route path={OPEN_TRIAL_PATH} element={<OpenTrialPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </ErrorBoundary>
    </AppShell>
  );
}

/**
 * LINE opens a link to a page of the system at `/`, with that page in `liff.state`. Signing in leads
 * there, but someone who is signed in already needs this. It keeps what LIFF reads after the `#`.
 */
function FirstPage() {
  const { search, hash } = useLocation();
  const isForTrial = new URLSearchParams(search).get('liff.state') === OPEN_TRIAL_PATH;
  return <Navigate to={isForTrial ? { pathname: OPEN_TRIAL_PATH, hash } : '/tasks'} replace />;
}
