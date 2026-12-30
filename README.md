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
- Selling is **in-store** (cash or bank transfer; the buyer takes the phone now) or **online** by courier (HAL Express, Anousith Express, Unitel Logistics, Mixay Express), paid by bank transfer first or COD. Cash is for in-store sales only. An online sale needs the buyer's phone, the province and district (from the full list of Laos's 18 provinces and 148 districts) and the courier's branch, typed with suggestions from the public branch lists of HAL, Anousith and Unitel (`apps/web/src/data/branches`).
- Every sale has a warranty chosen at the sale (none, 7 days, 1, 3 or 6 months, 1 year). It starts at once in the store, and on delivery for an online sale. A returned sale has no warranty.
- Every sale has a numbered bill. Its receipt (80 or 58 mm thermal roll, or A5) shows the warranty and a QR code holding the bill number and a signature (HMAC-SHA256 with a key only the database can read), so a copied or invented bill is caught when the buyer claims. Scanning it opens the warranty check: is the warranty active, is it the same phone (IMEI), and the claims made and what the shop did. Any branch can check a bill from its QR code; a bill number typed by hand finds only the branch's own bills.
- The iPad and iPhone app (`apps/mobile`) prints receipts straight on the branch's Wi-Fi printer (Xprinter XP-N160II or another ESC/POS printer, port 9100). A browser cannot reach a printer on the network; a branch with a Windows computer can also run a small helper there (`printer-helper.ps1`), which takes receipts from any browser through the database and passes them on, over the network or to a printer on that computer's USB cable (C200I). An admin saves the printer's address in Settings → Receipt printer. `printer-wifi.ps1`, downloaded from the same page, moves an Xprinter to another Wi-Fi over its USB cable (command `1F 1B 1F B4`).
- An online sale also prints a parcel label for the courier (100×150 or 100×100 mm sticker, or 80 mm roll): COD amount or "paid", the receiver, the courier branch and address, and the sender with the branch's phone, in Lao. It does not name the model.
- When a buyer brings a phone back, its sale is taken out of revenue and profit. The order, the return with its reason and the phone's history are all kept, and the sales list on the dashboard still shows it, crossed out.
- Staff cannot sell below a model's floor price.
- Gadgets (screen protectors, cases, chargers, cables, earphones, power banks…) have their own stock, counted by quantity per branch and found by name or barcode. Landed cost is averaged over each delivery. They sell on their own bill at the counter (cash or bank transfer; no warranty), or on a phone's bill: in the shop, or in the parcel with the phone, where COD collects them too and they count when the buyer has the parcel. A failed parcel puts them back in stock. A buyer can bring one back (unopened goes back on sale), and admins correct counts with a reason and move stock between branches. Staff cannot sell a gadget below its floor price.

## Set up (once)

1. **Supabase**: create a project (Free plan is fine to start). In SQL Editor, run every file in
   `supabase/migrations`, oldest first (`…_init.sql`, `…_catalog.sql`, `…_selling.sql`, `…_warranty.sql`, `…_gadgets.sql`). Then add your branches and yourself:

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
3. **Web app settings**: put the same Supabase URL and key in `apps/web/.env.production`
   (the build) and `apps/web/.env.development` (`npm run dev`).
4. **Deploy**: `npm run deploy` (builds the web app and deploys the Worker).
5. **Domain**: the app is served at `touvangshop.com`, and for now also at the old
   address `shop.jongkalab.com` (the `routes` entry in `wrangler.jsonc`). Each domain
   must be a zone in the same Cloudflare account; Cloudflare creates the DNS record
   and certificate on deploy. To retire the old address, remove it from `routes` and
   from `SITES` in `apps/api/src/index.ts`, then deploy.

## Develop

Keep the project on a local disk (for example `C:\dev\`). `npm install` fails in a
Google Drive, OneDrive or Dropbox folder.

```sh
npm install
npm run dev         # open http://localhost:5173
npm test            # shared unit tests
npm run typecheck
supabase/tests/run.sh   # database rules, needs a local Postgres
```

`npm run dev` starts the API on port 8787 and the web app on port 5173 together
(`npm run dev:api` and `npm run dev:web` start one each). The web app sends `/api`
to the local API.

Local development uses the same Supabase project as the live shop
(`apps/web/.env.development` and `wrangler.jsonc`), so anything you sell, move or
add on localhost changes real data. Localhost runs the code in this folder against that
database: a feature whose migration is not yet applied there fails on localhost
until it is. To use another Supabase project, put its URL
and key in `apps/web/.env.local` and in a `.dev.vars` file next to `wrangler.jsonc`.

The hourly COD alert does not run by itself locally. To test it, put
`SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in
`.dev.vars` and open <http://localhost:8787/cdn-cgi/local/scheduled>.

## iPad, iPhone and Android app

`apps/mobile` (Expo) shows touvangshop.com full screen and adds direct printing, app
notifications (through Expo's push service) and the iOS share sheet. It works on any internet
connection; only printing needs the printer's Wi-Fi. The screens are the web app's, so deploying the web app updates the app
too; a new build is needed only when `apps/mobile` changes. It has its own
`node_modules`, apart from the workspaces, so the web deploy does not install it.

```sh
cd apps/mobile
npm install
npm test               # printing, against a pretend printer
npm run typecheck
npx eas-cli@latest login
npx eas-cli@latest init   # once: links the project to your Expo account
npm run build:ios         # builds in the cloud (no Mac) and sends it to TestFlight
npm run build:android     # builds an APK in the cloud (Expo keeps the signing key)
```

The links staff get (Settings, the invitation email) are in `packages/shared/src/staffapp.ts`.
The App Store app is published in Laos only. The Android link always gives the
newest GitHub release's `touvang-shop.apk`, so to publish a new APK, download it from Expo
under that name and run `gh release create android-v1.1.1 touvang-shop.apk`. Every
later release must carry the file too, or the link breaks.

Android notifications are not set up: they need a Firebase project (its
`google-services.json` in the app and its key in Expo), then `version: 2` in
`apps/mobile/src/App.tsx` and a new build.

### Apple's review account

Apple's reviewers cannot get the emailed code, so they use "Sign in with password".
Once: add a demo branch, invite the review address to it as **staff** in the app, then
in Supabase > Authentication > Users add a user with that address and a strong password
(Auto Confirm on). A password alone never claims an invite, so run this in the SQL editor:

```sql
insert into profiles (user_id, email, name, role, branch_id)
select u.id, i.email, i.name, i.role, i.branch_id
from invites i join auth.users u on lower(u.email) = i.email
where i.email = 'review@touvangshop.com' and i.role = 'staff';
```

Keep the password only in App Store Connect. The public pages Apple asks for are
`apps/web/public/support.html` and `privacy.html` (`/support`, `/privacy`).

## Not built yet

Returns screen with photos, receiving stock screen (the API `POST /api/v1/purchases`
exists), trade-in, accessories, printed receipts, reports export to Excel.
Lao wording is a first draft: have a native speaker check `packages/shared/src/i18n.ts`.
