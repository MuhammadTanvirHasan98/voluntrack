import { Suspense } from 'react';
import { AttendanceEntry } from '@/components/management/attendance-entry';
import { Loading } from '@/components/management/ui';
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <AttendanceEntry historical />
    </Suspense>
  );
}
