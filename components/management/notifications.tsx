'use client';

import { Toaster, toast } from 'sonner';
import Swal from 'sweetalert2';

export const notify = {
  success: toast.success,
  error: toast.error,
  warning: toast.warning,
  loading: toast.loading,
  dismiss: toast.dismiss,
};

export function Notifications() {
  return (
    <Toaster
      position="top-right"
      richColors
      closeButton
      theme="light"
      toastOptions={{ style: { fontFamily: 'inherit' } }}
    />
  );
}

export async function confirmDestructive(title: string, text: string) {
  const result = await Swal.fire({
    title,
    text,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Confirm',
    cancelButtonText: 'Cancel',
    focusCancel: true,
    reverseButtons: true,
    confirmButtonColor: '#a74d3c',
    cancelButtonColor: '#52734d',
    width: 'min(32rem, calc(100vw - 32px))',
    // Keep confirmations above native dialog editors and their focus trap.
    target:
      document.querySelector<HTMLDialogElement>('dialog[open]') ||
      document.body,
  });
  return result.isConfirmed;
}
