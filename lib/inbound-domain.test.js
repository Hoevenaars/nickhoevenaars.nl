import test from 'node:test'
import assert from 'node:assert/strict'
import { isPersonalInbound } from './inbound-domain.js'
test('allows existing personal domain and dedicated delivery alias',()=>{
 for(const a of ['contact@nickhoevenaars.nl','info@nickhoevenaars.nl','CONTACT@DRENAEKEIP.RESEND.APP'])assert.equal(isPersonalInbound([a]),true)
})
test('rejects business and unrelated recipients before personal CRM access',()=>{
 for(const a of ['info@cruisestarter.nl','reply.123@cruisestarter.nl','info@kopvast.nl','contact@nickhoevenaars.nl.evil.test','other@drenaekeip.resend.app','contact@sub.nickhoevenaars.nl'])assert.equal(isPersonalInbound([a]),false)
})
test('rejects malformed and ambiguous recipient data',()=>{
 for(const v of [null,undefined,'contact@nickhoevenaars.nl',[],['contact@nickhoevenaars.nl','info@cruisestarter.nl'],['a@evil.test, contact@nickhoevenaars.nl'],[{}]])assert.equal(isPersonalInbound(v),false)
})
