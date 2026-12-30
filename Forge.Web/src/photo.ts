import { registerPlugin } from '@capacitor/core'
import { read, write } from './cache'
import type { TextBox } from './labelParse'

// Photos for scanning, made small before they leave the phone: a 12-megapixel photo is several MB, but Claude reads a
// label just as well at 1,024 px, and a ~200 KB upload is quick on gym or store signal.

const MAX_SIDE = 1024
const UNREADABLE = "Couldn't prepare that photo. Try another."

/** The size to draw a `width` × `height` image at so its longest side is at most `max` (never enlarged). */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** The photo as a JPEG at most `max` px on its longest side, upright (the phone's rotation applied). */
export async function shrinkPhoto(file: Blob, max = MAX_SIDE): Promise<Blob> {
  // Not createImageBitmap: before iOS 17.2 it refuses `imageOrientation: 'from-image'`, and without that it can leave a
  // photo on its side. An <img> is upright on every iOS.
  const image = new Image()
  image.src = URL.createObjectURL(file)
  const canvas = document.createElement('canvas')
  try {
    await image.decode()
    const size = fitWithin(image.naturalWidth, image.naturalHeight, max)
    canvas.width = size.width
    canvas.height = size.height
    canvas.getContext('2d')!.drawImage(image, 0, 0, size.width, size.height)
  } catch {
    throw new Error(UNREADABLE) // damaged, or a kind the phone can't open: its own words are "Decoding error."
  } finally {
    URL.revokeObjectURL(image.src)
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(UNREADABLE))), 'image/jpeg', 0.85),
  )
}

const CONSENT_KEY = 'forge.scanConsent'

/**
 * Whether you've agreed to photos going to Anthropic's Claude to be read (asked once, before the first scan). "1" was to
 * other words, which didn't say that Anthropic keeps them for a while, so it's asked again.
 */
export const hasScanConsent = () => read(CONSENT_KEY) === '2' // storage blocked: asked each time

export const giveScanConsent = () => write(CONSENT_KEY, '2')

/**
 * The iPhone's camera barcode scanner (plugins/barcode-scanner): scan's Cancel rejects with the code "CANCELED". It
 * also reads the text in a photo (base64 JPEG) on the phone, for Scan a Label.
 */
export const BarcodeScanner = registerPlugin<{
  scan(): Promise<{ code: string }>
  readText(options: { image: string }): Promise<{ boxes: TextBox[] }>
}>('BarcodeScanner')
