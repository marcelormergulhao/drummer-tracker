import { useEffect, useRef, type RefObject } from 'react';

export function useDialog(
  open: boolean,
  onClose: () => void,
  initialFocusRef?: RefObject<HTMLElement | null>,
): RefObject<HTMLDialogElement | null> {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const dialog = dialogRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const supportsNativeModal = Boolean(dialog && typeof dialog.showModal === 'function');

    if (dialog) {
      if (supportsNativeModal) {
        if (!dialog.open) dialog.showModal();
      } else {
        // jsdom lacks HTMLDialogElement.showModal; fall back to open attribute + Escape listener.
        dialog.setAttribute('open', '');
      }
    }
    initialFocusRef?.current?.focus();

    let onKeyDown: ((event: KeyboardEvent) => void) | null = null;
    if (!supportsNativeModal) {
      onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCloseRef.current();
        }
      };
      window.addEventListener('keydown', onKeyDown);
    }

    return () => {
      if (onKeyDown) {
        window.removeEventListener('keydown', onKeyDown);
      }
      if (dialog) {
        if (typeof dialog.close === 'function' && dialog.open) {
          dialog.close();
        } else {
          dialog.removeAttribute('open');
        }
      }
      previousFocus?.focus();
    };
  }, [open, initialFocusRef]);

  return dialogRef;
}
