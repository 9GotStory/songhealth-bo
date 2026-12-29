// Fictional people for the design samples. None of them is, or stands for, a real person.
export type StaffStatus = 'active' | 'inactive';

export interface SampleStaff {
  code: string;
  name: string;
  position: string;
  /** The head of the office belongs to no department. */
  department?: string;
  /** As `12-28`, a month and a day. */
  birthday?: string;
  status: StaffStatus;
}

export const DEPARTMENTS = ['กลุ่มงานบริหารทั่วไป', 'กลุ่มงานส่งเสริมสุขภาพ', 'กลุ่มงานควบคุมโรค'] as const;

export const NAME_PREFIXES = ['นาย', 'นาง', 'นางสาว'] as const;

export const EMPLOYMENT_TYPES = ['ข้าราชการ', 'พนักงานราชการ', 'ลูกจ้างชั่วคราว'] as const;

export const STAFF: SampleStaff[] = [
  {
    code: 'EX001',
    name: 'นายตัวอย่าง นำทาง',
    position: 'สาธารณสุขอำเภอ',
    birthday: '02-29',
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
    birthday: '12-24',
    status: 'active',
  },
  {
    code: 'EX004',
    name: 'นางตัวแทน ช่วยเหลือ',
    position: 'เจ้าพนักงานธุรการปฏิบัติงาน',
    department: 'กลุ่มงานบริหารทั่วไป',
    birthday: '12-16',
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
    birthday: '12-18',
    status: 'inactive',
  },
];
