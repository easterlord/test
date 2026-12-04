// ============================================================================
// KGF FY 83/84 — Client image helper (SPEC UPDATE — ticket attachments)
//
// Investors attach payment screenshots (deposits) and wallet/bank QR images
// (withdrawals) to their requests. The files are downscaled and re-encoded as
// JPEG data-URLs so a single attachment stays well under ~300 KB — safe for
// the shared Firebase RTDB node AND for localStorage fallbacks.
// ============================================================================

/** Max stored size per attachment (bytes, after compression). */
export const MAX_ATTACHMENT_BYTES = 300 * 1024
/** Max input file size accepted by the picker (bytes, before compression). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

export interface CompressedImage {
  name: string
  dataUrl: string
  bytes: number
}

/**
 * Read an image File, downscale it (longest edge ≤ 1280px) and encode as a
 * JPEG data-URL. Non-image files resolve to a friendly error.
 */
export function compressImageFile(file: File): Promise<CompressedImage> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please attach an image file (screenshot or QR code).'))
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      reject(new Error('The file is too large — attach an image under 10 MB.'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read the file.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Could not decode the image.'))
      img.onload = () => {
        try {
          const MAX_EDGE = 1280
          const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height))
          const w = Math.max(1, Math.round(img.width * scale))
          const h = Math.max(1, Math.round(img.height * scale))
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            reject(new Error('Canvas is unavailable in this browser.'))
            return
          }
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, w, h)
          ctx.drawImage(img, 0, 0, w, h)
          // Escalating quality steps until the payload fits the budget.
          let quality = 0.8
          let dataUrl = canvas.toDataURL('image/jpeg', quality)
          while (dataUrl.length * 0.75 > MAX_ATTACHMENT_BYTES && quality > 0.35) {
            quality -= 0.15
            dataUrl = canvas.toDataURL('image/jpeg', quality)
          }
          if (dataUrl.length * 0.75 > MAX_ATTACHMENT_BYTES) {
            reject(new Error('The image could not be compressed small enough — try a smaller screenshot.'))
            return
          }
          resolve({ name: file.name, dataUrl, bytes: Math.round(dataUrl.length * 0.75) })
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Image processing failed.'))
        }
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

/** Approximate byte size of a data-URL payload. */
export function dataUrlBytes(dataUrl: string): number {
  return Math.round((dataUrl.length * 3) / 4)
}

// ============================================================================
// ★ SPEC UPDATE (onboarding flow) — PDF support.
//  • Payment proof (Step 3) accepts IMAGES (compressed as above) AND PDF
//    receipts (stored verbatim — a PDF cannot be re-encoded client-side).
//  • The prospectus PDF behind "Learn More" uses the same reader with a
//    larger budget. Data-URLs ride inside the shared fund state (Firebase
//    RTDB node / localStorage fallback), so the caps keep the payload safe.
// ============================================================================

/** Max stored size of a PDF payment proof (bytes, raw file before base64). */
export const MAX_PDF_PROOF_BYTES = 1 * 1024 * 1024
/** Max stored size of the prospectus PDF (bytes, raw file before base64). */
export const MAX_PROSPECTUS_BYTES = 2 * 1024 * 1024

/** True when the file is a PDF (by MIME type or .pdf extension). */
export function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
}

/**
 * Read a PDF File into a base64 data-URL, refusing files above `maxBytes`.
 * Shared by the payment-proof input and the prospectus upload.
 */
export function readPdfDataUrl(file: File, maxBytes: number): Promise<CompressedImage> {
  return new Promise((resolve, reject) => {
    if (!isPdfFile(file)) {
      reject(new Error('Please attach a PDF file.'))
      return
    }
    if (file.size > maxBytes) {
      reject(new Error(`The PDF is too large — attach a file under ${Math.round(maxBytes / (1024 * 1024))} MB.`))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read the file.'))
    reader.onload = () => {
      const dataUrl = String(reader.result)
      if (!dataUrl.startsWith('data:application/pdf')) {
        reject(new Error('That file did not decode as a PDF — try exporting it again.'))
        return
      }
      resolve({ name: file.name, dataUrl, bytes: file.size })
    }
    reader.readAsDataURL(file)
  })
}

/**
 * Payment-proof reader for onboarding Step 3: images go through the
 * compressor, PDFs through the verbatim reader. Anything else is rejected.
 */
export function compressProofFile(file: File): Promise<CompressedImage> {
  if (isPdfFile(file)) return readPdfDataUrl(file, MAX_PDF_PROOF_BYTES)
  return compressImageFile(file)
}
