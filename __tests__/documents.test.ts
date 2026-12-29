import path from 'path'
import { getDocumentApiUrl, PDF_VIEWER_HEADER_NAME, PDF_VIEWER_HEADER_VALUE } from '@/lib/documents'
import { resolveSafeDocumentPath } from '@/lib/documents-server'
import { GET } from '@/app/api/documents/[...slug]/route'

describe('getDocumentApiUrl', () => {
  it('encodes spaces and nested segments properly', () => {
    expect(getDocumentApiUrl('Sertifikat PHL PT WKI.pdf')).toBe(
      '/api/documents/Sertifikat%20PHL%20PT%20WKI.pdf'
    )
    expect(getDocumentApiUrl('kebijakan/SK FSC.pdf')).toBe(
      '/api/documents/kebijakan/SK%20FSC.pdf'
    )
  })
})

describe('resolveSafeDocumentPath', () => {
  const baseDir = path.resolve(process.cwd(), 'documents')

  it('resolves valid PDF paths inside documents/', () => {
    const resolved = resolveSafeDocumentPath(baseDir, ['kebijakan', 'SK FSC.pdf'])
    expect(resolved).toBe(path.resolve(baseDir, 'kebijakan', 'SK FSC.pdf'))
  })

  it('rejects path traversal and sibling prefix directories', () => {
    expect(resolveSafeDocumentPath(baseDir, ['..', '.env.local'])).toBeNull()
    expect(resolveSafeDocumentPath(baseDir, ['..', 'package.json'])).toBeNull()
    expect(resolveSafeDocumentPath(baseDir, ['..', 'documents-secret', 'file.pdf'])).toBeNull()
    expect(resolveSafeDocumentPath(baseDir, ['kebijakan', '..', '..', 'secret.pdf'])).toBeNull()
  })

  it('rejects non-PDF files, empty slugs, and null bytes', () => {
    expect(resolveSafeDocumentPath(baseDir, ['notes.txt'])).toBeNull()
    expect(resolveSafeDocumentPath(baseDir, [])).toBeNull()
    expect(resolveSafeDocumentPath(baseDir, ['bad\0.pdf'])).toBeNull()
  })
})

describe('GET /api/documents/[...slug]', () => {
  it('returns 403 when custom viewer header is missing', async () => {
    const req = new Request('http://localhost:3000/api/documents/Sertifikat%20PHL%20PT%20WKI.pdf')
    const res = await GET(req, { params: Promise.resolve({ slug: ['Sertifikat PHL PT WKI.pdf'] }) })
    expect(res.status).toBe(403)
  })

  it('returns 400 on path traversal even with valid header', async () => {
    const req = new Request('http://localhost:3000/api/documents/..%2F.env.local', {
      headers: { [PDF_VIEWER_HEADER_NAME]: PDF_VIEWER_HEADER_VALUE },
    })
    const res = await GET(req, { params: Promise.resolve({ slug: ['..', '.env.local'] }) })
    expect(res.status).toBe(400)
  })

  it('returns 404 when PDF does not exist', async () => {
    const req = new Request('http://localhost:3000/api/documents/missing.pdf', {
      headers: { [PDF_VIEWER_HEADER_NAME]: PDF_VIEWER_HEADER_VALUE },
    })
    const res = await GET(req, { params: Promise.resolve({ slug: ['missing.pdf'] }) })
    expect(res.status).toBe(404)
  })

  it('returns 200 with inline PDF headers for a valid document', async () => {
    const req = new Request('http://localhost:3000/api/documents/Sertifikat%20PHL%20PT%20WKI.pdf', {
      headers: { [PDF_VIEWER_HEADER_NAME]: PDF_VIEWER_HEADER_VALUE },
    })
    const res = await GET(req, { params: Promise.resolve({ slug: ['Sertifikat PHL PT WKI.pdf'] }) })
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/pdf')
    expect(res.headers.get('Content-Disposition')).toBe('inline')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    const bytes = await res.arrayBuffer()
    expect(bytes.byteLength).toBeGreaterThan(1000)
  })
})
