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
import { Link, Outlet, Route, Routes, useNavigate } from 'react-router';
import { AppShell, type MenuSection } from '@/components/app-shell';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { OverviewPage } from './overview-page';
import { ProfilePage } from './profile-page';
import { SignInPage } from './sign-in-page';
import { StaffFormPage } from './staff-form-page';
import { StaffListPage } from './staff-list-page';
import { TaskFormPage } from './task-form-page';
import { TaskPage } from './task-page';
import { TasksPage } from './tasks-page';

const MENU: MenuSection[] = [
  {
    items: [
      { to: '/design/tasks', label: 'ตารางงาน', icon: CalendarDays, tab: 'ตารางงาน' },
      { to: '/design/me', label: 'ข้อมูลของฉัน', icon: CircleUserRound, tab: 'ข้อมูลของฉัน' },
      { to: '/design/directory', label: 'ทำเนียบบุคลากร', icon: ContactRound, tab: 'ทำเนียบ' },
    ],
  },
  {
    label: 'สำหรับ admin',
    items: [
      { to: '/design/staff', label: 'บุคลากร', icon: Users },
      { to: '/design/departments', label: 'กลุ่มงาน', icon: Building2 },
      { to: '/design/employment-types', label: 'ประเภทบุคลากร', icon: IdCard },
      { to: '/design/binding-requests', label: 'คำขอผูก LINE', icon: Link2 },
      { to: '/design/history', label: 'ประวัติการแก้ไข', icon: History },
    ],
  },
];

function SampleShell() {
  const navigate = useNavigate();

  return (
    <AppShell
      person={{
        name: 'นางสาวสมมติ ตั้งใจงาน',
        position: 'นักวิชาการสาธารณสุขชำนาญการ',
        department: 'กลุ่มงานส่งเสริมสุขภาพ',
      }}
      menu={MENU}
      action={{ to: '/design/new-task', label: 'เพิ่มงาน', icon: Plus }}
      onSignOut={() => {
        void navigate('/design/sign-in');
      }}
    >
      <Outlet />
    </AppShell>
  );
}

function NoSamplePage() {
  return (
    <>
      <PageHeader title="หน้านี้ไม่มีตัวอย่าง" lead="แบบของหน้านี้ใช้หน้ารายการกับแบบฟอร์มที่มีอยู่" />
      <Button asChild variant="outline">
        <Link to="/design">ดูหน้าตัวอย่างทั้งหมด</Link>
      </Button>
    </>
  );
}

/** The design samples the System Owner approves (DESIGN.md). Only the local dev server has them. */
export function DesignSample() {
  return (
    <Routes>
      <Route path="sign-in" element={<SignInPage />} />
      <Route element={<SampleShell />}>
        <Route index element={<OverviewPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="tasks/:id" element={<TaskPage />} />
        <Route path="tasks/:id/edit" element={<TaskFormPage key="edit" />} />
        <Route path="new-task" element={<TaskFormPage key="new" />} />
        <Route path="me" element={<ProfilePage />} />
        <Route path="staff" element={<StaffListPage />} />
        <Route path="staff/:code" element={<StaffFormPage />} />
        <Route path="*" element={<NoSamplePage />} />
      </Route>
    </Routes>
  );
}
