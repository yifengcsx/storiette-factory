import type { Clock } from '@core/contracts/ports'

/** 系统时钟：持久化时间一律取 `now().toISOString()`（ISO 8601 UTC）。 */
export const systemClock: Clock = {
  now: () => new Date(),
}
