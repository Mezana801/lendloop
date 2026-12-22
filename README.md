# LendLoop

A neighborhood tool-lending board. Neighbors list tools, ask to borrow them for a date range, and get notified automatically when something changes or when a loan runs late.

**Stack:** Next.js 16 (App Router) · Clerk (auth) · Convex (data and backend logic) · n8n (automations) · TypeScript · Tailwind CSS

## Features

**Public page** (`/`): tagline, read-only list of tools showing only name and category, and a Clerk sign-in button.

**Signed-in users** (`/dashboard`):
- List a tool (name, category, condition, description) and remove their own listings.
- Browse tools, filter by category, and request to borrow for a date range.
- **My listings**, **My requests** and **Incoming requests** views.
- Approve or decline requests on their own tools, and mark loans as returned.
- Withdraw their own pending request.
- See the recent automation activity on each loan (notifications and reminders, with status).

**Admins:** remove any listing, view all loans (paginated), mark a lender as **Trusted Lender**, and see automation errors reported by n8n.

## Architecture

```
Browser (Next.js + Clerk)
   │  Clerk JWT ("convex" template)
   ▼
Convex queries / mutations ──── every function checks identity and role on the server
   │  mutation commits ─► scheduler ─► action: signed POST ──────────► n8n workflow 1
   │                                   (HMAC, retries with backoff)    "Borrow request notifications"
   │
   ├─ HTTP GET  /n8n/overdue-loans     ◄── signed ── n8n workflow 2 "Daily overdue reminders"
   ├─ HTTP POST /n8n/reminder-status   ◄── signed ── (idempotent write-back)
   └─ HTTP POST /n8n/automation-error  ◄── signed ── n8n workflow 3 "Error handler"
```

- `convex/schema.ts`: `users`, `tools`, `loans` (a request becomes a loan when approved), `automationEvents`, `automationErrors`.
- `convex/model.ts`: shared auth helpers (`requireUser`, `requireAdmin`), validation and overlap checks.
- `convex/tools.ts`, `convex/loans.ts`, `convex/users.ts`: the app's queries and mutations.
- `convex/automation.ts`: outbound webhook delivery, overdue query, idempotent write-backs.
- `convex/http.ts` and `convex/signing.ts`: HTTP endpoints for n8n and HMAC verification.
- `n8n/*.json`: the three exported workflows.

## Setup

Requirements: Node.js 20+, Docker (for n8n), a Clerk account and a Convex account.

### 1. Install

```bash
npm install
```

### 2. Clerk

1. Create an application in the Clerk dashboard and turn on the **Convex** integration (it creates the `convex` JWT template).
2. Copy the publishable and secret keys into `.env.local` (see `.env.example`).
3. Copy the **Frontend API URL** (looks like `https://verb-noun-00.clerk.accounts.dev`).

### 3. Convex

```bash
npx convex dev            # creates the deployment, writes NEXT_PUBLIC_CONVEX_URL to .env.local
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://verb-noun-00.clerk.accounts.dev
npx convex env set ADMIN_EMAILS you@example.com           # comma-separated
npx convex env set N8N_INBOUND_SECRET  "$(openssl rand -hex 32)"
npx convex env set N8N_OUTBOUND_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_REQUEST_WEBHOOK_URL https://<your-n8n-host>/webhook/lendloop-request
```

The webhook URL must be reachable from Convex. With a cloud Convex deployment, use n8n Cloud or expose local n8n with a tunnel (for example `cloudflared tunnel --url http://localhost:5678`). If the URL or secret is missing, notifications are recorded as `skipped` instead of failing.

### 4. Run the app

```bash
npm run dev               # http://localhost:3000 (keep `npx convex dev` running too)
```

### 5. n8n

```bash
cp .env.n8n.example .env.n8n   # fill in CONVEX_SITE_URL and the two secrets (same values as on Convex)
docker compose up -d           # n8n on :5678, Mailpit (fake inbox) on :8025
```

