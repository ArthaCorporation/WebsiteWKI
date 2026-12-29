'use client'

import { useState } from 'react'
import PdfViewerModal from '@/components/PdfViewerModal'

type PdfViewerButtonProps = {
  src: string
  title: string
  label?: string
  className?: string
}

export default function PdfViewerButton({
  src,
  title,
  label = 'Buka PDF',
  className = 'inline-flex items-center justify-center rounded-lg bg-[#0B5E8E] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#095177]',
}: PdfViewerButtonProps) {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={className}
      >
        {label}
      </button>
      <PdfViewerModal
        src={src}
        title={title}
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
      />
    </>
  )
}
