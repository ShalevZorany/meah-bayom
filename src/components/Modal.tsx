import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from 'react';

// Native modal dialogs keep the page behind them inert and restore focus on close.
export function Modal(props: ComponentPropsWithoutRef<'dialog'>) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      {...props}
      className="modal-backdrop"
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        ref.current?.querySelector<HTMLButtonElement>('[data-modal-close]:enabled')?.click();
      }}
    />
  );
}
