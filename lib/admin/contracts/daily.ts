import 'server-only'
import { applyContractStatusByDate } from './lifecycle'
import { remindObligations } from './obligations'

/**
 * Denní údržba smluv (R-205) v cronu `send-reminders`: stav podle data
 * (SM05) a připomínky povinností (SM06, klientovi e-mailem SM07). Bez migrace 190 nic.
 */
export async function runDailyContracts(now: Date = new Date()): Promise<{ activated: number; ended: number; reminded: number; clientReminded: number }> {
  const status = await applyContractStatusByDate(now)
  const { reminded, clientReminded } = await remindObligations(now)
  return { ...status, reminded, clientReminded }
}
