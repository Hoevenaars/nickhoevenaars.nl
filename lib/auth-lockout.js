import {
  LOCKOUT_DURATION_MS,
  LOCKOUT_THRESHOLD,
  LOCKOUT_WINDOW_MS
} from './auth-constants.js'

export function windowStart(now = Date.now()) {
  return new Date(now - LOCKOUT_WINDOW_MS).toISOString()
}

export function lockoutUntil(now = Date.now()) {
  return new Date(now + LOCKOUT_DURATION_MS).toISOString()
}

export function isLocked(lockout, now = Date.now()) {
  if (!lockout || lockout.lifted_at) return false
  const until = Date.parse(lockout.locked_until)
  return Number.isFinite(until) && until > now
}

export function failuresInWindow(attempts, { ip, now = Date.now(), sinceSuccessAt = null } = {}) {
  const start = now - LOCKOUT_WINDOW_MS
  const successAt = sinceSuccessAt ? Date.parse(sinceSuccessAt) : 0
  return (attempts || []).filter((row) => {
    if (row.ip !== ip || row.success) return false
    const at = Date.parse(row.created_at)
    if (!Number.isFinite(at) || at < start || at > now) return false
    if (successAt && at <= successAt) return false
    return true
  })
}

export function shouldLock(failureCount) {
  return Number(failureCount) >= LOCKOUT_THRESHOLD
}

export function formatAmsterdam(iso) {
  const date = new Date(iso)
  const dateFmt = new Intl.DateTimeFormat('nl-NL', {
    timeZone: 'Europe/Amsterdam',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
  const timeFmt = new Intl.DateTimeFormat('nl-NL', {
    timeZone: 'Europe/Amsterdam',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })
  return {
    date: dateFmt.format(date),
    time: timeFmt.format(date)
  }
}

export function lockoutEmail({ projectName, ip, lockedAt, lockedUntil }) {
  const start = formatAmsterdam(lockedAt)
  const end = formatAmsterdam(lockedUntil)
  const subject = `Beveiliging: login geblokkeerd op ${projectName}`
  const text = [
    `Project: ${projectName}`,
    `Datum: ${start.date}`,
    `Tijd: ${start.time} (Europe/Amsterdam)`,
    `IP-adres: ${ip}`,
    `Blokkade tot: ${end.date} ${end.time} (Europe/Amsterdam)`,
    '',
    'Er waren 3 mislukte admin-loginpogingen binnen 15 minuten vanaf dit IP-adres.',
    'Alleen dit IP-adres is tijdelijk geblokkeerd. Het admin-account zelf is niet vergrendeld.',
    'Herstel: wacht tot de blokkade afloopt, of volg docs/admin-auth-recovery.md.'
  ].join('\n')
  return { subject, text }
}
