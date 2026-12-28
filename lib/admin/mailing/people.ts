import 'server-only'

/**
 * Komu smí odejít e-mail z vln (R-216). Jeden e-mail = jeden člověk, i když je
 * ve více sekcích. Konstantní SQL bez vstupu, skládá se do dotazů ve `store.ts`
 * a `send.ts`; pravidla tak platí stejně pro náhled, spuštění i odeslání.
 *
 * `blocked`: odhlášení a ruční zákaz, odmítnutí v hovoru s AI asistentem nebo
 * v cold callingu, odhlášení z newsletteru a adresa, ze které se náš e-mail
 * natrvalo vrátil nebo ho člověk označil jako spam.
 *
 * `permitted` (R-220): platný souhlas nebo výjimka pro klienty. Bez řádku tady
 * nikdo nic nedostane, ať je ve kterékoli skupině. Skupiny `souhlas` a `klienti`
 * berou i lidi, kteří v Hovorech ani u AI asistenta nejsou.
 *
 * Odběratelé newsletteru z webu tu skupinu nemají: těm píše Ecomail (R-215, R-217),
 * jinak by jim chodilo totéž dvakrát.
 */
export const PEOPLE_CTE = `
  src AS (
    SELECT lower(btrim(o.email)) AS email, o.company_name AS company, o.demo_url, 'ukazka' AS segment, 1 AS prio
      FROM outreach_leads o
     WHERE o.demo_url IS NOT NULL OR o.status IN ('accepted', 'email_sent', 'demo_viewed')
    UNION ALL
    SELECT lower(btrim(l.email)), l.company_name, NULL, 'hovory_' || l.lead_status, 2 FROM client_leads l
    UNION ALL
    SELECT c.email, (SELECT k.company FROM contacts k WHERE lower(k.email) = c.email AND k.merged_into IS NULL LIMIT 1), NULL,
           CASE c.basis WHEN 'client' THEN 'klienti' ELSE 'souhlas' END, 3
      FROM mailing_consents c WHERE c.revoked_at IS NULL
  ),
  permitted AS (
    SELECT email, id, basis, source, given_at FROM mailing_consents WHERE revoked_at IS NULL
  ),
  people AS (
    SELECT email,
           (array_agg(nullif(btrim(company), '') ORDER BY prio) FILTER (WHERE nullif(btrim(company), '') IS NOT NULL))[1] AS company,
           (array_agg(demo_url) FILTER (WHERE demo_url IS NOT NULL))[1] AS demo_url,
           array_agg(DISTINCT segment) AS segments,
           (array_agg(segment ORDER BY prio))[1] AS main_segment
      FROM src
     WHERE email ~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$' AND char_length(email) <= 254
     GROUP BY email
  ),
  blocked AS (
    SELECT email, (array_agg(reason ORDER BY prio))[1] AS reason FROM (
      SELECT email, reason, 1 AS prio FROM mailing_optouts
      UNION ALL SELECT email, 'unsubscribed', 1 FROM newsletter_subscribers WHERE unsubscribed_at IS NOT NULL
      UNION ALL SELECT lower(btrim(email)), 'refused', 2 FROM outreach_leads WHERE do_not_call OR status IN ('declined', 'do_not_call')
      UNION ALL SELECT lower(btrim(email)), 'refused', 2 FROM cold_leads WHERE status IN ('do_not_call', 'not_interested')
      UNION ALL SELECT m.email, 'undelivered', 3 FROM mailing_messages m JOIN email_deliveries d ON d.provider_id = m.provider_id
                 WHERE d.status IN ('complained', 'suppressed') OR (d.status = 'bounced' AND d.bounce_type IS DISTINCT FROM 'Transient')
    ) b WHERE email IS NOT NULL GROUP BY email
  )`
