interface BrandProps {
  compact?: boolean
  href?: string
}

export function Brand({ compact = false, href = '#/registro' }: BrandProps) {
  return (
    <a className="brand" href={href} aria-label="LegalCode, inicio">
      <span className="brand__mark" aria-hidden="true">&lt;/&gt;</span>
      {compact ? null : <span>LegalCode</span>}
    </a>
  )
}
