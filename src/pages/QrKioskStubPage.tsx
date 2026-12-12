import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { listActiveSites, mintQrToken } from '../lib/clock'
import { formatChicagoDateTime } from '../lib/time'
import {
  DEFAULT_QR_TTL_SECONDS,
  type MintQrResult,
  type Site,
} from '../types/database'

/**
 * Phase 2: admin can mint/rotate a short-TTL token for testing.
 * Phase 3: fullscreen rotating QR display for the entrance phone.
 */
export function QrKioskStubPage() {
  const [sites, setSites] = useState<Site[]>([])
  const [sitesError, setSitesError] = useState<string | null>(null)
  const [siteId, setSiteId] = useState('')
  const [ttlSeconds, setTtlSeconds] = useState(DEFAULT_QR_TTL_SECONDS)
  const [minting, setMinting] = useState(false)
  const [mintError, setMintError] = useState<string | null>(null)
  const [minted, setMinted] = useState<MintQrResult | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void listActiveSites().then(({ data, error }) => {
      setSites(data)
      setSitesError(error)
      setSiteId((prev) => prev || data[0]?.id || '')
    })
  }, [])

  async function onMint(e: FormEvent) {
    e.preventDefault()
    setMintError(null)
    setCopied(false)
    if (!siteId) {
      setMintError('Select a site.')
      return
    }
    setMinting(true)
    const { data, error } = await mintQrToken(siteId, ttlSeconds)
    setMinting(false)
    if (error) {
      setMintError(error)
      setMinted(null)
      return
    }
    setMinted(data)
  }

  async function copyToken() {
    if (!minted?.raw_token) return
    try {
      await navigator.clipboard.writeText(minted.raw_token)
      setCopied(true)
    } catch {
      setCopied(false)
      setMintError('Could not copy — select the token and copy manually.')
    }
  }

  return (
    <AppShell title="QR kiosk" roleLabel="Admin · kiosk">
      <section className="panel panel-kiosk">
        <h2>Entrance phone kiosk</h2>
        <p>
          Fullscreen auto-rotating QR display is Phase 3. For Phase 2 testing,
          mint a short-TTL token below and paste it into the employee clock
          screen.
        </p>
        <div className="kiosk-placeholder" aria-hidden="true">
          QR
        </div>
        <p className="muted">
          Return to <Link to="/admin">admin home</Link>.
        </p>
      </section>

      <section className="panel panel-spaced">
        <h2>Mint / rotate token</h2>
        <p className="muted">
          Creates a new hashed token for the site and expires any still-valid
          tokens for that site. The raw secret is shown once — it is never
          stored in plaintext.
        </p>

        {sitesError && (
          <p className="banner banner-error" role="alert">
            {sitesError}
          </p>
        )}

        <form className="stack" onSubmit={(e) => void onMint(e)}>
          <label>
            Site
            <select
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
              disabled={minting || sites.length === 0}
              required
            >
              {sites.length === 0 && <option value="">No active sites</option>}
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            TTL (seconds)
            <input
              type="number"
              min={30}
              max={3600}
              step={30}
              value={ttlSeconds}
              onChange={(e) => setTtlSeconds(Number(e.target.value) || DEFAULT_QR_TTL_SECONDS)}
              disabled={minting}
            />
          </label>

          <button type="submit" className="btn-primary" disabled={minting || !siteId}>
            {minting ? 'Minting…' : 'Mint / rotate token'}
          </button>
        </form>

        {mintError && (
          <p className="banner banner-error" role="alert">
            {mintError}
          </p>
        )}

        {minted && (
          <div className="token-reveal" role="status">
            <p className="success-label">Token ready · {minted.site_name}</p>
            <p className="muted">
              Valid until {formatChicagoDateTime(minted.valid_to)} (
              {minted.ttl_seconds}s TTL)
            </p>
            <code className="token-value">{minted.raw_token}</code>
            <div className="btn-row">
              <button type="button" className="btn-secondary" onClick={() => void copyToken()}>
                {copied ? 'Copied' : 'Copy token'}
              </button>
            </div>
            <p className="muted">
              Sign in as an employee on <code>/app</code> and paste this token.
              Camera QR rendering arrives with the Phase 3 kiosk.
            </p>
          </div>
        )}
      </section>
    </AppShell>
  )
}
