import QRCode from 'qrcode'

/** Build a scan-friendly deep link that pre-fills the employee clock token. */
export function buildClockQrPayload(
  rawToken: string,
  origin: string = typeof window !== 'undefined' ? window.location.origin : '',
): string {
  const url = new URL('/app', origin || 'http://localhost')
  url.searchParams.set('token', rawToken.trim())
  return url.toString()
}

/** High-contrast QR data URL sized for old-phone kiosk screens. */
export async function renderQrDataUrl(
  payload: string,
  size = 640,
): Promise<string> {
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: size,
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  })
}

/**
 * Remint this many ms before expiry so scanners never hit a dead token.
 * Clamps to a sensible lead for short and long TTLs.
 */
export function rotationLeadMs(ttlSeconds: number): number {
  const ttlMs = Math.max(30, ttlSeconds) * 1000
  return Math.min(20_000, Math.max(5_000, Math.floor(ttlMs * 0.12)))
}
