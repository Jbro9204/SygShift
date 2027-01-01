import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { PatrolPhotoSlots } from './PatrolPhotoSlots'

function Picker({ videoOnly = false }: { videoOnly?: boolean }) {
  const [files, setFiles] = useState<File[]>([])
  return <PatrolPhotoSlots accept={videoOnly ? 'video/*' : 'image/*'} allowedPhotos={!videoOnly}
    allowedVideos={videoOnly} disabled={false} stopId="stop" files={files}
    onFiles={next => { if (!next.some(f => f.name === 'invalid')) setFiles(next) }} />
}
const choose = (slot: number, ...names: string[]) => fireEvent.change(screen.getByLabelText('Photo ' + slot), {
  target: { files: names.map(name => new File(['image'], name, { type: 'image/jpeg' })) },
})

describe('Visit evidence slots', () => {
  it('keeps an out-of-order selection, grows after a batch, and ignores cancelled or rejected changes', () => {
    render(<Picker />)
    choose(2, 'second.jpg')
    expect(screen.getByLabelText('Photo 2').parentElement).toHaveTextContent('second.jpg')
    choose(1, 'first.jpg', 'third.jpg', 'fourth.jpg')
    fireEvent.click(screen.getByRole('button', { name: 'Add another photo' }))
    choose(5, 'last.jpg')
    choose(2)
    choose(2, 'invalid')
    for (const [i, name] of ['first', 'second', 'third', 'fourth', 'last'].entries()) {
      expect(screen.getByLabelText('Photo ' + (i + 1)).parentElement).toHaveTextContent(name + '.jpg')
    }
  })

  it('respects a video-only stop', () => {
    render(<Picker videoOnly />)
    expect(screen.getByLabelText('Video 1')).toHaveAttribute('accept', 'video/*')
    expect(screen.queryByText('Add another photo')).toBeNull()
  })
})
