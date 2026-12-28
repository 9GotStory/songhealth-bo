import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Console only: the fallback never shows error details on screen.
    console.error('Unhandled UI error:', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <Card lang="th">
        <CardHeader>
          <CardTitle>หน้านี้เปิดไม่สำเร็จ</CardTitle>
          <CardDescription>ระบบทำงานผิดพลาด โหลดหน้านี้อีกครั้ง ถ้ายังไม่ได้ ให้แจ้ง admin</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            type="button"
            onClick={() => {
              window.location.reload();
            }}
          >
            โหลดหน้านี้อีกครั้ง
          </Button>
        </CardContent>
      </Card>
    );
  }
}
