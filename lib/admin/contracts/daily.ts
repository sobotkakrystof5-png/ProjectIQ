import 'server-only'
import { applyContractStatusByDate } from './lifecycle'

/**
 * Denní údržba smluv (R-205) v cronu `send-reminders`: stav podle data
 * (SM05) a připomínky povinností (SM06). Bez migrace 190 nic.
 */
export async function runDailyContracts(now: Date = new Date()): Promise<{ activated: number; ended: number }> {
  return applyContractStatusByDate(now)
}
