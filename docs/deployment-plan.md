# Deployment plan

How Overlay's room server is hosted so people on different networks can share rooms.

## What runs where

| Part | Where | Notes |
|---|---|---|
| Room server (pages, sign-in API, WebSockets) | Fly.io, one machine, region `ewr` | `Dockerfile` and `fly.toml` at the repo root |
| Accounts, sessions, boxes, homes | Google Firestore | Already in use; unchanged |
| Website | Served by the room server | `https://overlay-pets.fly.dev` |
| Desktop app (Electron) | Each user's computer | Loads the hosted server by default (`HOSTED_URL` in `desktop/main.ts`) |

**Exactly one machine.** Rooms, members and pets live in the server's memory (`world.rooms` in `backend/src/main/server.ts`). A second machine would hold separate copies of every room. `fly.toml` turns off auto-stop and keeps one machine running. After the first deploy, run `fly scale count 1`. Serving more people than one machine can handle would need shared room state (for example Redis pub/sub). That is out of scope.

## Environments

| Environment | How to run | Server URL |
|---|---|---|
| Local | `make run`, or `OVERLAY_SERVER_URL=local make run-desktop` | `http://localhost:55556` |
| Production | Push to `main` | `https://overlay-pets.fly.dev` |

There's no staging environment. If one is needed, create a second Fly app (for example `overlay-pets-staging`) from the same `fly.toml` with `fly deploy -a overlay-pets-staging`.

## Infrastructure as code

- `Dockerfile`: builds the browser code and the server, and ships only run-time files. It runs as the `node` user.
- `fly.toml`: app name, region, port 55556, HTTPS only, one always-on machine, and a health check on `/info`.
- `.github/workflows/ci.yml`: runs the tests and builds the image.

## CI/CD

- CI runs `make test` and `docker build` on every push and pull request.
- Every push to `main` deploys to Fly.io once those pass (the `deploy` job in `.github/workflows/ci.yml`). A deploy restarts the server, which empties every room.
- It needs a `FLY_API_TOKEN` repository secret. Someone with access to the Fly app makes a token that can only deploy this app: `fly tokens create deploy -a overlay-pets | gh secret set FLY_API_TOKEN -R Vish711/overlay`.
- Running `fly deploy --ha=false` by hand still works.

## Secrets and environment variables

| Name | Where set | Purpose |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | `fly secrets set` | The Firebase service-account key's JSON contents. It is never committed. |
| `GOOGLE_APPLICATION_CREDENTIALS` | `backend/.env` (local only) | Path to the key file, used when the JSON variable is not set |
| `PORT` | `fly.toml` `[env]` | Port to listen on. Defaults to 55556. |
| `FLY_APP_NAME` | Set by Fly | Turns on hosted behaviour: trusts the `Fly-Client-IP` header, never pairs overlays by IP address, and hides the LAN-address hint |
| `OVERLAY_SERVER_URL` | Desktop user's shell | `local` runs the server inside the app; any URL uses that server. Defaults to the hosted URL. |

## Database migrations

None. Firestore is schemaless, and the document layout is described at the top of `backend/src/backend/firestore-store.ts`.

## Backups and restore

Room state is temporary and isn't backed up. Firestore holds everything that persists. In the Firebase or Google Cloud console, under Firestore → Disaster recovery, turn on point-in-time recovery (7 days) and a daily scheduled backup with 7-day retention. To restore, create a database from a backup (`gcloud firestore databases restore`) and point the service account at it. This has not been set up yet. It needs the Firebase project owner.

## Monitoring and logging

- `fly logs` streams the server's console output. Failed messages are logged as `Message failed:`.
- `fly status` shows the machine and its health check (`GET /info` every 30 s).
- Fly's dashboard shows request and memory graphs.

## Rollback

`fly releases` lists past releases. `fly deploy --image <image from an earlier release>` puts one back. Firestore isn't touched by deploys.

## Cost

One `shared-cpu-1x` machine with 256 MB running all month costs about $2 a month, plus small outbound-bandwidth charges. Expect under $5 a month. Fly has no free tier for new organizations and bills a card monthly. Check fly.io/docs/about/pricing before launching.

## First deploy (done by the account owner)

```bash
fly auth login
fly launch --no-deploy --copy-config --name overlay-pets   # pick another name if taken; update fly.toml and desktop/main.ts
fly secrets set FIREBASE_SERVICE_ACCOUNT_JSON="$(cat secrets/<key>.json)"
fly deploy
fly scale count 1
```

Then open the URL on a phone on cellular and on a laptop on Wi-Fi, sign in to two accounts, and join one room.
