'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PDF_VIEWER_HEADER_NAME, PDF_VIEWER_HEADER_VALUE } from '@/lib/documents'

type PdfViewport = {
  width: number
  height: number
}

type PdfRenderTask = {
  promise: Promise<void>
  cancel: () => void
}

type PdfPageProxy = {
  getViewport: (options: { scale: number }) => PdfViewport
  render: (params: {
    canvasContext: CanvasRenderingContext2D
    canvas: HTMLCanvasElement
    viewport: PdfViewport
  }) => PdfRenderTask
}

type PdfDocumentProxy = {
  numPages: number
  getPage: (pageNumber: number) => Promise<PdfPageProxy>
}

type PdfLoadingTask = {
  promise: Promise<PdfDocumentProxy>
  destroy: () => Promise<void>
}

type PdfViewerModalProps = {
  src: string
  title: string
  isOpen: boolean
  onClose: () => void
}

type PdfPageCanvasProps = {
  pdf: PdfDocumentProxy
  pageNumber: number
  zoom: number
  containerWidth: number
  scrollRoot: HTMLDivElement | null
  registerRef: (pageNumber: number, el: HTMLDivElement | null) => void
}

function safeDestroyTask(task: PdfLoadingTask | null) {
  if (!task || typeof task.destroy !== 'function') return
  try {
    void Promise.resolve(task.destroy()).catch(() => {
      // Ignore worker teardown errors during unmount
    })
  } catch {
    // Never let cleanup throw synchronously into React's error boundary
  }
}

function PdfPageCanvas({
  pdf,
  pageNumber,
  zoom,
  containerWidth,
  scrollRoot,
  registerRef,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isNearViewport, setIsNearViewport] = useState(pageNumber <= 2)
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null)
  const [rendered, setRendered] = useState(false)

  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      wrapperRef.current = el
      registerRef(pageNumber, el)
    },
    [pageNumber, registerRef]
  )

  useEffect(() => {
    const el = wrapperRef.current
    if (!el) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNearViewport(true)
        }
      },
      {
        root: scrollRoot,
        rootMargin: '500px 0px',
      }
    )

    observer.observe(el)
    return () => observer.disconnect()
  }, [scrollRoot])

  useEffect(() => {
    if (!isNearViewport) return

    let cancelled = false
    let renderTask: PdfRenderTask | null = null

    const renderPage = async () => {
      try {
        const page = await pdf.getPage(pageNumber)
        if (cancelled) return

        const baseViewport = page.getViewport({ scale: 1 })
        const targetWidth = Math.max(260, Math.min(containerWidth, 900))
        const fitScale = targetWidth / baseViewport.width
        const cssScale = fitScale * zoom
        const dpr = Math.min(window.devicePixelRatio || 1, 2)

        const cssViewport = page.getViewport({ scale: cssScale })
        const renderViewport = page.getViewport({ scale: cssScale * dpr })

        if (!cancelled) {
          setDimensions({
            width: Math.floor(cssViewport.width),
            height: Math.floor(cssViewport.height),
          })
        }

        const canvas = canvasRef.current
        if (!canvas || cancelled) return

        const context = canvas.getContext('2d')
        if (!context) return

        canvas.width = Math.floor(renderViewport.width)
        canvas.height = Math.floor(renderViewport.height)

        renderTask = page.render({
          canvasContext: context,
          canvas,
          viewport: renderViewport,
        })

        await renderTask.promise
        if (!cancelled) {
          setRendered(true)
        }
      } catch (err) {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'RenderingCancelledException') {
          return
        }
      }
    }

    void renderPage()

    return () => {
      cancelled = true
      if (renderTask) {
        try {
          renderTask.cancel()
        } catch {
          // Ignore cancel errors on unmount
        }
      }
    }
  }, [pdf, pageNumber, zoom, containerWidth, isNearViewport])

  const placeholderWidth = dimensions?.width ?? Math.max(260, Math.min(containerWidth, 900))
  const placeholderHeight = dimensions?.height ?? Math.round(placeholderWidth * 1.414)

  return (
    <div
      ref={setRefs}
      data-page-number={pageNumber}
      className="relative mx-auto bg-white shadow-lg rounded-sm overflow-hidden"
      style={{ width: placeholderWidth, height: placeholderHeight }}
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full pointer-events-none select-none"
        aria-label={`Halaman ${pageNumber}`}
      />
      {!rendered && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-100 text-gray-400 text-sm">
          Memuat halaman {pageNumber}...
        </div>
      )}
      {/* Transparent guard overlay prevents dragging or long-press saving the canvas */}
      <div
        className="absolute inset-0 z-10"
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      />
      <span className="pointer-events-none absolute bottom-2 right-3 z-20 rounded bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white">
        {pageNumber}
      </span>
    </div>
  )
}

