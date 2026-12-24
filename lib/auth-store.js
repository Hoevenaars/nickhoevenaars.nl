import { serviceClient } from './supabase.js'

export function createSupabaseAuthStore(sb = serviceClient()) {
  return {
    async liftExpiredLockouts(ip) {
      const { error } = await sb.rpc('nh_lift_expired_lockouts', { p_ip: ip })
      if (error) {
        const { error: updErr } = await sb
          .from('nh_auth_lockouts')
          .update({ lifted_at: new Date().toISOString() })
          .eq('ip', ip)
          .is('lifted_at', null)
          .lte('locked_until', new Date().toISOString())
        if (updErr) throw updErr
      }
    },

    async getActiveLockout(ip) {
      const { data, error } = await sb
        .from('nh_auth_lockouts')
        .select('*')
        .eq('ip', ip)
        .is('lifted_at', null)
        .gt('locked_until', new Date().toISOString())
        .order('locked_until', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return data || null
    },

    async lastSuccessAt(ip) {
      const { data, error } = await sb
        .from('nh_auth_attempts')
        .select('created_at')
        .eq('ip', ip)
        .eq('success', true)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return data?.created_at || null
    },

    async countRecentFailures(ip, sinceIso, successAt) {
      let query = sb
        .from('nh_auth_attempts')
        .select('id', { count: 'exact', head: true })
        .eq('ip', ip)
        .eq('success', false)
        .gte('created_at', sinceIso)
      if (successAt) query = query.gt('created_at', successAt)
      const { count, error } = await query
      if (error) throw error
      return count || 0
    },

    async recordAttempt(row) {
      const { data, error } = await sb.from('nh_auth_attempts').insert(row).select().single()
      if (error) throw error
      return data
    },

    async createLockout({ ip, locked_until }) {
      const { data, error } = await sb
        .from('nh_auth_lockouts')
        .insert({ ip, locked_until })
        .select()
        .single()
      if (error) {
        if (error.code === '23505') return this.getActiveLockout(ip)
        throw error
      }
      return data
    },

    async markLockoutEmail(id, { sent = false, errorMessage = null } = {}) {
      const patch = sent
        ? { email_sent_at: new Date().toISOString(), email_error: null }
        : { email_error: errorMessage, email_sent_at: null }
      const { error } = await sb.from('nh_auth_lockouts').update(patch).eq('id', id)
      if (error) throw error
    },

    async claimLockoutEmail(id) {
      const { data, error } = await sb
        .from('nh_auth_lockouts')
        .update({ email_sent_at: new Date().toISOString() })
        .eq('id', id)
        .is('email_sent_at', null)
        .select()
        .maybeSingle()
      if (error) throw error
      return Boolean(data)
    },

    async insertAudit(row) {
      const { error } = await sb.from('nh_auth_audit').insert(row)
      if (error) throw error
    },

    async createSession(row) {
      const { data, error } = await sb.from('nh_auth_sessions').insert(row).select().single()
      if (error) throw error
      return data
    },

    async getSessionByHash(tokenHash) {
      const { data, error } = await sb
        .from('nh_auth_sessions')
        .select('*')
        .eq('token_hash', tokenHash)
        .is('revoked_at', null)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle()
      if (error) throw error
      return data || null
    },

    async revokeSession(tokenHash) {
      const { error } = await sb
        .from('nh_auth_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('token_hash', tokenHash)
        .is('revoked_at', null)
      if (error) throw error
    },

    async isAdmin(userId) {
      const { data, error } = await sb.from('nh_admins').select('user_id').eq('user_id', userId).maybeSingle()
      if (error) throw error
      return Boolean(data?.user_id)
    }
  }
}

export function createMemoryAuthStore() {
  const attempts = []
  const lockouts = []
  const sessions = []
  const audit = []
  const admins = new Set()
  return {
    attempts,
    lockouts,
    sessions,
    audit,
    admins,
    async liftExpiredLockouts(ip, now = Date.now()) {
      for (const row of lockouts) {
        if (row.ip === ip && !row.lifted_at && Date.parse(row.locked_until) <= now) {
          row.lifted_at = new Date(now).toISOString()
        }
      }
    },
    async getActiveLockout(ip, now = Date.now()) {
      return lockouts.find((row) => row.ip === ip && !row.lifted_at && Date.parse(row.locked_until) > now) || null
    },
    async lastSuccessAt(ip) {
      const row = [...attempts].reverse().find((item) => item.ip === ip && item.success)
      return row?.created_at || null
    },
    async countRecentFailures(ip, sinceIso, successAt) {
      const start = Date.parse(sinceIso)
      const success = successAt ? Date.parse(successAt) : 0
      return attempts.filter((row) => {
        if (row.ip !== ip || row.success) return false
        const at = Date.parse(row.created_at)
        return at >= start && (!success || at > success)
      }).length
    },
    async recordAttempt(row) {
      const saved = { id: `att-${attempts.length + 1}`, created_at: row.created_at || new Date().toISOString(), ...row }
      attempts.push(saved)
      return saved
    },
    async createLockout({ ip, locked_until }) {
      const existing = lockouts.find((row) => row.ip === ip && !row.lifted_at)
      if (existing) return existing
      const saved = {
        id: `lock-${lockouts.length + 1}`,
        ip,
        locked_at: new Date().toISOString(),
        locked_until,
        lifted_at: null,
        email_sent_at: null,
        email_error: null
      }
      lockouts.push(saved)
      return saved
    },
    async markLockoutEmail(id, { sent = false, errorMessage = null } = {}) {
      const row = lockouts.find((item) => item.id === id)
      if (!row) return
      if (sent) {
        row.email_sent_at = new Date().toISOString()
        row.email_error = null
      } else {
        row.email_error = errorMessage
        row.email_sent_at = null
      }
    },
    async claimLockoutEmail(id) {
      const row = lockouts.find((item) => item.id === id)
      if (!row || row.email_sent_at) return false
      row.email_sent_at = new Date().toISOString()
      return true
    },
    async insertAudit(row) {
      audit.push({ id: `aud-${audit.length + 1}`, created_at: new Date().toISOString(), ...row })
    },
    async createSession(row) {
      const saved = { id: `ses-${sessions.length + 1}`, revoked_at: null, created_at: new Date().toISOString(), ...row }
      sessions.push(saved)
      return saved
    },
    async getSessionByHash(tokenHash) {
      return sessions.find((row) => row.token_hash === tokenHash && !row.revoked_at && Date.parse(row.expires_at) > Date.now()) || null
    },
    async revokeSession(tokenHash) {
      const row = sessions.find((item) => item.token_hash === tokenHash && !item.revoked_at)
      if (row) row.revoked_at = new Date().toISOString()
    },
    async isAdmin(userId) {
      return admins.has(userId)
    }
  }
}
