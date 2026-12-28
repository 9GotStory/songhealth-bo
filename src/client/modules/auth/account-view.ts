import type { LineSignInResponse } from '@shared/schemas/auth';

/** What the page shows about a LINE account that has no session. */
export interface AccountView {
  /** Proves to the Worker whose account it is. LINE's own copy is gone, so the page holds it. */
  idToken: string;
  notice: { tone: 'attention' | 'success' | 'error'; title: string; advice: string };
  /** What its owner can do now, apart from signing in again. */
  next: 'ask' | 'withdraw' | 'nothing';
}

export type AccountStatus = Omit<AccountView, 'idToken'>;

const WAITING = 'คำขอผูก LINE รออนุมัติ';

/** What an answer of the Worker means for the owner. `sentCode` is the Staff Code they just sent. */
export function describeAnswer(
  answer: Exclude<LineSignInResponse, { outcome: 'signed-in' }>,
  sentCode?: string,
): AccountStatus {
  switch (answer.outcome) {
    case 'unbound':
      return {
        next: 'ask',
        notice: {
          tone: 'attention',
          title: 'บัญชี LINE นี้ยังไม่ได้ผูกกับบุคลากร',
          advice: 'กรอกรหัสบุคลากรเพื่อขอผูก LINE แล้วรอ admin อนุมัติ',
        },
      };
    case 'pending':
      return {
        next: 'withdraw',
        notice: {
          tone: 'attention',
          title: WAITING,
          advice: sentCode
            ? `ส่งรหัสบุคลากร ${sentCode} แล้ว รอ admin อนุมัติ จากนั้นกดเข้าใช้อีกครั้ง`
            : 'เมื่อ admin อนุมัติแล้ว กดเข้าใช้อีกครั้งได้เลย',
        },
      };
    case 'rejected':
      return {
        next: 'ask',
        notice: {
          tone: 'error',
          title: 'คำขอผูก LINE ถูกปฏิเสธ',
          advice: answer.note
            ? `หมายเหตุจาก admin: ${answer.note}`
            : 'ตรวจรหัสบุคลากรแล้วส่งใหม่ ถ้าไม่ทราบเหตุ ให้ถาม admin',
        },
      };
    case 'inactive':
      return {
        next: 'nothing',
        notice: {
          tone: 'error',
          title: 'บัญชี LINE นี้เข้าใช้ไม่ได้',
          advice: 'บุคลากรที่ผูกกับบัญชีนี้ไม่ปฏิบัติงานแล้ว ถ้ายังปฏิบัติงานอยู่ ให้แจ้ง admin',
        },
      };
  }
}

export const WITHDRAWN: AccountStatus = {
  next: 'ask',
  notice: {
    tone: 'success',
    title: 'ยกเลิกคำขอแล้ว',
    advice: 'กรอกรหัสบุคลากรเพื่อส่งคำขอใหม่',
  },
};

/** What a refusal to take a Binding Request tells about the account itself. */
export const STATUS_BY_REFUSAL: Partial<Record<string, AccountStatus>> = {
  BINDING_REQUEST_PENDING: {
    next: 'withdraw',
    notice: {
      tone: 'attention',
      title: WAITING,
      advice: 'บัญชี LINE นี้มีคำขอที่ส่งไว้ก่อนแล้ว ถ้าจะส่งใหม่ ให้ยกเลิกคำขอนั้นก่อน',
    },
  },
  LINE_ACCOUNT_BOUND: {
    next: 'nothing',
    notice: {
      tone: 'attention',
      title: 'บัญชี LINE นี้ผูกกับบุคลากรแล้ว',
      advice: 'ไม่ต้องส่งคำขอ กดเข้าใช้ด้วย LINE ได้เลย',
    },
  },
};
