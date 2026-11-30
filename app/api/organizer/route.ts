// Retired prototype endpoint. Management APIs now use MongoDB.
const retired = () =>
  Response.json(
    { error: 'This prototype endpoint has been retired.' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  );
export const GET = retired;
export const POST = retired;
