# WRTS Command Center

Private business application for the owner of We Run These Streetz LLC. Lives in `apps/command-center` and is built and deployed separately from the public website at the repository root.

**Status:** deployed at https://command.werunthesestreetz.com on 23 December 2026. HubSpot has been tested only against a mock server, and no agents are connected yet. Per `docs/SOURCE_OF_TRUTH_STANDARD.md`, do not describe it as fully operational until the checks in `docs/DEPLOYMENT.md` pass.

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): decisions, data ownership, security
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Hostinger setup, HubSpot, agents, recovery

## Run locally
Needs Node 20+ and MySQL or MariaDB.

```bash
npm ci
export DB_NAME=cc_demo DB_USER=... DB_PASSWORD=...
npm run build
npm run demo    # optional, invented records; only loads into an empty *_demo database
npm start       # http://localhost:3000
```

## Test
`npm test` uses `cc_test` (user and password `cc`) by default and **empties that database**. It refuses any name not ending in `_test`.
