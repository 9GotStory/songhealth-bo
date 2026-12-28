// Fictional people for the design samples. None of them is, or stands for, a real person.
export type StaffStatus = 'active' | 'inactive';

export interface SampleStaff {
  code: string;
  name: string;
  position: string;
  /** The head of the office belongs to no department. */
  department?: string;
  status: StaffStatus;
}

export const DEPARTMENTS = ['กลุ่มงานบริหารทั่วไป', 'กลุ่มงานส่งเสริมสุขภาพ', 'กลุ่มงานควบคุมโรค'] as const;

export const NAME_PREFIXES = ['นาย', 'นาง', 'นางสาว'] as const;

export const EMPLOYMENT_TYPES = ['ข้าราชการ', 'พนักงานราชการ', 'ลูกจ้างชั่วคราว'] as const;

export const MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
] as const;

export const STAFF: SampleStaff[] = [
  {
    code: 'EX001',
    name: 'นายตัวอย่าง นำทาง',
    position: 'สาธารณสุขอำเภอ',
    status: 'active',
  },
  {
    code: 'EX002',
    name: 'นางสาวสมมติ ตั้งใจงาน',
    position: 'นักวิชาการสาธารณสุขชำนาญการ',
    department: 'กลุ่มงานส่งเสริมสุขภาพ',
    status: 'active',
  },
  {
    code: 'EX003',
    name: 'นายทดลอง ใจเย็น',
    position: 'เจ้าพนักงานสาธารณสุขชำนาญงาน',
    department: 'กลุ่มงานควบคุมโรค',
    status: 'active',
  },
  {
    code: 'EX004',
    name: 'นางตัวแทน ช่วยเหลือ',
    position: 'เจ้าพนักงานธุรการปฏิบัติงาน',
    department: 'กลุ่มงานบริหารทั่วไป',
    status: 'active',
  },
  {
    code: 'EX005',
    name: 'นางสาวแบบร่าง ชื่อยาวเป็นพิเศษเพื่อทดสอบการตัดบรรทัด',
    position: 'นักวิเคราะห์นโยบายและแผนปฏิบัติการ',
    department: 'กลุ่มงานบริหารทั่วไป',
    status: 'active',
  },
  {
    code: 'EX006',
    name: 'นายจำลอง ย้ายแล้ว',
    position: 'นักวิชาการสาธารณสุขปฏิบัติการ',
    department: 'กลุ่มงานควบคุมโรค',
    status: 'inactive',
  },
];

export interface SampleEntry {
  id: string;
  kind: 'task' | 'leave';
  title: string;
  /** None for a task or a leave that takes the whole day. */
  time?: { from: string; to?: string };
  place?: string;
  people?: string;
  /** One of the signed-in person's own tasks. */
  mine?: boolean;
  /** Someone the task is given to is on leave that day. */
  leaveConflict?: boolean;
  cancelled?: boolean;
}

export const SCHEDULE: { date: string; relative?: string; entries: SampleEntry[] }[] = [
  {
    date: 'จันทร์ 28 ธันวาคม 2569',
    relative: 'วันนี้',
    entries: [
      {
        id: 'T1',
        kind: 'task',
        title: 'ประชุมประจำเดือน',
        time: { from: '09:00', to: '12:00' },
        place: 'ห้องประชุมชั้น 2',
        people: 'บุคลากรทุกคน',
        mine: true,
      },
      {
        id: 'T2',
        kind: 'task',
        title: 'ลงพื้นที่ควบคุมโรคไข้เลือดออก',
        time: { from: '13:30' },
        place: 'หมู่บ้านตัวอย่าง หมู่ 4',
        people: 'นายทดลอง ใจเย็น, นางตัวแทน ช่วยเหลือ',
        leaveConflict: true,
      },
      { id: 'L1', kind: 'leave', title: 'นางตัวแทน ช่วยเหลือ', people: 'ลาพักผ่อน' },
    ],
  },
  {
    date: 'อังคาร 29 ธันวาคม 2569',
    relative: 'พรุ่งนี้',
    entries: [
      {
        id: 'T3',
        kind: 'task',
        title: 'คลินิกส่งเสริมสุขภาพผู้สูงอายุ',
        place: 'โรงพยาบาลส่งเสริมสุขภาพตำบลสมมติ',
        people: 'นางสาวสมมติ ตั้งใจงาน',
        mine: true,
      },
      {
        id: 'T4',
        kind: 'task',
        title: 'อบรมการใช้เครื่องวัดความดัน',
        time: { from: '10:00', to: '11:30' },
        place: 'ห้องประชุมชั้น 2',
        cancelled: true,
      },
    ],
  },
];
