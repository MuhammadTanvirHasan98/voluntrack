import { NextResponse, type NextRequest } from 'next/server';
import { localAccess } from './lib/management/domain';
export function proxy(request: NextRequest) {
  try {
    localAccess(request);
    return NextResponse.next();
  } catch {
    return new NextResponse(
      'VolunTrack is available only in local development until administrator access control is implemented.',
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
