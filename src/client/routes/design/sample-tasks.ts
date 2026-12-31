import type { TaskStatus } from '@shared/schemas/tasks';
import { datesOf, daysBetween, monthOf } from '@/lib/calendar-date';
import { STAFF, type SampleStaff } from './sample-data';

// Fictional tasks for the design samples. "Today" stands still, so every sample shows the same thing.
export const TODAY = '2026-12-16';

/** The Staff whose screen the samples show. */
export const ME = 'EX002';

export type FileKind = 'image' | 'pdf' | 'word' | 'excel' | 'powerpoint';

export interface SampleFile {
  id: number;
  name: string;
  kind: FileKind;
  bytes: number;
  /** The code of the Staff who attached it. */
  attachedBy: string;
  /** For a picture. The others are wider than they are high. */
  isPortrait?: boolean;
  /** Someone deleted it in Google Drive by hand, which shows once a person tries to open it. */
  isMissing?: boolean;
}

/** A file that was taken out of the task and can still come back. */
export interface RemovedSample extends SampleFile {
  /** None for a file taken out before the system kept this. */
  removedBy?: string;
  /** In UTC. */
  removedAt: string;
}

export interface SampleTask {
  id: number;
  title: string;
  startDate: string;
  endDate: string;
  /** None for a task that takes the whole day. */
  startTime?: string;
  endTime?: string;
  place?: string;
  details?: string;
  status: TaskStatus;
  isForEveryone?: boolean;
  /** Staff codes, in the order the task shows them. */
  assignees: string[];
  /** None for a task that came from the Legacy System. */
  creator?: string;
  /** In UTC. */
  updatedAt: string;
  files: SampleFile[];
}

