import { useEffect, type ReactNode } from 'react';
import { BrandMark, OfficeName, SYSTEM_NAME } from '@/components/brand';
import {
  BandWave,
  ClipboardDrawing,
  HeartDrawing,
  PeopleDrawing,
  ShieldDrawing,
} from '@/components/illustrations';
import { Card } from '@/components/ui/card';

/** The sign-in page around its one card, whose words and button are the children. */
export function SignInFrame({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.title = `เข้าใช้ | ${SYSTEM_NAME}`;
  }, []);

  return (
    <main
      tabIndex={-1}
      className="hero-band relative isolate flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 pt-12 pb-28 sm:pb-36"
    >
      <BandWave className="absolute inset-x-0 -bottom-px -z-1 h-[clamp(3rem,8vw,7.5rem)] w-full" />
      <HeartDrawing className="absolute top-[16%] left-[9%] -rotate-8 max-lg:hidden" />
      <ClipboardDrawing className="absolute bottom-[26%] left-[14%] max-lg:hidden" />
      <ShieldDrawing className="absolute top-[14%] right-[9%] rotate-8 max-lg:hidden" />
      <PeopleDrawing className="absolute right-[14%] bottom-[25%] max-lg:hidden" />
      <div className="w-full text-center">
        <div className="flex items-end justify-center gap-8 lg:hidden">
          <HeartDrawing className="size-18 -rotate-8" />
          <PeopleDrawing className="size-24" />
          <ShieldDrawing className="size-18 rotate-8" />
        </div>
        <h1 lang="en" className="mt-6 text-headline wrap-anywhere">
          {SYSTEM_NAME}
        </h1>
        <Card className="mx-auto mt-8 max-w-md rounded-28 p-5 text-left shadow-lift sm:p-7">
          <div className="mb-4 flex items-center gap-3">
            <BrandMark />
            <p className="min-w-0 font-heading text-row-title wrap-anywhere text-brand-dark">
              <OfficeName />
            </p>
          </div>
          {children}
        </Card>
      </div>
    </main>
  );
}
