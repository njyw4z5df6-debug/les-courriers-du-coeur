const releaseFlag = import.meta.env.VITE_COURRIER_PHOTOS_ENABLED
export const courrierPhotosEnabled = releaseFlag === 'true' ||
  (releaseFlag === undefined && import.meta.env.VITE_VERCEL_ENV === 'production' &&
    typeof window !== 'undefined' && window.location.hostname === 'www.lescourriersducoeur.fr')

const browserMax = 15 * 1024 * 1024
const sendMax = 2 * 1024 * 1024
const supported = new Set(['image/jpeg', 'image/png', 'image/webp'])
const convertFrom = new Set(['image/heic', 'image/heif'])
const acceptedExtension = /\.(?:jpe?g|png|webp|heic|heif)$/i

// Leave the original on the device when a photo needs conversion. Server-side
// validation and metadata stripping still apply to whatever bytes are sent.
export async function prepareCourrierPhoto(file: File): Promise<File> {
  const format = file.type.toLowerCase()
  if (!file.size || file.size > browserMax) throw new Error('Choisissez une photo de 15 Mo maximum.')
  if (!supported.has(format) && !convertFrom.has(format) &&
      !((!format || format === 'application/octet-stream') && acceptedExtension.test(file.name))) {
    throw new Error('Choisissez une photo JPG, PNG, WebP ou HEIC.')
  }
  if (supported.has(format) && file.size <= sendMax) return file

  const url = URL.createObjectURL(file)
  try {
    const photo = new Image()
    const ready = new Promise<void>((resolve, reject) => {
      photo.onload = () => resolve()
      photo.onerror = reject
    })
    photo.src = url
    await ready
    if (!photo.naturalWidth || !photo.naturalHeight || photo.naturalWidth * photo.naturalHeight > 60_000_000) throw new Error()
    const ratio = Math.min(1, 1200 / Math.max(photo.naturalWidth, photo.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(photo, 0, 0, canvas.width, canvas.height)
    const result = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
    if (!result || result.type !== 'image/jpeg' || !result.size || result.size > sendMax) throw new Error()
    return new File([result], 'photo.jpg', { type: result.type })
  } catch {
    throw new Error('Cette photo n’a pas pu être préparée. Essayez une version JPG, ou envoyez votre texte sans photo.')
  } finally { URL.revokeObjectURL(url) }
}

// Suspension temporaire des nouveaux envois, sans retrait des photos existantes.
export const courrierPhotoUploadsEnabled = false