Then in n8n:
1. Create an **SMTP** credential named `LendLoop SMTP` (host `mailpit`, port `1025`, no auth, SSL off).
2. Import the three files in `n8n/` (**Workflows → Import from file**). Start with `3-error-handler.json`.
3. In workflows 1 and 2, select the SMTP credential on the email nodes, and in **Settings → Error workflow** choose "LendLoop - Error handler".
4. Activate workflows 1 and 2.

The exported JSON contains no secrets: Code nodes read `$env.LENDLOOP_INBOUND_SECRET` / `$env.LENDLOOP_OUTBOUND_SECRET`, and credentials are only referenced by name.

### 6. Tests

```bash
npm test
```

The Convex tests (`convex/lendloop.test.ts`, using `convex-test`) cover role checks, the public page's limited fields, overlap rules, HMAC verification (unsigned, wrong secret, stale timestamp) and idempotent write-backs.

## Environment variables

| Where | Name | Purpose |
| --- | --- | --- |
| Next.js | `NEXT_PUBLIC_CONVEX_URL` | Convex client URL |
| Next.js | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk |
| Convex | `CLERK_JWT_ISSUER_DOMAIN` | Validates Clerk tokens |
| Convex | `ADMIN_EMAILS` | Emails that receive the admin role |
| Convex | `N8N_REQUEST_WEBHOOK_URL` | Where request notifications are sent |
| Convex | `N8N_OUTBOUND_SECRET` | Signs Convex → n8n payloads |
| Convex | `N8N_INBOUND_SECRET` | Verifies n8n → Convex calls |
| n8n | `CONVEX_SITE_URL`, `LENDLOOP_INBOUND_SECRET`, `LENDLOOP_OUTBOUND_SECRET`, `LENDLOOP_FROM_EMAIL` | See `.env.n8n.example` |

Convex variables are declared in `convex/convex.config.ts`, so a deploy fails early if a required one is missing.

## Security and data-minimization decisions

- **Access control lives in Convex functions, not the UI.** Every query and mutation derives the user from the Clerk token (`ctx.auth.getUserIdentity()`); no function accepts a user id from the client. Lenders can only act on requests for their own tools, borrowers only on their own requests, and admin-only functions call `requireAdmin`. The Next.js proxy only avoids rendering the dashboard for signed-out visitors.
- **Roles are set on the server** from `ADMIN_EMAILS`, never from the client.
- **The public page exposes only tool name and category**, no owner, description or condition.
- **Emails are private.** A user's email is stored only to send their own notifications; it never appears in another user's view. Webhook payloads contain only the recipient's name and email, not the other party's.
- **Signed traffic in both directions.** HMAC-SHA256 over a timestamp and the exact body (plus method and path for inbound calls), compared in constant time, with a 5-minute window against replays.
- **Secrets stay out of the repository and the exported workflows**: Convex environment variables, n8n environment variables and n8n credentials.
- **Idempotency.** Outbound events carry an idempotency key (`request:<loanId>:<status>`) that n8n remembers, and reminder write-backs use `overdue:<loanId>:<day>`, so retries never double-count or double-send.
- **Failures are visible.** Outbound deliveries retry with exponential backoff and end as `failed` with a reason; n8n HTTP nodes retry; the n8n error workflow reports failures to Convex, where admins see them; each loan shows its automation history.
- **Input validation**: text lengths, real calendar dates, end after start, no borrowing your own tool, no overlapping approved loans.

## What I would change for production

- Run Clerk and Convex production instances, pin the n8n image version, and host n8n behind HTTPS with its own authentication.
- Send real email through a provider (or the Convex Resend component) instead of Mailpit, with unsubscribe and bounce handling.
- Store the n8n idempotency keys in a database rather than workflow static data, and rotate the HMAC secrets with a grace period that accepts two keys.
- Add rate limiting on borrow requests, an audit log of admin actions, and account deletion that removes personal data.
- Compute "today" in each user's time zone instead of UTC for overdue reminders.
- Add end-to-end tests (Playwright) and CI that runs `npm test`, type checks and lint on every pull request.
