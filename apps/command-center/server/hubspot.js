import crypto from 'node:crypto';
import { config } from './config.js';
import { pool, one, tx, audit, HttpError } from './db.js';
import { get } from './store.js';

const hs = config.hubspot;
export const connected = () => Boolean(hs.token);
export const canHandOff = () => Boolean(hs.token && hs.pipelineId && hs.stageId);

async function call(path, { method = 'GET', body } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(hs.baseUrl + path, {
      method, signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${hs.token}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body)
    });
    // 429 means HubSpot did not process the request, so repeating it is safe.
    if (res.status === 429 && attempt < 3) { await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt)); continue; }
    if (!res.ok) {
      const e = new Error(res.status === 401 ? 'HubSpot rejected the access token' : res.status === 403 ? 'The HubSpot token is missing a required permission' : `HubSpot returned an error (${res.status})`);
      e.hsStatus = res.status;
      throw e;
    }
    return res.json();
  }
}

let portalOk = false;
async function checkPortal() {
  if (portalOk) return;
  const info = await call('/account-info/v3/details');
  if (String(info.portalId) !== hs.portalId) throw new Error(`The token belongs to HubSpot account ${info.portalId}, not ${hs.portalId}`);
  portalOk = true;
}

async function record(error) {
  await pool.query(`INSERT INTO integrations (id, last_checked_at, last_success_at, last_error) VALUES ('hubspot', UTC_TIMESTAMP(), IF(? IS NULL, UTC_TIMESTAMP(), NULL), ?)
    ON DUPLICATE KEY UPDATE last_checked_at = UTC_TIMESTAMP(), last_success_at = IF(VALUES(last_error) IS NULL, UTC_TIMESTAMP(), last_success_at), last_error = VALUES(last_error)`, [error, error]);
}

let running = null;
export function sync() {
  if (!connected()) throw new HttpError(409, 'HubSpot is not connected yet. Add HUBSPOT_ACCESS_TOKEN in your hosting settings.');
  running ??= doSync().finally(() => { running = null; });
  return running;
}
async function doSync() {
  try {
    await checkPortal();
    const stages = new Map();
    for (const p of (await call('/crm/v3/pipelines/deals')).results) {
      for (const s of p.stages) {
        const closed = String(s.metadata?.isClosed) === 'true';
        stages.set(`${p.id}/${s.id}`, { pipeline: p.label, stage: s.label, order: s.displayOrder ?? 0, closed, won: closed && Number(s.metadata?.probability) === 1 });
      }
    }
    const props = 'dealname,dealstage,pipeline,amount,amount_in_home_currency,closedate,hs_next_step,hs_lastmodifieddate';
    const deals = []; let after = '';
    do {
      const page = await call(`/crm/v3/objects/deals?limit=100&archived=false&properties=${props}${after && `&after=${encodeURIComponent(after)}`}`);
      deals.push(...page.results);
      after = page.paging?.next?.after || '';
    } while (after);
    const syncId = crypto.randomUUID();
    await tx(async (conn) => {
      for (const { id, properties: d } of deals) {
        const s = stages.get(`${d.pipeline}/${d.dealstage}`) || { pipeline: d.pipeline, stage: d.dealstage, order: 99, closed: false, won: false };
        const amount = d.amount_in_home_currency || d.amount;
        const row = [id, d.dealname?.slice(0, 500), s.pipeline, s.stage, s.order, s.closed, s.won, amount ? Number(amount) : null, d.closedate?.slice(0, 10) || null, d.hs_next_step || null, d.hs_lastmodifieddate || null, syncId];
        await conn.query(`INSERT INTO hubspot_deals (deal_id, name, pipeline_label, stage_label, stage_order, is_closed, is_won, amount, close_date, next_step, hs_updated_at, sync_id) VALUES (?)
          ON DUPLICATE KEY UPDATE name=VALUES(name), pipeline_label=VALUES(pipeline_label), stage_label=VALUES(stage_label), stage_order=VALUES(stage_order), is_closed=VALUES(is_closed), is_won=VALUES(is_won), amount=VALUES(amount), close_date=VALUES(close_date), next_step=VALUES(next_step), hs_updated_at=VALUES(hs_updated_at), sync_id=VALUES(sync_id)`, [row]);
      }
      await conn.query('DELETE FROM hubspot_deals WHERE sync_id <> ?', [syncId]);
    });
    await record(null);
    return { deals: deals.length };
  } catch (e) {
    console.error('HubSpot sync failed:', e.message);
    const msg = e.hsStatus || e.message.startsWith('The token') ? e.message : 'HubSpot could not be reached';
    await record(msg);
    throw new HttpError(502, msg);
  }
}

// Refreshes in the background when the copy is over 15 minutes old, so no scheduler is needed on shared hosting.
export async function refreshIfStale() {
  if (!connected() || running) return;
  const s = await one("SELECT last_checked_at > UTC_TIMESTAMP() - INTERVAL 15 MINUTE AS fresh FROM integrations WHERE id = 'hubspot'");
  if (!s?.fresh) sync().catch(() => {});
}

