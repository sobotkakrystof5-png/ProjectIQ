import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { createNotification } from '@/lib/notifications'

// Klientovi nikdo neodpověděl do 24 hodin (R-214, TM03). Jen zakázky s člověkem
// z týmu: u ostatních dostává Kryštof zvonek u každé zprávy klienta. Klíč je
// první zpráva klienta bez odpovědi; zvonek k ní přijde jednou (zábor ve stavu
// vlákna strany `admin`, sloupec z migrace 197). Starší než 7 dní se nehlídá,
// ať se po nasazení neozvou staré zapomenuté zakázky. Odpověď = jakákoli zpráva
// Kryštofa nebo člověka z týmu.

const CANDIDATES_SQL = `
  SELECT pp.id::text AS project_id, pp.client_id::text, pp.name, c.name AS client_name,
         COALESCE(NULLIF(btrim(tm.chat_name), ''), tm.name) AS member_name,
         u.first_unanswered
  FROM portal.projects pp
  JOIN projects p ON p.id = pp.id AND p.team_member_id IS NOT NULL
  JOIN team.members tm ON tm.id = p.team_member_id
  JOIN portal.clients c ON c.id = pp.client_id
  CROSS JOIN LATERAL (
    SELECT min(m.created_at) AS first_unanswered FROM portal.messages m
    WHERE m.project_id = pp.id AND m.author = 'client'
      AND m.created_at > COALESCE(
        (SELECT max(x.created_at) FROM portal.messages x WHERE x.project_id = pp.id AND x.author <> 'client'),
        '-infinity'::timestamptz)
  ) u
  LEFT JOIN portal.thread_state ts ON ts.project_id = pp.id AND ts.side = 'admin'
  WHERE u.first_unanswered IS NOT NULL
    AND u.first_unanswered < now() - interval '24 hours'
    AND u.first_unanswered > now() - interval '7 days'
    AND ts.unanswered_notified_for IS DISTINCT FROM u.first_unanswered
  ORDER BY u.first_unanswered
  LIMIT 20
`

function missing(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703' || code === '3F000'
}

/** Vrací počet poslaných zvonků. Bez migrace 195/197 nic. */
export async function warnUnansweredClients(deps: { notify?: typeof createNotification } = {}): Promise<number> {
  let rows: Record<string, unknown>[]
  try {
    rows = await adminDb.batch([{ text: CANDIDATES_SQL, params: [] }]).then((r) => r[0])
  } catch (err) {
    if (missing(err)) return 0
    throw err
  }
  let sent = 0
  for (const r of rows) {
    const projectId = String(r.project_id)
    const at = r.first_unanswered as string | Date
    // Zábor jedním příkazem: souběžný běh téhož klíče nic nevrátí.
    const claimed = await adminDb`
      INSERT INTO portal.thread_state AS t (project_id, client_id, side, unanswered_notified_for)
      VALUES (${projectId}, ${String(r.client_id)}, 'admin', ${at})
      ON CONFLICT (project_id, side) DO UPDATE SET unanswered_notified_for = EXCLUDED.unanswered_notified_for
      WHERE t.unanswered_notified_for IS DISTINCT FROM EXCLUDED.unanswered_notified_for
      RETURNING true AS ok
    `
    if (!claimed[0]?.ok) continue
    await (deps.notify ?? createNotification)({
      type: 'team_unanswered',
      title: `Klient čeká na odpověď přes 24 hodin — ${String(r.client_name)}`,
      body: `Zakázka ${String(r.name)}. Má ji na starost ${String(r.member_name)}.`,
      link: `/dashboard/zpravy/${projectId}`,
    })
    sent++
  }
  return sent
}
