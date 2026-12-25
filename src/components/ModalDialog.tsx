import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface ModalDialogProps {
  busy?: boolean
  busyLabel?: string
  children: ReactNode
  className?: string
  description?: string
  dialogRole?: 'alertdialog' | 'dialog'
  dismissible?: boolean
  eyebrow?: string
  headingIcon?: ReactNode
  onClose: () => void
  title: string
}

export function ModalDialog({ busy = false, busyLabel = 'Saving changes...', children, className, description, dialogRole = 'dialog', dismissible = true, eyebrow, headingIcon, onClose, title }: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!dialog) return
    dialog.showModal()
    const initialFocus = document.activeElement
    const focusFrame = window.requestAnimationFrame(() => {
      // A fast click, Tab or an overlapping dialog takes precedence over setup.
      if (!dialog.open || document.activeElement !== initialFocus) return
      dialog.scrollTop = 0
      const initialControl = dialog.querySelector<HTMLElement>('[data-dialog-autofocus], [autofocus]')
      initialControl?.focus({ preventScroll: true })
    })
    return () => {
      window.cancelAnimationFrame(focusFrame)
      if (dialog.open) dialog.close()
      if (previouslyFocused?.isConnected) previouslyFocused.focus()
    }
  }, [])

  return (
    <dialog
      aria-describedby={description ? descriptionId : undefined}
      aria-labelledby={titleId}
      aria-busy={busy}
      className={['modal-dialog', className].filter(Boolean).join(' ')}
      onCancel={(event) => {
        event.preventDefault()
        if (busy || !dismissible) return
        onClose()
      }}
      ref={dialogRef}
      role={dialogRole}
    >
      <div className="modal-dialog__heading">
        {headingIcon ? <span aria-hidden="true" className="modal-dialog__heading-icon">{headingIcon}</span> : null}
        <div className="modal-dialog__heading-copy">
          {eyebrow ? <span className="modal-dialog__eyebrow">{eyebrow}</span> : null}
          <h2 id={titleId}>{title}</h2>
          {description ? <p id={descriptionId}>{description}</p> : null}
        </div>
        {dismissible ? (
          <button aria-label="Close dialog" className="modal-close" disabled={busy} onClick={onClose} type="button">
            <X aria-hidden="true" size={22} />
          </button>
        ) : null}
      </div>
      {busy ? (
        <div className="modal-dialog__busy" role="status">
          <span aria-hidden="true" className="modal-dialog__spinner" />
          <span>{busyLabel}</span>
        </div>
      ) : null}
      {children}
    </dialog>
  )
}