export const TASKS: SampleTask[] = [
  {
    id: 1,
    title: 'ประชุมประจำเดือน',
    startDate: '2026-12-16',
    endDate: '2026-12-16',
    startTime: '09:00',
    endTime: '12:00',
    place: 'ห้องประชุมชั้น 2',
    details: 'ทุกกลุ่มงานเตรียมผลงานของเดือนนี้ กลุ่มงานละไม่เกิน 10 นาที\nส่งไฟล์นำเสนอก่อนวันประชุมหนึ่งวัน',
    status: 'confirmed',
    isForEveryone: true,
    assignees: [],
    creator: 'EX002',
    updatedAt: '2026-12-14T03:20:00.000Z',
    files: [
      { id: 11, name: 'วาระการประชุม.pdf', kind: 'pdf', bytes: 428_000, attachedBy: 'EX002' },
      { id: 12, name: 'ผังที่นั่งห้องประชุม.jpg', kind: 'image', bytes: 1_240_000, attachedBy: 'EX002' },
      {
        id: 13,
        name: 'สรุปผลงานกลุ่มงานส่งเสริมสุขภาพประจำเดือนพฤศจิกายน ฉบับแก้ไขครั้งที่ 2.pptx',
        kind: 'powerpoint',
        bytes: 8_600_000,
        attachedBy: 'EX004',
      },
    ],
  },
  {
    id: 2,
    title: 'ลงพื้นที่ควบคุมโรคไข้เลือดออก',
    startDate: '2026-12-16',
    endDate: '2026-12-16',
    startTime: '13:30',
    place: 'หมู่บ้านตัวอย่าง หมู่ 4',
    status: 'confirmed',
    assignees: ['EX003', 'EX002'],
    creator: 'EX003',
    updatedAt: '2026-12-15T08:05:00.000Z',
    files: [
      {
        id: 14,
        name: 'แผนที่หมู่บ้าน.jpg',
        kind: 'image',
        bytes: 940_000,
        attachedBy: 'EX003',
        isPortrait: true,
      },
    ],
  },
  {
    id: 3,
    title: 'เตรียมเอกสารรับการตรวจราชการ',
    startDate: '2026-12-16',
    endDate: '2026-12-16',
    status: 'draft',
    assignees: [],
    creator: 'EX002',
    updatedAt: '2026-12-16T01:45:00.000Z',
    files: [],
  },
  {
    id: 4,
    title: 'รณรงค์ตรวจสุขภาพประจำปี',
    startDate: '2026-12-15',
    endDate: '2026-12-17',
    startTime: '08:30',
    endTime: '16:30',
    place: 'โรงพยาบาลส่งเสริมสุขภาพตำบลสมมติ',
    status: 'confirmed',
    assignees: ['EX004', 'EX006'],
    creator: 'EX002',
    updatedAt: '2026-12-08T04:10:00.000Z',
    files: [],
  },
  {
    id: 5,
    title: 'อบรมการใช้เครื่องวัดความดัน',
    startDate: '2026-12-17',
    endDate: '2026-12-17',
    startTime: '10:00',
    endTime: '11:30',
    place: 'ห้องประชุมชั้น 2',
    status: 'cancelled',
    assignees: ['EX005', 'EX002'],
    creator: 'EX002',
    updatedAt: '2026-12-15T02:30:00.000Z',
    files: [
      { id: 15, name: 'กำหนดการอบรม.docx', kind: 'word', bytes: 96_000, attachedBy: 'EX002' },
    ],
  },
  {
    id: 6,
    title: 'คลินิกส่งเสริมสุขภาพผู้สูงอายุ',
    startDate: '2026-12-21',
    endDate: '2026-12-21',
    place: 'โรงพยาบาลส่งเสริมสุขภาพตำบลสมมติ',
    status: 'confirmed',
    assignees: ['EX002'],
    updatedAt: '2026-12-01T02:00:00.000Z',
    files: [],
  },
  {
    id: 7,
    title: 'ประชุมคณะกรรมการกองทุน',
    startDate: '2026-12-02',
    endDate: '2026-12-02',
    startTime: '13:00',
    endTime: '15:00',
    place: 'ห้องประชุมชั้น 1',
    status: 'confirmed',
    assignees: ['EX001', 'EX004'],
    creator: 'EX004',
    updatedAt: '2026-11-25T06:40:00.000Z',
    files: [],
  },
  {
    id: 8,
    title: 'ตั้งจุดบริการประชาชนช่วงปีใหม่',
    startDate: '2026-12-30',
    endDate: '2027-01-02',
    startTime: '08:00',
    endTime: '20:00',
    place: 'ลานหน้าสำนักงาน',
    status: 'confirmed',
    assignees: ['EX003', 'EX004', 'EX005'],
    creator: 'EX003',
    updatedAt: '2026-12-10T07:15:00.000Z',
    files: [],
  },
  {
    id: 9,
    title: 'ส่งรายงานผลการดำเนินงานประจำเดือน',
    startDate: '2026-11-30',
    endDate: '2026-11-30',
    status: 'confirmed',
    assignees: ['EX005'],
    creator: 'EX005',
    updatedAt: '2026-11-20T03:00:00.000Z',
    files: [],
  },
  {
    id: 10,
    title: 'ประชุมเตรียมแผนปีหน้า',
    startDate: '2026-12-21',
    endDate: '2026-12-21',
    startTime: '09:30',
    place: 'ศาลาตัวอย่าง',
    status: 'draft',
    assignees: ['EX003'],
    creator: 'EX003',
    updatedAt: '2026-12-15T09:20:00.000Z',
    files: [],
  },
];

/** A file on its way to the task, or one that did not get there. */
export interface SendingSample {
  id: number;
  name: string;
  kind?: FileKind;
  bytes: number;
  state: 'sending' | 'failed' | 'refused';
  reason?: string;
}

// Fills the list of the sample that shows every state of a file at once.
export const EVERY_FILE_STATE: { files: SampleFile[]; sending: SendingSample[] } = {
  files: [
    {
      id: 16,
      name: 'แผนผังอาคารเดิม.pdf',
      kind: 'pdf',
      bytes: 730_000,
      attachedBy: ME,
      isMissing: true,
    },
  ],
  sending: [
    {
      id: 1,
      name: 'รายชื่อผู้เข้าประชุม.xlsx',
      kind: 'excel',
      bytes: 64_000,
      state: 'sending',
    },
    {
      id: 2,
      name: 'ภาพสถานที่ประชุม.jpg',
      kind: 'image',
      bytes: 2_100_000,
      state: 'failed',
      reason: 'การเชื่อมต่อขาดระหว่างส่ง',
    },
    {
      id: 3,
      name: 'รวมเอกสารประชุม.zip',
      bytes: 5_400_000,
      state: 'refused',
      reason: 'ระบบไม่รับไฟล์ชนิดนี้',
    },
  ],
};

