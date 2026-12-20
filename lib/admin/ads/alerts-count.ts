import { q, type AdminQuery } from '@/lib/admin/db'

/**
 * Odznak Reklam v menu (R-205, plán 5): otevřená upozornění aktivních účtů
 * a k tomu účty mimo ukázku, které se přes 26 hodin nesynchronizovaly (to
 * upozornění se neukládá, synchronizace, která neběží, ho nemá kdo zapsat).
 * Samostatný soubor bez `server-only` závislostí, menu ho volá na každé stránce.
 */
export const ADS_STALE_HOURS = 26

export const adsAlertsCountQuery = (): AdminQuery => q`
  SELECT (
    (SELECT count(*) FROM ads_alerts al JOIN ads_accounts a ON a.id = al.account_id WHERE a.active AND al.status = 'open')
    + (SELECT count(*) FROM ads_accounts a
       WHERE a.active AND NOT a.is_demo AND a.last_synced_at IS NOT NULL
         AND a.last_synced_at < now() - make_interval(hours => ${ADS_STALE_HOURS})
         AND NOT EXISTS (SELECT 1 FROM ads_alerts al WHERE al.account_id = a.id AND al.rule = 'sync' AND al.status = 'open')
         AND NOT coalesce((SELECT (s.ads_settings -> 'disabledAlerts') ? 'sync' FROM admin_settings s LIMIT 1), false))
  )::int AS count`
