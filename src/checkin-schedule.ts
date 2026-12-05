/**
 * 每日自动签到的时间设置（纯函数，便于单测）。
 *
 * ## 为什么单独抽出来
 *
 * 「几点执行」必须由**用户配置**，而不是写死在 cron 表达式里：
 * 账户 Free 计划只允许 1 条 cron（本项目用 `*\/5 * * * *`，见 wrangler.jsonc），
 * 具体时点在 Worker 内按 UTC+8 判断。把判断写成纯函数后，
 * 「跨时区/边界分钟」这类最容易写错的地方可以用单测锁死。
 *
 * ⚠️ 时间口径固定 **UTC+8**（与项目其它签到逻辑一致，不依赖本机时区）。
 */

export interface CheckinSchedule {
  /** 是否启用每日自动签到。 */
  enabled: boolean
  /** UTC+8 小时（0–23）。 */
  hour: number
  /** UTC+8 分钟（0–59，实际按 5 分钟粒度取整）。 */
  minute: number
}

/**
 * 默认值：**开启**，每天 09:00（UTC+8）。
 *
 * 用户明确要「不用点按钮、每天自动签到」，故默认开启；可在面板「配置」里改时间或关掉。
 */
export const DEFAULT_CHECKIN_SCHEDULE: CheckinSchedule = {
  enabled: true,
  hour: 9,
  minute: 0,
}

/** 把任意输入收敛成合法设置（缺失/越界都回落到默认值，绝不抛）。 */
export function normalizeCheckinSchedule(input: unknown): CheckinSchedule {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ...DEFAULT_CHECKIN_SCHEDULE }
  }
  const raw = input as Record<string, unknown>
  const enabled = typeof raw['enabled'] === 'boolean' ? raw['enabled'] : DEFAULT_CHECKIN_SCHEDULE.enabled
  const hourRaw = typeof raw['hour'] === 'number' && Number.isFinite(raw['hour'])
    ? Math.trunc(raw['hour'])
    : DEFAULT_CHECKIN_SCHEDULE.hour
  const minuteRaw = typeof raw['minute'] === 'number' && Number.isFinite(raw['minute'])
    ? Math.trunc(raw['minute'])
    : DEFAULT_CHECKIN_SCHEDULE.minute
  const hour = Math.min(23, Math.max(0, hourRaw))
  // 只支持 5 分钟粒度（cron 每 5 分钟一次），向下取整到 5 的倍数。
  const minute = Math.min(55, Math.max(0, minuteRaw - (minuteRaw % 5)))
  return { enabled, hour, minute }
}

/**
 * 判断「现在是否该跑自动签到」。
 *
 * cron 每 5 分钟一次，故用 `[minute, minute+5)` 的窗口：即使某次 cron 被延迟
 * 几分钟，也仍会落在窗口内补跑；同一窗口只会有一个 tick（5 分钟步长）。
 */
export function shouldRunCheckin(schedule: CheckinSchedule, now: number): boolean {
  if (!schedule.enabled) return false
  const CST_OFFSET = 8 * 60 * 60 * 1000
  const local = new Date(now + CST_OFFSET)
  const hour = local.getUTCHours()
  const minute = local.getUTCMinutes()
  return hour === schedule.hour && minute >= schedule.minute && minute < schedule.minute + 5
}

/** 把设置格式化成面板展示的 `HH:MM`（UTC+8）。 */
export function formatCheckinSchedule(schedule: CheckinSchedule): string {
  const hh = String(schedule.hour).padStart(2, '0')
  const mm = String(schedule.minute).padStart(2, '0')
  return `${hh}:${mm}`
}