// For the samples of what can still be brought back. The ids place them between the files of the first task.
export const REMOVED_FILES: RemovedSample[] = [
  {
    id: 11.5,
    name: 'รายชื่อผู้เข้าร่วมประชุมและผู้แทนกลุ่มงาน ฉบับวันที่ 14 ธันวาคม.xlsx',
    kind: 'excel',
    bytes: 64_000,
    attachedBy: ME,
    removedBy: 'EX004',
    removedAt: '2026-12-15T07:40:00.000Z',
  },
  {
    id: 12.5,
    name: 'บันทึกข้อความเชิญประชุม.docx',
    kind: 'word',
    bytes: 96_000,
    attachedBy: ME,
    removedBy: ME,
    removedAt: '2026-12-14T02:05:00.000Z',
  },
  {
    id: 10.5,
    name: 'ภาพห้องประชุม.jpg',
    kind: 'image',
    bytes: 1_800_000,
    attachedBy: ME,
    removedAt: '2026-11-30T03:15:00.000Z',
  },
];

/** What brings the files of the first task to 10. */
export const FILES_TO_THE_LIMIT: SampleFile[] = Array.from({ length: 7 }, (_, index) => ({
  id: 21 + index,
  name: `เอกสารประกอบวาระที่ ${index + 1}.pdf`,
  kind: 'pdf',
  bytes: 210_000 + index * 37_000,
  attachedBy: ME,
}));

export const staffOf = (code: string) => STAFF.find((person) => person.code === code);

/** The name of a Staff. Whoever is looking finds their own by the word after it. */
export const nameOf = (code: string) =>
  `${staffOf(code)?.name ?? code}${code === ME ? ' · ฉัน' : ''}`;

export interface ScheduleFilters {
  search: string;
  view: string;
  status: string;
}

export interface ScheduleDay {
  date: string;
  tasks: SampleTask[];
  birthdays: SampleStaff[];
}

/** Every day of the month with what is on it, in the order of the Schedule. */
export function scheduleOf(
  month: string,
  { search, view, status }: ScheduleFilters,
  tasks: SampleTask[],
): ScheduleDay[] {
  const words = search.trim().toLowerCase();
  const matches = (...texts: (string | undefined)[]) =>
    texts.some((text) => text?.toLowerCase().includes(words));

  const found = tasks
    .filter(
      (task) =>
        // Someone else's draft is for Schedule Managers only.
        (task.status !== 'draft' || task.creator === ME) &&
        (status === '' || task.status === status) &&
        (view !== 'mine' || task.isForEveryone || task.assignees.includes(ME)) &&
        (view !== 'created' || task.creator === ME) &&
        matches(task.title, task.place, task.details, ...task.assignees.map(nameOf)),
    )
    .toSorted(
      (one, other) =>
        // A whole day comes after every time.
        (one.startTime ?? '24:00').localeCompare(other.startTime ?? '24:00') ||
        one.title.localeCompare(other.title, 'th'),
    );
  const people =
    view === '' && status === ''
      ? STAFF.filter((person) => person.status === 'active' && matches(person.name))
      : [];

  return datesOf(month).map((date) => ({
    date,
    tasks: found.filter((task) => isOn(task, date)),
    birthdays: people.filter(
      ({ birthday }) => birthday && dateOfBirthday(birthday, month) === date,
    ),
  }));
}

/** 29 February falls on the 28th in a year that has none. */
function dateOfBirthday(birthday: string, month: string) {
  const date = `${month.slice(0, 4)}-${birthday}`;
  return monthOf(date) === month && !datesOf(month).includes(date) ? datesOf(month).at(-1) : date;
}

export const isOn = ({ startDate, endDate }: SampleTask, date: string) =>
  startDate <= date && date <= endDate;

export const lengthOf = ({ startDate, endDate }: Pick<SampleTask, 'startDate' | 'endDate'>) =>
  daysBetween(startDate, endDate) + 1;
