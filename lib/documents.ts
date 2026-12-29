export const PDF_VIEWER_HEADER_NAME = 'WKI-pdf-viewer'
export const PDF_VIEWER_HEADER_VALUE = '1'

export function getDocumentApiUrl(relativePath: string): string {
  const segments = relativePath
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))

  return `/api/documents/${segments.join('/')}`
}
