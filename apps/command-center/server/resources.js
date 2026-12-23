import { scoring } from './lists.js';

// Field helpers. `sys` fields are readable but can only be changed by dedicated workflows.
const text = (label, o = {}) => ({ t: 'text', label, max: 300, ...o });
const long = (label, o = {}) => ({ t: 'long', label, max: 10000, ...o });
const pick = (label, list, o = {}) => ({ t: 'enum', label, list, ...o });
const date = (label, o = {}) => ({ t: 'date', label, ...o });
const int = (label, o = {}) => ({ t: 'int', label, min: 0, max: 1e9, ...o });
const url = (label, o = {}) => ({ t: 'url', label, max: 1000, ...o });
const ref = (label, to, o = {}) => ({ t: 'ref', label, to, ...o });
const evidence = pick('Evidence status', 'evidence', { def: 'verification_required' });
const scores = Object.fromEntries([...scoring.commercial.dims, ...scoring.commq.dims].map(([k, label, hint]) => [k, { t: 'int', label, hint, min: 1, max: 5, score: true }]));

export const resources = {
  opportunities: {
    label: 'opportunity', title: 'title', order: 'deadline IS NULL, deadline, id DESC',
    fields: {
      title: text('Opportunity name', { req: true, max: 200 }), organization: text('Organization', { req: true, max: 200 }),
      type: pick('Type', 'oppType', { req: true }), stage: pick('Stage', 'stage', { def: 'new' }),
      layer: pick('Business layer', 'layer'), pillar: pick('Pillar', 'pillar'),
      deadline: date('Deadline'), reminder_days: int('Remind me this many days before', { max: 180, def: 14 }),
      value_low: { t: 'money', label: 'Estimated value, low' }, value_high: { t: 'money', label: 'Estimated value, high' },
      value_basis: text('Basis for the estimate', { max: 500 }), confidence: pick('Confidence', 'confidence'),
      jurisdiction: pick('Jurisdiction', 'jurisdiction'), geography: text('Location detail', { max: 200 }),
      source_url: url('Source link'), evidence_status: evidence,
      why_fits: long('Why WRTS fits'), eligibility: long('Eligibility summary'), decision_maker: text('Decision maker, if verified', { max: 200 }),
      offer: long('Recommended WRTS offer'), next_action: text('Next action', { max: 500 }), next_action_due: date('Next action due'),
      agent_id: ref('Assigned agent', 'agents'), ...scores,
      hubspot_deal_id: text('HubSpot deal', { sys: true }), hubspot_state: text('HubSpot state', { sys: true })
    }
  },
  requirements: { label: 'requirement', title: 'label', parent: 'opportunity_id', fields: { opportunity_id: ref('Opportunity', 'opportunities', { req: true }), label: text('Requirement', { req: true }), kind: pick('Kind', 'reqKind', { req: true }), status: pick('Status', 'reqStatus', { def: 'unknown' }), note: long('Note') } },
  sources: { label: 'source', title: 'title', parent: 'opportunity_id', fields: { opportunity_id: ref('Opportunity', 'opportunities', { req: true }), title: text('Document or page', { req: true }), url: url('Link'), evidence_status: evidence, checked_on: date('Last checked'), note: long('Note') } },
  findings: {
    label: 'finding', title: 'title', order: "FIELD(status,'new','watching','promoted','dismissed'), id DESC",
    fields: { title: text('Headline', { req: true }), category: pick('Category', 'category', { req: true }), summary: long('What was found', { req: true }), organization: text('Organization', { max: 200 }), jurisdiction: pick('Jurisdiction', 'jurisdiction'), deadline: date('Deadline'), source_url: url('Source link'), evidence_status: evidence, found_on: date('Found on'), status: pick('Status', 'findingStatus', { def: 'new' }), agent_id: ref('Found by', 'agents'), opportunity_id: ref('Opportunity', 'opportunities', { sys: true }) }
  },
  coverage: { label: 'coverage entry', title: 'sources_checked', order: 'researched_on DESC, id DESC', fields: { jurisdiction: pick('Jurisdiction', 'jurisdiction', { req: true }), category: pick('Category', 'category', { req: true }), researched_on: date('Researched on', { req: true }), sources_checked: long('Sources checked', { req: true }), findings_count: int('Findings', { def: 0 }), note: long('Note'), agent_id: ref('Researched by', 'agents') } },
  agents: { label: 'agent', title: 'name', order: 'id', owner: true, fields: { name: text('Name', { req: true, max: 120 }), title: text('Role', { max: 160 }), platform: pick('Works in', 'platform', { req: true }), status: pick('Status', 'agentStatus', { def: 'planned' }), mission: long('Mission'), responsibilities: long('Responsibilities'), prohibited: long('Not allowed'), human_owner: text('Accountable person', { max: 120 }), permission_level: pick('Permission level', 'permission', { def: '2', num: true }), definition_status: pick('Definition', 'definition', { def: 'proposed' }) } },
  tasks: {
    label: 'task', title: 'title', order: "FIELD(status,'delivered','blocked','returned','in_progress','assigned','accepted','cancelled'), due_on IS NULL, due_on",
    fields: { title: text('Task', { req: true }), agent_id: ref('Assigned to', 'agents', { req: true }), brief: long('Brief'), status: pick('Status', 'taskStatus', { def: 'assigned' }), priority: pick('Priority', 'priority', { def: 'normal' }), due_on: date('Due'), opportunity_id: ref('Opportunity', 'opportunities'), campaign_id: ref('Campaign', 'campaigns'), deliverable: long('Deliverable'), deliverable_url: url('Deliverable link'), review_note: long('Review note'), delivered_at: text('Delivered', { sys: true }) }
  },
  campaigns: {
    label: 'campaign', title: 'name', order: 'starts_on IS NULL, starts_on',
    fields: { name: text('Campaign name', { req: true, max: 200 }), kind: pick('Kind', 'campaignKind', { def: 'campaign' }), status: pick('Status', 'campaignStatus', { def: 'planning' }), layer: pick('Business layer', 'layer'), pillar: pick('Pillar', 'pillar'), starts_on: date('Starts'), ends_on: date('Ends'), goal: text('Goal', { max: 500 }), hubspot_ref: text('HubSpot campaign link or ID', { max: 500 }), leads: int('Leads'), registrations: int('Registrations'), paid: int('Settled payments'), metrics_source: text('Where these numbers come from'), metrics_as_of: date('Numbers as of') }
  },
  segments: { label: 'segment', title: 'name', order: 'name', fields: { name: text('Segment', { req: true, max: 200 }), definition: long('Who is in it', { req: true }), hubspot_list_ref: text('HubSpot list link or ID', { max: 500 }), consent_basis: text('Consent basis'), size: int('Size'), size_as_of: date('Size as of') } },
  drafts: { label: 'draft', title: 'title', order: "FIELD(status,'in_review','draft','rejected','approved'), id DESC", fields: { title: text('Title', { req: true }), kind: pick('Kind', 'draftKind', { req: true }), campaign_id: ref('Campaign', 'campaigns'), segment_id: ref('Audience', 'segments'), scheduled_on: date('Planned date'), body: long('Content', { req: true, max: 60000 }), agent_id: ref('Drafted by', 'agents'), status: pick('Status', 'draftStatus', { sys: true }) } },
  operations: { label: 'work item', title: 'title', order: "FIELD(status,'blocked','at_risk','active','planned','done'), due_on IS NULL, due_on", fields: { title: text('Work item', { req: true }), layer: pick('Business layer', 'layer', { req: true }), pillar: pick('Pillar', 'pillar'), status: pick('Status', 'opStatus', { def: 'planned' }), owner: text('Accountable person', { max: 120 }), due_on: date('Due'), link: url('Link'), notes: long('Notes') } },
  knowledge: { label: 'document', title: 'title', order: 'title', fields: { title: text('Document', { req: true, max: 200 }), category: text('Category', { req: true, max: 40 }), purpose: long('What it is for') } },
  knowledge_versions: { label: 'version', title: 'label', parent: 'knowledge_id', order: 'id DESC', immutable: true, fields: { knowledge_id: ref('Document', 'knowledge', { req: true }), label: text('Version', { req: true, max: 60 }), url: url('Link to this version', { req: true }), effective_on: date('Effective'), evidence_status: { ...evidence, def: 'proposed' }, change_note: long('What changed') } }
};
