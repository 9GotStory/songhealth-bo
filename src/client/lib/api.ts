import { apiErrorSchema } from '@shared/schemas/api-error';
import { BINDING_REQUESTS_PER_HOUR } from '@shared/schemas/auth';
import { hc } from 'hono/client';
import type { z } from 'zod';
import type { AppType } from '../../worker/app';

export const apiClient = hc<AppType>('/');

/** The API refused the request or failed. Its message is English for developers, never for the screen. */
export class ApiError extends Error {
  readonly status: number;
  /** From the error envelope. Empty when something other than the API answered. */
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** Whether the API refused for the reason that `code` names. */
export const hasErrorCode = (error: unknown, code: string) =>
  error instanceof ApiError && error.code === code;

interface ErrorLikeResponse {
  status: number;
  json(): Promise<unknown>;
}

export async function apiErrorFrom(response: ErrorLikeResponse): Promise<ApiError> {
  const body = apiErrorSchema.safeParse(await response.json().catch(() => undefined));
  return body.success
    ? new ApiError(response.status, body.data.error.code, body.data.error.message)
    : new ApiError(response.status, '', `Request failed with status ${response.status}`);
}

/** The cause of a failed request and what the person can do about it, for the screen. */
export function failureAdvice(error: unknown): string {
  // `fetch` rejects with a TypeError when no answer came at all.
  if (error instanceof TypeError) {
    return 'เชื่อมต่อระบบไม่ได้ ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง';
  }
  const known = error instanceof ApiError ? ADVICE_BY_CODE[error.code] : undefined;
  return known ?? 'ระบบทำงานผิดพลาด ลองอีกครั้ง ถ้ายังไม่ได้ ให้แจ้ง admin';
}

const ADVICE_BY_CODE: Partial<Record<string, string>> = {
  FORBIDDEN: 'ไม่มีสิทธิ์ทำรายการนี้ ถ้าต้องใช้ ให้แจ้ง admin',
  LINE_UNAVAILABLE: 'ติดต่อ LINE ไม่ได้ รอสักครู่แล้วลองอีกครั้ง',
  LINE_TOKEN_REJECTED: 'การยืนยันตัวกับ LINE หมดอายุแล้ว ให้เข้าใช้อีกครั้ง',
  RATE_LIMITED: 'มีการเข้าใช้จากเครือข่ายนี้ถี่เกินไป รอ 1 นาทีแล้วลองอีกครั้ง',
  TOO_MANY_BINDING_REQUESTS: `บัญชี LINE นี้ส่งคำขอครบ ${BINDING_REQUESTS_PER_HOUR} ครั้งในหนึ่งชั่วโมงแล้ว รอให้ครบหนึ่งชั่วโมงแล้วส่งใหม่`,
  LINE_BINDING_CHANGED: 'รายการนี้เปลี่ยนไปแล้ว ตรวจข้อมูลล่าสุดก่อนทำต่อ',
  STAFF_UNAVAILABLE: 'บุคลากรคนนี้ไม่ปฏิบัติงานแล้ว เลือกคนอื่น หรือปฏิเสธคำขอ',
  TASK_NOT_FOUND: 'ไม่พบงานนี้แล้ว งานอาจถูกลบไป หรือสิทธิ์ของคุณเปลี่ยนไป',
  TASK_CANCELLED: 'งานนี้ถูกยกเลิกแล้ว ต้องกู้งานกลับก่อน',
  ATTACHMENT_NOT_FOUND: 'ไม่พบไฟล์นี้แล้ว โหลดหน้านี้ใหม่เพื่อดูไฟล์ล่าสุด',
  CHANGED_MEANWHILE: 'มีคนแก้รายการนี้พร้อมกัน ลองอีกครั้ง',
};

// The Hono RPC types describe what the Worker should send; this checks what actually arrived.
export function parseApiResponse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error('The server returned an unexpected response', { cause: result.error });
  }
  return result.data;
}
