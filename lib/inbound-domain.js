// Account-level Resend events must be filtered before any CRM access.
export function isPersonalInbound(value) {
  if (!Array.isArray(value) || value.length !== 1 || typeof value[0] !== 'string') return false
  const a = value[0].trim().toLowerCase()
  if (!/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9.-]+$/.test(a)) return false
  return a === 'contact@drenaekeip.resend.app' || a.endsWith('@nickhoevenaars.nl')
}
