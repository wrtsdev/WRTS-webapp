# Deployment on Hostinger

## 1. Website and database
1. Create the website `command.werunthesestreetz.com` on the existing plan.
2. Create a MySQL database and user for it. Do not reuse the EventOS database.
3. Set the variables in `.env.example`. Use a random `SETUP_TOKEN` of 24 or more characters.

## 2. Build settings
| Setting | Value |
|---|---|
| Repository, branch | `wrtsdev/WRTS-webapp`, `main` after the pull request is merged |
| Root directory | `apps/command-center` |
| App type | `express` |
| Node.js | 22 |
| Build script | `build` |
| Output directory | leave empty; the server serves `dist` itself |
| Entry file | `server.js` |

Tables are created on first start.

## 3. First sign-in
Open the site, enter the setup code and create the owner account. Then delete `SETUP_TOKEN` and restart.

## 4. HubSpot (portal 247477120)
Create an access token with only these permissions: `crm.objects.deals.read`, `crm.objects.deals.write`, `crm.objects.companies.read`, `crm.schemas.deals.read`. Set `HUBSPOT_ACCESS_TOKEN`. To allow hand-off, also set `HUBSPOT_PIPELINE_ID` and `HUBSPOT_INTAKE_STAGE_ID`. The app refuses a token from any other portal.

## 5. Agents
In AI workforce, set an agent to Active, create its key, and follow the Connections tab.

## 6. Checks before calling it live
- `/api/health` returns `{"ok":true}` over HTTPS
- Signed-out visitors see only the sign-in page
- HubSpot shows Connected and the open deal total matches HubSpot
- One test opportunity goes from New to a HubSpot deal, then the test deal is deleted in HubSpot
- One ChatGPT agent logs a coverage entry
- A database backup exists and has been restored once

## Recovery
- Locked out: from `apps/command-center`, with the variables set, run `npm run user:link -- you@example.com`.
- Bad release: redeploy the previous commit. Migrations only add, so older code keeps working with this first schema.
