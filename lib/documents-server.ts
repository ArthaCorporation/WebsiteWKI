import path from 'path'

export function resolveSafeDocumentPath(baseDir: string, slug: string[]): string | null {
  if (!Array.isArray(slug) || slug.length === 0) {
    return null
  }

  if (slug.some((segment) => !segment || segment.includes('\0'))) {
    return null
  }

  const normalizedBase = path.resolve(baseDir)
  const filePath = path.resolve(normalizedBase, ...slug)

  if (!filePath.startsWith(normalizedBase + path.sep) || !filePath.toLowerCase().endsWith('.pdf')) {
    return null
  }

  return filePath
}
