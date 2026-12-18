# Touvang Shop Management System

Stock, sales, COD and profit for an iPhone shop with several branches. Every
phone is tracked by its IMEI from the supplier invoice to the customer.

- **Super admin**: sees every branch, compares them, sees where each model is
  in stock, moves phones between branches, manages branches, products and people.
- **Branch admin**: sees only their branch, including cost and profit; invites staff to it.
- **Staff**: sells, scans and moves phones in their branch; never sees cost or profit.

## What is in here

| Folder | What it is |
| --- | --- |
| `supabase/migrations` | The database: tables, the phone lifecycle, money rules, branch security. All rules live here, so the web app and a future mobile app behave the same. |
| `supabase/tests` | 40 end-to-end checks of those rules (`tests/run.sh` on any Postgres). |
| `apps/api` | Cloudflare Worker: the `/api/v1` API and the hourly COD alert to Telegram. It also serves the web app. |
| `apps/web` | The web app (React, design B, Lao and English), installable on a phone. |
| `packages/shared` | Statuses, IMEI check, money helpers, Lao/English text and the API client, shared by web and the future mobile app. |

## Rules built in

- A phone moves only along the lifecycle: incoming → intake → in stock → reserved → out for delivery → sold, with quarantine, returned, in repair, return to supplier and write-off for problems.
- Used and open-box phones go to quarantine unless iCloud is off and the IMEI is not blacklisted.
- Landed cost = phone price + a share of shipping from Thailand, split by price, at the batch's THB → kip rate.
- COD: the shop marks **Received by buyer**; the delivery becomes **Completed** only when the courier's transfer is recorded. If it is not Completed 1 day later, the parcel shows as late and the owner (and the branch, if it has a Telegram chat) gets a message to chat with the courier.
- Profit counts on the day the buyer has the phone: price − discount − landed cost − courier fee.
- Staff cannot sell below a model's floor price.

## Set up (once)

1. **Supabase**: create a project (Free plan is fine to start). In SQL Editor, run
   `supabase/migrations/20261218000000_init.sql`. Then add your branches and yourself:

   ```sql
   insert into branches (name) values ('Vientiane'), ('Savannakhet');
   insert into invites (email, role) values ('you@example.com', 'super_admin');
   -- a branch admin:
   insert into invites (email, role, branch_id)
   select 'admin@example.com', 'branch_admin', id from branches where name = 'Vientiane';
   ```

   In Authentication > Providers, keep Email on (sign-in uses a 6-digit code).
   In Authentication > Email Templates > Magic Link, include `{{ .Token }}` so the email shows the code.
2. **Cloudflare**: in `wrangler.jsonc` (repo root) set `SUPABASE_URL` and `SUPABASE_ANON_KEY`
   (Supabase > Project Settings > API). Then:

   ```
   npm install
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY   # from Supabase, for the COD alert only
   npx wrangler secret put TELEGRAM_BOT_TOKEN          # optional: from @BotFather
   npx wrangler secret put TELEGRAM_CHAT_ID            # optional: your chat with the bot
   ```
3. **Web app settings**: copy `apps/web/.env.example` to `apps/web/.env.local` and fill in the same Supabase URL and key.
4. **Deploy**: `npm run deploy` (builds the web app and deploys the Worker).
5. **Domain**: the app is served at `shop.jongkalab.com` (the `routes` entry in
   `wrangler.jsonc`). `jongkalab.com` must be a zone in the same Cloudflare account
   (if it is still on Hostinger DNS, add it to Cloudflare and change the nameservers
   at Hostinger to the two Cloudflare gives you). Cloudflare creates the DNS record
   and certificate on deploy.

## Develop

```
npm install
npm run dev:api     # API on http://localhost:8787 (copy secrets into apps/api/.dev.vars)
npm run dev:web     # web app on http://localhost:5173
npm test            # shared unit tests
npm run typecheck
supabase/tests/run.sh   # database rules, needs a local Postgres
```

## Mobile app later

Add `apps/mobile` with Expo (React Native). Import `@stock/shared` for the API
client, statuses, IMEI check and Lao/English text, and sign in with Supabase
the same way. No backend change is needed.

## Not built yet

Returns screen with photos, receiving stock screen (the API `POST /api/v1/purchases`
exists), trade-in, accessories, printed receipts, reports export to Excel.
Lao wording is a first draft: have a native speaker check `packages/shared/src/i18n.ts`.
