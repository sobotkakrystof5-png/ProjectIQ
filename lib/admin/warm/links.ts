export const WARM_PATH = '/dashboard/warm-calls'
/** Člověk ve Warm Calls: výpis s otevřeným panelem. */
export const warmPersonHref = (id: string) => `${WARM_PATH}?clovek=${id}`
/** Volací režim s tímhle člověkem na řadě. */
export const warmCallHref = (id: string) => `${WARM_PATH}?pohled=volat&clovek=${id}`
