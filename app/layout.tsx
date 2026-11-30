import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import 'sweetalert2/dist/sweetalert2.min.css';
import './globals.css';
import { Notifications } from '@/components/management/notifications';
import { Shell, Loading } from '@/components/management/ui';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'VolunTrack | Management Workspace',
  description:
    'Local volunteer records, event management, and daily attendance for management personnel.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/* Browser extensions may inject body attributes before hydration. */}
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <Notifications />
        <Suspense fallback={<Loading />}>
          <Shell>{children}</Shell>
        </Suspense>
      </body>
    </html>
  );
}
