import { StatTile } from './stat-tile'
import { percent, type WaveStats } from '@/lib/admin/mailing/model'
import { formatMoney } from '@/lib/money-currency'

/** Cesta od odeslání po peníze. Podíly jsou vždy z odeslaných. */
export function StatsGrid({ stats: s }: { stats: WaveStats }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <StatTile label="Odesláno" value={s.sent} hint={`doručeno ${percent(s.delivered, s.sent)}`} />
      <StatTile label="Klikli na odkaz" value={percent(s.clicked, s.sent)} hint={`${s.clicked} lidí`} />
      <StatTile label="Odpověděli" value={percent(s.replied, s.sent)} hint={`${s.replied} lidí`} />
      <StatTile label="Odhlásili se" value={percent(s.unsubscribed, s.sent)} hint={`${s.unsubscribed} lidí`} />
      <StatTile label="Domluvené schůzky" value={s.meetings} hint="do 30 dní od e-mailu" />
      <StatTile label="Noví klienti" value={s.clients} hint="do 90 dní od e-mailu" />
      <StatTile label="Tržby z nich" value={formatMoney(s.revenue)} hint="cena zakázek" />
      <StatTile label="Nedorazilo" value={s.undelivered} hint={s.complained > 0 ? `spam: ${s.complained}` : 'vrácené adresy'} />
    </div>
  )
}
