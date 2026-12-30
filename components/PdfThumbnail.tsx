'use client'

import { useEffect, useState } from 'react'
import { PDF_VIEWER_HEADER_NAME, PDF_VIEWER_HEADER_VALUE } from '@/lib/documents'

type PdfThumbnailProps = {
  src: string
  title: string
}

type PdfLoadingTask = {
  promise: Promise<{
    getPage: (n: number) => Promise<{
      getViewport: (o: { scale: number }) => { width: number; height: number }
      render: (p: {
        canvasContext: CanvasRenderingContext2D
        canvas: HTMLCanvasElement
        viewport: { width: number; height: number }
      }) => { promise: Promise<void> }
    }>
  }>
  destroy: () => Promise<void>
}

export default function PdfThumbnail({ src, title }: PdfThumbnailProps) {
  const [imageSrc, setImageSrc] = useState<string | null>(null)
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    const renderThumbnail = async () => {
      let loadingTask: PdfLoadingTask | null = null

      try {
        const response = await fetch(src, {
          headers: {
            [PDF_VIEWER_HEADER_NAME]: PDF_VIEWER_HEADER_VALUE,
          },
          cache: 'no-store',
          signal: controller.signal,
        })

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const buffer = await response.arrayBuffer()
        if (cancelled) return

        const { GlobalWorkerOptions, getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')

        GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).toString()

        loadingTask = getDocument({ data: new Uint8Array(buffer) }) as unknown as PdfLoadingTask

        const pdf = await loadingTask.promise
        const page = await pdf.getPage(1)
        const viewport = page.getViewport({ scale: 1.4 })
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d')

        if (!context) {
          throw new Error('Canvas context unavailable')
        }

        canvas.width = viewport.width
        canvas.height = viewport.height

        await page.render({ canvasContext: context, canvas, viewport }).promise

        if (!cancelled) {
          setImageSrc(canvas.toDataURL('image/jpeg', 0.82))
        }
      } catch (err) {
        if (!cancelled && !(err instanceof DOMException && err.name === 'AbortError')) {
          setHasError(true)
        }
      } finally {
        if (loadingTask && typeof loadingTask.destroy === 'function') {
          try {
            await loadingTask.destroy()
          } catch {
            // Ignore cleanup errors on unmount
          }
        }
      }
    }

    void renderThumbnail()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [src])

  if (hasError) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-white to-gray-200 text-center text-sm text-gray-500">
        <div className="space-y-3 px-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-sm">
            <span className="text-lg font-bold text-gray-400">PDF</span>
          </div>
          <p className="font-medium text-gray-600">Pratinjau {title} tidak tersedia</p>
        </div>
      </div>
    )
  }

  return (
    <div
      className="absolute inset-0 overflow-hidden bg-white select-none"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      {imageSrc ? (
        <img
          src={imageSrc}
          alt={`Pratinjau ${title}`}
          draggable={false}
          className="h-full w-full object-cover object-top pointer-events-none select-none"
          loading="lazy"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-white to-gray-200 text-gray-400">
          <div className="space-y-3 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-sm">
              <span className="text-lg font-bold text-gray-300">PDF</span>
            </div>
            <p className="text-xs font-medium uppercase tracking-[0.2em]">Memuat pratinjau</p>
          </div>
        </div>
      )}
    </div>
  )
}
