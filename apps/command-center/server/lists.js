// Shared vocabularies. The client receives these through /api/meta so labels are defined once.
const L = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));

export const lists = {
  pillar: L({ wealth: 'Wealth', wellness: 'Wellness', wisdom: 'Wisdom', work: 'Work' }),
  layer: L({ owned: 'Owned Experiences', passport: 'WRTS Passport', studio: 'Event Build Studio', cause: 'Cause Activation', commq: 'Community Intelligence (CommQ)' }),
  stage: L({ new: 'New', researching: 'Researching', qualified: 'Qualified', pursue: 'Approved to pursue', handed_off: 'In HubSpot', declined: 'Declined' }),
  oppType: L({ event_services: 'Event services', corporate_wellness: 'Corporate wellness', sponsorship: 'Sponsorship', partnership: 'Partnership', grant: 'Grant', channel: 'Channel partner', procurement: 'Public procurement' }),
  category: L({ scout: 'SCOUT finding', market: 'Market intelligence', procurement: 'Procurement', grant: 'Grant', sponsorship: 'Sponsorship', competitor: 'Competitor' }),
  evidence: L({ verified: 'Verified', owner_confirmed: 'Owner-confirmed', proposed: 'Proposed', verification_required: 'Verification required', rejected: 'Rejected or superseded' }),
  confidence: L({ low: 'Low', medium: 'Medium', high: 'High' }),
  reqKind: L({ eligibility: 'Eligibility', certification: 'Certification', registration: 'Registration', insurance: 'Insurance', other: 'Other' }),
  reqStatus: L({ unknown: 'Not checked', met: 'Met', in_progress: 'In progress', not_met: 'Not met' }),
  findingStatus: L({ new: 'New', watching: 'Watching', promoted: 'In pipeline', dismissed: 'Dismissed' }),
  platform: L({ chatgpt: 'ChatGPT', marblism: 'Marblism', other: 'Other' }),
  agentStatus: L({ planned: 'Planned', active: 'Active', paused: 'Paused', retired: 'Retired' }),
  definition: L({ proposed: 'Proposed', approved: 'Approved by owner' }),
  permission: L({ 0: 'Observe', 1: 'Recommend', 2: 'Draft' }),
  taskStatus: L({ assigned: 'Assigned', in_progress: 'In progress', blocked: 'Blocked', delivered: 'Delivered', accepted: 'Accepted', returned: 'Returned', cancelled: 'Cancelled' }),
  priority: L({ high: 'High', normal: 'Normal', low: 'Low' }),
  campaignKind: L({ campaign: 'Campaign', event: 'Event campaign' }),
  campaignStatus: L({ planning: 'Planning', active: 'Active', paused: 'Paused', complete: 'Complete' }),
  draftKind: L({ email: 'Email', social: 'Social post', outreach: 'Outreach', web: 'Web copy', other: 'Other' }),
  draftStatus: L({ draft: 'Draft', in_review: 'Awaiting approval', approved: 'Approved', rejected: 'Rejected' }),
  opStatus: L({ planned: 'Planned', active: 'Active', at_risk: 'At risk', blocked: 'Blocked', done: 'Done' }),
  approvalKind: L({ pursue: 'Pursue opportunity', content: 'Use content', commitment: 'External commitment', spend: 'Spend', other: 'Other decision' }),
  approvalStatus: L({ pending: 'Pending', approved: 'Approved', declined: 'Declined', withdrawn: 'Withdrawn' }),
  role: L({ owner: 'Owner', operator: 'Operator', viewer: 'Viewer' }),
  jurisdiction: L({
    AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia',
    HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
    MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
    NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
    SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
    DC: 'District of Columbia', AS: 'American Samoa', GU: 'Guam', MP: 'Northern Mariana Islands', PR: 'Puerto Rico', VI: 'U.S. Virgin Islands'
  })
};

export const label = (list, value) => lists[list].find((o) => o.value === String(value))?.label ?? value;

// Commercial scoring follows the SCOUT specification: five dimensions of 1-5, qualify at 17+ with none below 2.
// CommQ scoring is a proposed rubric until it is checked against the Community Intelligence Playbook.
export const scoring = {
  commercial: {
    status: 'From the SCOUT specification', threshold: 17, floor: 2,
    dims: [['c_fit', 'Fit', 'Alignment with WRTS'], ['c_value', 'Value', 'Commercial or strategic value'], ['c_access', 'Access', 'Can we reach the decision maker'], ['c_timing', 'Timing', 'Likely to act in a useful window'], ['c_expansion', 'Expansion', 'Follow-on or recurring potential']]
  },
  commq: {
    status: 'Proposed rubric, not yet approved', threshold: null, floor: null,
    dims: [['q_need', 'Community need', 'Answers a need the community has voiced'], ['q_reach', 'Reach', 'Reaches people WRTS wants to serve'], ['q_participation', 'Participation', 'People take part, not just attend'], ['q_partnership', 'Partnership', 'Strengthens local partners'], ['q_learning', 'Learning', 'Produces consented insight we can act on']]
  }
};

export function score(o) {
  const total = (dims) => {
    const v = dims.map(([k]) => o[k]);
    return v.some((x) => x == null) ? null : v.reduce((a, b) => a + Number(b), 0);
  };
  const c = scoring.commercial;
  const commercial = total(c.dims);
  return {
    commercial_total: commercial,
    commq_total: total(scoring.commq.dims),
    qualifies: commercial == null ? null : commercial >= c.threshold && c.dims.every(([k]) => Number(o[k]) >= c.floor)
  };
}
