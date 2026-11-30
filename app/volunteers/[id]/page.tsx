import { Suspense } from 'react';
import { VolunteerProfile } from '@/components/management/profiles';
import { Loading } from '@/components/management/ui';
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <VolunteerProfile />
    </Suspense>
  );
}
