import { useNavigate } from 'react-router';
import { SignInFrame } from '@/components/sign-in-frame';
import { Button } from '@/components/ui/button';

export function SignInPage() {
  const navigate = useNavigate();

  return (
    <SignInFrame>
      <p className="text-pretty">ส่วนนี้สำหรับบุคลากรของหน่วยงาน เข้าใช้ด้วยบัญชี LINE ของตัวเอง</p>
      <Button className="mt-6 w-full" onClick={() => void navigate('/design/tasks')}>
        เข้าใช้ด้วย LINE
      </Button>
      <p className="mt-4 text-15 text-pretty text-text-secondary">
        เข้าใช้ครั้งแรก เตรียมรหัสบุคลากรไว้ขอผูก LINE แล้วรอ admin อนุมัติ
      </p>
    </SignInFrame>
  );
}
