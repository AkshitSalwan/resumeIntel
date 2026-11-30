import { DOMMatrix } from '@napi-rs/canvas'

export type PdfjsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs')

export async function loadPdfjs(): Promise<PdfjsModule> {
  if (typeof globalThis.DOMMatrix === 'undefined') {
    Object.defineProperty(globalThis, 'DOMMatrix', {
      configurable: true,
      writable: true,
      value: DOMMatrix,
    })
  }

  return import('pdfjs-dist/legacy/build/pdf.mjs')
}
