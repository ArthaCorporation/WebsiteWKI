import { NextResponse } from 'next/server'
import path from 'path'
import { readFile } from 'fs/promises'
import { PDF_VIEWER_HEADER_NAME, PDF_VIEWER_HEADER_VALUE } from '@/lib/documents'
import { resolveSafeDocumentPath } from '@/lib/documents-server'

export const runtime = 'nodejs'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string[] }> }
) {
  if (request.headers.get(PDF_VIEWER_HEADER_NAME) !== PDF_VIEWER_HEADER_VALUE) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { slug } = await params
  const baseDir = path.resolve(process.cwd(), 'documents')
  const filePath = resolveSafeDocumentPath(baseDir, slug)

  if (!filePath) {
    return NextResponse.json({ error: 'Invalid file path' }, { status: 400 })
  }

  try {
    const fileBuffer = await readFile(filePath)
    return new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch {
    return NextResponse.json({ error: 'File not found' }, { status: 404 })
  }
}
