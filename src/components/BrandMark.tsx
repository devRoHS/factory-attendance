import triangleMarkUrl from '../assets/hyundai-triangle-mark.png'
import wordmarkUrl from '../assets/hyundai-movex-ci.png'

type BrandMarkProps = {
  /** Icon-only triangle mark vs full HYUNDAI MOVEX wordmark. */
  variant?: 'mark' | 'wordmark'
  className?: string
}

/** Official MOVEX geometric mark / CI wordmark (not a lightning bolt). */
export function BrandMark({ variant = 'mark', className }: BrandMarkProps) {
  if (variant === 'wordmark') {
    return (
      <img
        src={wordmarkUrl}
        alt="HYUNDAI MOVEX"
        className={['brand-wordmark', className].filter(Boolean).join(' ')}
        decoding="async"
      />
    )
  }

  return (
    <img
      src={triangleMarkUrl}
      alt=""
      aria-hidden="true"
      className={['brand-mark', className].filter(Boolean).join(' ')}
      decoding="async"
    />
  )
}
