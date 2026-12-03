interface BrandProps {
  compact?: boolean
  href?: string
}

export function Brand({ compact = false, href = '#/' }: BrandProps) {
  return (
    <a className="brand" href={href} aria-label="LegalCode, inicio">
      <img className="brand__mark" src="/brand/legalcode-icon.png" alt="" />
      {compact ? null : <span>LegalCode</span>}
    </a>
  )
}
