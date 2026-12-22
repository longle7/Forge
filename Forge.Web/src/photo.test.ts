import { afterEach, expect, it, vi } from 'vitest'
import { fitWithin, shrinkPhoto } from './photo'

afterEach(() => vi.unstubAllGlobals())

it('fitWithin shrinks the longest side to 1,024 px, keeping the shape, and never enlarges', () => {
  expect(fitWithin(4032, 3024)).toEqual({ width: 1024, height: 768 }) // an iPhone photo, landscape
  expect(fitWithin(3024, 4032)).toEqual({ width: 768, height: 1024 }) // portrait
  expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
})

// Regression: every photo scan failed before iOS 17.2, whose createImageBitmap takes only "none" and "flipY".
it('shrinks a photo on an iPhone before iOS 17.2', async () => {
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toBlob: (done: BlobCallback, type: string) => done(new Blob([`${canvas.width}x${canvas.height}`], { type })) }
  vi.stubGlobal('createImageBitmap', async (_: Blob, options?: { imageOrientation?: string }) => {
    if (options?.imageOrientation === 'from-image') throw new TypeError('Type error')
    return { width: 4032, height: 3024, close() {} } // and it ignores the phone's rotation: on its side
  })
  vi.stubGlobal('Image', class { src = ''; naturalWidth = 3024; naturalHeight = 4032; async decode() {} })
  vi.stubGlobal('document', { createElement: () => canvas })

  const small = await shrinkPhoto(new Blob(['photo']))
  expect([small.type, await small.text()]).toEqual(['image/jpeg', '768x1024'])
})
