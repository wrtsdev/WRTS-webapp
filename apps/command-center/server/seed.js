// Reference data only: things that are true of WRTS's setup. No sample opportunities, metrics or results.
const agents = [
  ['command', 'COMMAND', 'AI Chief of Staff', 'chatgpt', 'Tell the CEO what requires attention, decision, approval, delegation or no action.',
    'Produce the CEO brief: revenue, operations, product, community, decisions, top 3 priorities, what can be delegated.',
    'Making external commitments. Inventing status when a source is unavailable.', 'proposed'],
  ['scout', 'SCOUT', 'Growth Intelligence Agent', 'chatgpt', 'Find and qualify revenue, sponsorship, partnership, funding and expansion opportunities.',
    'Research the search lanes, log coverage, record findings with sources, score opportunities, hand qualified ones to CLOSER.',
    'Sending outreach. Fabricating contacts, budgets or deadlines.', 'proposed'],
  ['closer', 'CLOSER', 'Revenue Operations Agent', 'chatgpt', 'Move qualified opportunities toward discovery, proposal and close while keeping the CRM current.',
    'Prepare capture strategy, discovery briefs and proposal inputs. Flag stale deals. Draft follow-ups for approval.',
    'Changing pricing, agreeing discounts, signing contracts, offering exclusivity, or sending sensitive outreach without approval.', 'proposed'],
  ['reach', 'REACH', 'Marketing Agent', 'chatgpt', 'Prepare campaign plans, audience segments and content drafts for approval.',
    'Draft campaign content and outreach. Submit every draft for approval before use.',
    'Publishing or sending anything. Reporting interest as registrations or sales.', 'proposed']
];
const knowledge = [
  ['Capability statement', 'Sales', 'What WRTS offers buyers and partners.'],
  ['Business and growth plan', 'Strategy', 'Direction, targets and priorities.'],
  ['Community Intelligence Playbook', 'CommQ', 'How WRTS listens, engages, learns and improves.'],
  ['Brand standards', 'Brand', 'Logo, color, voice and the Four Ws order.'],
  ['Procurement alignment guide', 'Sales', 'Codes, certifications and buyer fit.'],
  ['Source of truth and claim provenance standard', 'Governance', 'How facts are labelled and checked before outside use.']
];

export async function seedReference(conn) {
  const [[done]] = await conn.query("SELECT COUNT(*) AS n FROM schema_migrations WHERE name = 'seed:reference:1'");
  if (done.n) return;
  for (const a of agents) {
    await conn.query(
      `INSERT IGNORE INTO agents (slug, name, title, platform, mission, responsibilities, prohibited, definition_status, human_owner, status)
       VALUES (?,?,?,?,?,?,?,?, 'Founder/CEO', 'planned')`, a);
  }
  for (const k of knowledge) await conn.query('INSERT IGNORE INTO knowledge (title, category, purpose) VALUES (?,?,?)', k);
  await conn.query("INSERT INTO schema_migrations (name) VALUES ('seed:reference:1')");
}
