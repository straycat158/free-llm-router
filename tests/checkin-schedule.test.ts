/**
 * 每日自动签到的**纯函数**与接线单测（零真实请求）。
 *
 * 锁住的点：
 * 1. 时间口径固定 **UTC+8**（Workers 恒 UTC，不能取本机时区）；
 * 2. 默认开启、每天 09:00；非法输入收敛不抛；
 * 3. 5 分钟窗口的边界（cron 每 5 分钟一次，必须恰好命中一次）；
 * 4. cron 配置与 `/admin/checkin/schedule` 端点、自动扫码与手动签到共用同一实现。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  DEFAULT_CHECKIN_SCHEDULE,
  formatCheckinSchedule,
  normalizeCheckinSchedule,
  shouldRunCheckin,
} from '../src/checkin-schedule.ts'

/** 造一个「UTC+8 的某天某时某分」对应的 epoch ms。 */
function cstAt(hour: number, minute: number, day = 1): number {
  return Date.UTC(2026, 0, day, hour - 8, minute, 0, 0)
}

test('默认：开启、每天 09:00（UTC+8）', () => {
  assert.deepEqual(normalizeCheckinSchedule(undefined), DEFAULT_CHECKIN_SCHEDULE)
  assert.equal(DEFAULT_CHECKIN_SCHEDULE.enabled, true)
  assert.equal(DEFAULT_CHECKIN_SCHEDULE.hour, 9)
  assert.equal(DEFAULT_CHECKIN_SCHEDULE.minute, 0)
})

test('非法输入收敛：小时夹到 0–23、分钟向下取到 5 的倍数、不抛', () => {
  assert.equal(normalizeCheckinSchedule({ hour: -3, minute: 0 }).hour, 0)
  assert.equal(normalizeCheckinSchedule({ hour: 99, minute: 0 }).hour, 23)
  assert.equal(normalizeCheckinSchedule({ hour: 8, minute: 37 }).minute, 35)
  assert.equal(normalizeCheckinSchedule({ hour: 8, minute: 58 }).minute, 55)
  assert.equal(normalizeCheckinSchedule({ hour: '8', minute: '30' }).hour, 9, '类型不对用默认值')
  assert.equal(normalizeCheckinSchedule(null).enabled, true)
  assert.equal(normalizeCheckinSchedule({ enabled: false }).enabled, false)
})

test('⚠️ 时区边界：09:00 UTC+8 命中，08:55 / 09:05 不命中', () => {
  const schedule = normalizeCheckinSchedule({ enabled: true, hour: 9, minute: 0 })
  assert.equal(shouldRunCheckin(schedule, cstAt(9, 0)), true)
  assert.equal(shouldRunCheckin(schedule, cstAt(9, 4)), true, '窗口 [0,5) 内补跑')
  assert.equal(shouldRunCheckin(schedule, cstAt(9, 5)), false, '5 分钟后不再跑')
  assert.equal(shouldRunCheckin(schedule, cstAt(8, 59)), false)
  assert.equal(shouldRunCheckin(schedule, cstAt(10, 0)), false)
})

test('⚠️ 分钟 55 的窗口不会溢出到下一小时', () => {
  const schedule = normalizeCheckinSchedule({ enabled: true, hour: 9, minute: 55 })
  assert.equal(shouldRunCheckin(schedule, cstAt(9, 55)), true)
  assert.equal(shouldRunCheckin(schedule, cstAt(10, 0)), false)
})

test('关闭时任何时间都不跑', () => {
  const schedule = normalizeCheckinSchedule({ enabled: false, hour: 9, minute: 0 })
  assert.equal(shouldRunCheckin(schedule, cstAt(9, 0)), false)
})

test('展示格式 HH:MM', () => {
  assert.equal(formatCheckinSchedule({ enabled: true, hour: 9, minute: 0 }), '09:00')
  assert.equal(formatCheckinSchedule({ enabled: true, hour: 21, minute: 5 }), '21:05')
})

test('⚠️ cron 必须每 5 分钟一次（分钟级时点）', () => {
  const cfg = readFileSync('wrangler.jsonc', 'utf8')
  assert.ok(/"crons":\s*\["\*\/5 \* \* \* \*"\]/.test(cfg),
    'wrangler 的 cron 必须是 */5 * * * *（1 条配额，支持分钟级时点）')
})

test('⚠️ 自动签到与手动签到必须共用同一个实现（避免判据分叉）', () => {
  const src = readFileSync('src/index.ts', 'utf8')
  assert.ok(src.includes("path === '/admin/checkin/schedule'"),
    '必须提供自动签到设置端点')
  // 手动一键签到
  assert.ok(/path === '\/admin\/checkin\/all'[\s\S]{0,200}runCheckinSweep/.test(src),
    '/admin/checkin/all 必须走 runCheckinSweep')
  // cron 自动签到
  assert.ok(/shouldRunCheckin\(schedule, now\)[\s\S]{0,400}runCheckinSweep/.test(src),
    'cron 自动签到必须走 runCheckinSweep')
  assert.ok(src.includes('skipCheckedToday: true'),
    '自动签到必须按 lastCheckinDay 做当日幂等')
  // 两个分片都要覆盖（global 的国际版账号不能漏）
  assert.ok(/for \(const realm of \['cn', 'global'\]\)/.test(src),
    '自动签到必须覆盖 cn / global 两个分片')
})
