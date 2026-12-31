import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ModalDialog } from './ModalDialog'

it.each([true, false])('locks page scrolling until the last modal unmounts, oldest first: %s', oldestFirst => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true })
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false })
  const root = document.documentElement
  const original = root.style.overflow
  root.style.overflow = 'auto'
  try {
    const first = render(<ModalDialog title="Employee account" onClose={vi.fn()}>Original</ModalDialog>)
    expect(root.style.overflow).toBe('hidden')
    const second = render(<ModalDialog title="Confirm" onClose={vi.fn()}>Nested</ModalDialog>)
    const dialogs = oldestFirst ? [first, second] : [second, first]
    dialogs[0].unmount()
    expect(root.style.overflow).toBe('hidden')
    dialogs[1].unmount()
    expect(root.style.overflow).toBe('auto')
  } finally {
    root.style.overflow = original
  }
})
