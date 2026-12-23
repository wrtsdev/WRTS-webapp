# Architecture

## What the inspection found (22 December 2026)
- `command.werunthesestreetz.com` had no DNS record and no Hostinger website, so this is a first deployment, not a replacement.
- The repository root is a static Vite site that auto-deploys from `main`. It has no server, database or sign-in. Its `#eventos` "Command Center" is a prototype on sample data and is left alone.
- `feature/ai-workforce-v1` (unmerged, behind `main`) defines COMMAND, SCOUT and CLOSER, permission levels and the opportunity scoring model. This app implements those definitions. That branch was not merged.
- The Hostinger plan runs Node.js apps with MySQL, which EventOS already uses.

## Decisions
| Decision | Reason |
|---|---|
| Separate app in `apps/command-center` | One repository as source of truth; the public site's build is unaffected |
| Node, Express, MySQL, React | Runs on the existing plan; React and Vite match the current site |
| Own database, separate from EventOS | A fault or breach in one does not reach the other |
| No scheduler | Shared hosting does not guarantee one. HubSpot refreshes when the Overview is opened and data is over 15 minutes old, or on demand |
| No sample data in production | Empty modules say so. `npm run demo` refuses production |

## Who owns what
| Record | Owner |
|---|---|
| Contacts, companies, approved deals, relationship history | HubSpot |
| Findings, coverage, preliminary opportunities, scores, tasks, decisions, drafts, operations, audit log | This app |
| Document contents | Google Drive (the app stores links and versions) |
| Code | GitHub |

The app keeps a read-only copy of HubSpot deals for the Overview. Estimated value here and deal value in HubSpot are never added together.

## Opportunity path
New, Researching, Qualified, Approved to pursue, In HubSpot. Declined at any point before approval.

- **Qualified** needs a commercial score of 17 of 25 with nothing below 2 (SCOUT specification).
- **Approved to pursue** happens only through a recorded owner decision on the current version of the record.
- **In HubSpot** happens only when the owner creates the deal. Name, stage, value, deadline and next action then become read-only here.
- If HubSpot does not confirm a deal, the record is held until the owner checks, which prevents duplicates.

**CommQ scoring is a proposed rubric** (community need, reach, participation, partnership, learning). It must be checked against the Community Intelligence Playbook, which was not available during the build. Edit `server/lists.js`.

## Agents
| Platform | Connection |
|---|---|
| ChatGPT | Custom GPT action using `/api/agent/openapi.json` and a key per agent |
| Marblism | Manual. No public API or webhooks could be confirmed, so briefs are copied out and results pasted back |

Agents hold permission levels 0 to 2 (observe, recommend, draft). The agent API has no route that approves, sends, publishes, writes to HubSpot, or marks a fact verified. Connected agents can read the whole pipeline.

## Security
- Passwords hashed with scrypt. Accounts lock for 15 minutes after 8 failures, and sign-in is rate limited.
- Session cookies are HttpOnly, Secure and SameSite Strict; 2 hours idle, 12 hours maximum. Only hashes of sessions, links and agent keys are stored.
- Writes need a custom header and a matching Origin. Strict content security policy; no third-party scripts.
- Roles: owner, operator, viewer, enforced on the server.
- Every change is recorded with before and after values. The app has no way to edit the log, though someone with database access could.
- This repository is public. It contains no secrets or business records. Making it private is recommended.

## Not included yet
Two-step sign-in, email or phone reminders (reminders show in the app), HubSpot webhooks, automatic Google Drive sync, HubSpot marketing campaign metrics (entered by hand with a source and date), contacts and companies browsing.
