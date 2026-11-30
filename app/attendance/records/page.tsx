import { Suspense } from 'react';
import { AttendanceRecords } from '@/components/management/attendance-records';
import { Loading } from '@/components/management/ui';
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <AttendanceRecords />
    </Suspense>
  );
}