const MIN_ZOOM = 0.6
const MAX_ZOOM = 2.0
const ZOOM_STEP = 0.2

export default function PdfViewerModal({ src, title, isOpen, onClose }: PdfViewerModalProps) {
  const [mounted, setMounted] = useState(false)
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null)
  const [numPages, setNumPages] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [containerWidth, setContainerWidth] = useState(820)
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null)

  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map())
  const onCloseRef = useRef(onClose)
  const pushedHistoryRef = useRef(false)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    setMounted(true)
  }, [])

  const registerPageRef = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageRefs.current.set(pageNumber, el)
    } else {
      pageRefs.current.delete(pageNumber)
    }
  }, [])

  // Handle browser/mobile Back button so pressing Back closes the modal cleanly
  useEffect(() => {
    if (!isOpen) return

    try {
      const currentState =
        window.history.state && typeof window.history.state === 'object' ? window.history.state : {}
      window.history.pushState({ ...currentState, __wkiPdfModal: true }, '')
      pushedHistoryRef.current = true
    } catch {
      pushedHistoryRef.current = false
    }

    const handlePopState = () => {
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false
        onCloseRef.current()
      }
    }

    window.addEventListener('popstate', handlePopState)

    return () => {
      window.removeEventListener('popstate', handlePopState)
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false
        try {
          if (window.history.state && window.history.state.__wkiPdfModal) {
            window.history.back()
          }
        } catch {
          // Ignore history cleanup errors
        }
      }
    }
  }, [isOpen])

  // Measure available width for responsive fit-to-width rendering
  useEffect(() => {
    if (!isOpen || !scrollRoot) return

    const updateWidth = () => {
      const padding = window.innerWidth < 640 ? 32 : 64
      setContainerWidth(Math.max(260, scrollRoot.clientWidth - padding))
    }

    updateWidth()
    window.addEventListener('resize', updateWidth)
    return () => window.removeEventListener('resize', updateWidth)
  }, [isOpen, scrollRoot])

  // Lock page scroll & block save/print shortcuts while open
  useEffect(() => {
    if (!isOpen) return

    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current()
        return
      }

      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u'].includes(e.key.toLowerCase())) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)

    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [isOpen])

  // Fetch protected PDF bytes and open with pdfjs-dist
  useEffect(() => {
    if (!isOpen) return

    let cancelled = false
    const controller = new AbortController()
    let loadingTask: PdfLoadingTask | null = null

    setLoading(true)
    setError(null)
    setPdfDoc(null)
    setNumPages(0)
    setCurrentPage(1)
    setZoom(1)

    const loadDocument = async () => {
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
        if (cancelled) {
          safeDestroyTask(loadingTask)
          return
        }

        setPdfDoc(pdf)
        setNumPages(pdf.numPages)
        setLoading(false)
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) {
          return
        }
        setError('Dokumen gagal dimuat. Silakan coba lagi.')
        setLoading(false)
      }
    }

    void loadDocument()

    return () => {
      cancelled = true
      controller.abort()
      safeDestroyTask(loadingTask)
    }
  }, [isOpen, src])

  // Track which page is currently most visible while scrolling
  useEffect(() => {
    if (!scrollRoot || numPages === 0) return

    const handleScroll = () => {
      const rootRect = scrollRoot.getBoundingClientRect()
      const rootCenter = rootRect.top + rootRect.height / 2
      let closestPage = 1
      let closestDistance = Number.POSITIVE_INFINITY

      pageRefs.current.forEach((el, pageNum) => {
        const rect = el.getBoundingClientRect()
        const center = rect.top + rect.height / 2
        const dist = Math.abs(center - rootCenter)
        if (dist < closestDistance) {
          closestDistance = dist
          closestPage = pageNum
        }
      })

      setCurrentPage(closestPage)
    }

    scrollRoot.addEventListener('scroll', handleScroll, { passive: true })
    return () => scrollRoot.removeEventListener('scroll', handleScroll)
  }, [scrollRoot, numPages])

  const jumpToPage = (targetPage: number) => {
    const clamped = Math.max(1, Math.min(numPages, targetPage))
    const el = pageRefs.current.get(clamped)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setCurrentPage(clamped)
    }
  }

  if (!mounted || !isOpen) return null

  return createPortal(
    <div
      data-pdf-viewer-protected="true"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      className="fixed inset-0 z-[100] flex flex-col bg-slate-950/90 backdrop-blur-sm select-none"
    >
      {/* Top Viewer Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B5E8E] px-4 py-3 text-white shadow-md sm:px-6">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold sm:text-base">{title}</h2>
          <span className="hidden sm:inline-flex shrink-0 items-center rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white/90">
            Hanya Lihat
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {numPages > 0 && (
            <div className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-xs sm:text-sm">
              <button
                type="button"
                onClick={() => jumpToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                aria-label="Halaman sebelumnya"
                className="rounded px-1.5 py-0.5 hover:bg-white/20 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                ‹
              </button>
              <span className="px-1 tabular-nums">
                {currentPage} / {numPages}
              </span>
              <button
                type="button"
                onClick={() => jumpToPage(currentPage + 1)}
                disabled={currentPage >= numPages}
                aria-label="Halaman berikutnya"
                className="rounded px-1.5 py-0.5 hover:bg-white/20 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                ›
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-xs sm:text-sm">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))))}
              disabled={zoom <= MIN_ZOOM}
              aria-label="Perkecil"
              className="rounded px-1.5 py-0.5 hover:bg-white/20 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Reset zoom"
              className="px-1.5 py-0.5 tabular-nums hover:bg-white/20 rounded"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))))}
              disabled={zoom >= MAX_ZOOM}
              aria-label="Perbesar"
              className="rounded px-1.5 py-0.5 hover:bg-white/20 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              +
            </button>
          </div>

          <button
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Tutup penampil dokumen"
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25 transition-colors sm:text-sm"
          >
            <span>Tutup</span>
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      </div>

      {/* Scrollable Canvas Stage */}
      <div
        ref={setScrollRoot}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onCloseRef.current()
          }
        }}
        className="flex-1 overflow-auto px-4 py-6 sm:px-8"
      >
        {loading && (
          <div className="flex h-full min-h-[300px] items-center justify-center text-white/80">
            <div className="text-center space-y-3">
              <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-white" />
              <p className="text-sm font-medium">Memuat dokumen...</p>
            </div>
          </div>
        )}

        {error && !loading && (
          <div className="flex h-full min-h-[300px] items-center justify-center">
            <div className="rounded-xl bg-white p-6 text-center shadow-xl max-w-sm">
              <p className="text-sm font-medium text-gray-800 mb-4">{error}</p>
              <button
                type="button"
                onClick={() => onCloseRef.current()}
                className="rounded-lg bg-[#0B5E8E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#095177]"
              >
                Tutup
              </button>
            </div>
          </div>
        )}

        {pdfDoc && !loading && !error && (
          <div className="space-y-6 pb-8">
            {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNumber) => (
              <PdfPageCanvas
                key={pageNumber}
                pdf={pdfDoc}
                pageNumber={pageNumber}
                zoom={zoom}
                containerWidth={containerWidth}
                scrollRoot={scrollRoot}
                registerRef={registerPageRef}
              />
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
