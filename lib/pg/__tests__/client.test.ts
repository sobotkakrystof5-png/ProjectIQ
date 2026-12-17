import { describe, expect, it } from 'vitest'
import { poolConfig } from '../client'
import { SUPABASE_ROOT_CA } from '../ca'

// R-200: databáze běží v Supabase přes pooler; certifikát se ověřuje vždy.

describe('poolConfig', () => {
  it('Supabase: ověřuje certifikát proti CA Supabase a sslmode z adresy zahodí', () => {
    const c = poolConfig('postgresql://admin_app.abc:heslo@aws-1-eu-central-1.pooler.supabase.com:6543/postgres?sslmode=require', '')
    expect(c.ssl).toEqual({ rejectUnauthorized: true, ca: SUPABASE_ROOT_CA })
    expect(c.connectionString).not.toContain('sslmode')
    expect(c.max).toBeLessThanOrEqual(3)
  })

  it('jiný host (Neon během přechodu) ověřuje systémovými CA', () => {
    const c = poolConfig('postgresql://u:p@ep-x.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require', '')
    expect(c.ssl).toEqual({ rejectUnauthorized: true })
    expect(c.connectionString).not.toContain('channel_binding')
  })

  it('DATABASE_CA_CERT přebije vestavěnou CA (\\n v proměnné se převede na nový řádek)', () => {
    const c = poolConfig('postgresql://u:p@db.abc.supabase.co:5432/postgres', 'A\\nB')
    expect(c.ssl).toEqual({ rejectUnauthorized: true, ca: 'A\nB' })
  })

  it('localhost bez TLS', () => {
    expect(poolConfig('postgresql://u:p@localhost:5432/db', '').ssl).toBe(false)
  })

  it('vestavěná CA je kořenový certifikát Supabase', () => {
    expect(SUPABASE_ROOT_CA).toMatch(/^-----BEGIN CERTIFICATE-----\n[\s\S]+\n-----END CERTIFICATE-----\n$/)
  })
})