export async function companyMatches(name) {
  if (!connected()) return [];
  try {
    await checkPortal();
    const r = await call('/crm/v3/objects/companies/search', { method: 'POST', body: { query: name.slice(0, 200), limit: 8, properties: ['name', 'domain', 'city', 'state'] } });
    return r.results.map((c) => ({ id: c.id, name: c.properties.name, domain: c.properties.domain, place: [c.properties.city, c.properties.state].filter(Boolean).join(', ') }));
  } catch (e) {
    throw new HttpError(502, e.hsStatus ? e.message : 'HubSpot could not be reached');
  }
}

export async function handOff(id, b, actor) {
  if (!canHandOff()) throw new HttpError(409, 'HubSpot hand-off is not set up yet. It needs the access token, pipeline ID and intake stage ID.');
  const companyId = b.company_id ? String(b.company_id) : null;
  if (companyId && !/^\d+$/.test(companyId)) throw new HttpError(422, 'Choose a company from the list');
  try { await checkPortal(); } catch (e) { throw new HttpError(502, e.hsStatus || e.message.startsWith('The token') ? e.message : 'HubSpot could not be reached'); }
  // Claim first, in its own transaction, so a double click or a second user cannot create two deals.
  const o = await tx(async (conn) => {
    const x = await get('opportunities', id, conn, true);
    if (x.archived_at) throw new HttpError(409, 'This opportunity is archived');
    if (x.hubspot_deal_id) throw new HttpError(409, 'This opportunity already has a HubSpot deal');
    if (x.hubspot_state) throw new HttpError(409, 'An earlier hand-off did not confirm. Check HubSpot for the deal, then link it or clear the hold.');
    if (x.stage !== 'pursue') throw new HttpError(409, 'The owner must approve this opportunity before it goes to HubSpot');
    await conn.query("UPDATE opportunities SET hubspot_state = 'sending', version = version + 1 WHERE id = ?", [id]);
    return x;
  });
  const properties = { dealname: `${o.organization}: ${o.title}`, pipeline: hs.pipelineId, dealstage: hs.stageId };
  if (o.deadline) properties.closedate = o.deadline;
  if (o.next_action) properties.hs_next_step = o.next_action;
  properties.description = [o.why_fits, o.offer && `Recommended offer: ${o.offer}`, o.value_low != null || o.value_high != null ? `WRTS estimate, not a quoted price: ${[o.value_low, o.value_high].filter((v) => v != null).join(' to ')} USD. Basis: ${o.value_basis}` : null, o.source_url && `Source: ${o.source_url}`].filter(Boolean).join('\n\n');
  const body = { properties };
  if (companyId) body.associations = [{ to: { id: companyId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 341 }] }];
  let deal;
  try {
    deal = await call('/crm/v3/objects/deals', { method: 'POST', body });
  } catch (e) {
    const rejected = e.hsStatus && e.hsStatus < 500;
    await pool.query('UPDATE opportunities SET hubspot_state = ?, version = version + 1 WHERE id = ?', [rejected ? null : 'unconfirmed', id]);
    await audit(actor, 'HubSpot hand-off failed', 'opportunities', id, { reason: e.message, unconfirmed: !rejected });
    throw new HttpError(502, rejected ? `${e.message}. No deal was created.` : 'HubSpot did not confirm the deal. Check HubSpot before trying again, so there are no duplicates.');
  }
  await link(id, deal.id, actor, 'created HubSpot deal');
  sync().catch(() => {});
  return get('opportunities', id);
}
const link = (id, dealId, actor, action) => tx(async (conn) => {
  await conn.query("UPDATE opportunities SET hubspot_deal_id = ?, hubspot_state = 'linked', stage = 'handed_off', version = version + 1 WHERE id = ?", [dealId, id]);
  await audit(actor, action, 'opportunities', id, { deal: dealId }, conn);
});

export async function resolveHandOff(id, b, actor) {
  const o = await get('opportunities', id);
  if (o.hubspot_deal_id || !['unconfirmed', 'sending'].includes(o.hubspot_state)) throw new HttpError(409, 'There is no hand-off to resolve');
  if (b.deal_id) {
    if (!/^\d+$/.test(String(b.deal_id))) throw new HttpError(422, 'Enter the HubSpot deal ID, which is all digits');
    try { await call(`/crm/v3/objects/deals/${b.deal_id}`); } catch (e) { throw new HttpError(e.hsStatus === 404 ? 422 : 502, e.hsStatus === 404 ? 'HubSpot has no deal with that ID' : 'HubSpot could not be reached'); }
    try { await link(id, String(b.deal_id), actor, 'linked HubSpot deal'); } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That deal is already linked to another opportunity');
      throw e;
    }
  } else {
    await pool.query('UPDATE opportunities SET hubspot_state = NULL, version = version + 1 WHERE id = ?', [id]);
    await audit(actor, 'cleared HubSpot hold', 'opportunities', id);
  }
  return get('opportunities', id);
}
