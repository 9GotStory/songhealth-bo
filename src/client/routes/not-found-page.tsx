import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function NotFoundPage() {
  return (
    <Card lang="th">
      <CardHeader>
        <CardTitle>ไม่พบหน้านี้</CardTitle>
        <CardDescription>ที่อยู่ของหน้าอาจผิด หรือหน้านี้ไม่มีแล้ว</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link to="/">กลับหน้าแรก</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
