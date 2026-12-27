# Host SN Super Mart POS on Cloudflare

This runs one shared online register, REG-01. Workers serves the UI and API. A SQLite-backed Durable Object keeps the event log, drafts, inventory and staff across restarts. The shop computer can be turned off. Sign in online before a shift to prepare offline checkout. Use separate staff accounts because drafts are shared per staff member. Sessions expire on Worker restarts.

## Deploy from GitHub

1. Open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages), create a **Worker**, and import the GitHub repository **sn-super/SN_POS**. Choose branch **main** and the repository root.
2. Use the name **sn-super-mart-pos**, Node **24**, build command `npm run build` and deploy command `npx wrangler deploy`. Keep the Wrangler configuration in the repository. Cloudflare creates the Durable Object through its migration.
3. Open the deployed Worker's **Settings → Variables and Secrets**. Add all three runtime values as **Secret** and deploy the changes. Until configured, the API returns 503. Keep these values out of GitHub, build variables, Vite settings and chat.

| Secret | Value |
| --- | --- |
| ADMIN_EMAIL | Exact email for admin sign-in |
| ADMIN_PASSWORD | A unique random password of at least 16 characters |
| PIN_KEY | A separate random key of at least 32 characters. Generate 64 hex characters with a password manager or `openssl rand -hex 32` |

4. Protect the production hostname with Cloudflare Access and allow only authorized staff before using store data. Cover every reachable hostname or disable unused routes. Preview URLs are disabled in the config. Check plan limits and billing before accepting a plan upgrade.
5. Open the Worker URL. Sign in with the admin email and password. Set staff PINs, store details and inventory. Test a sale, a refund and a receipt before using the register for business. Check CPU usage with the intended number of staff because PIN checks use scrypt.

## Operations

- This is a new, empty register. Local SQLite and Supabase data are separate. No Supabase project, tunnel or always-on PC is required. The local server instructions in README apply only to local installations.
- Keep the PIN key in a password manager. Changing it can make existing staff PINs unreadable. Reset the admin password by updating the Worker secret. There is no email reset flow in hosted mode.
- Preserve the Worker, Durable Object namespace and object name across deployments. Use Cloudflare's SQLite point-in-time recovery within your plan's retention period. The admin JSON export contains sensitive records. Store it privately. It is not a SQLite file and there is no automatic JSON importer.
- Test with realistic volumes. The app replays event history into memory on cold start. Large histories and images may hit Worker limits. The API limits requests to 1.8 MB.
- For a local test use Node 24, run `npm install` and `npm run build`, then set the three test secrets in a private `.dev.vars` file and run `npx wrangler dev --local`. Local state stays in `.wrangler`. Run `npx wrangler deploy --dry-run` to check packaging without uploading.

## Offline checkout on trusted devices

Open the production HTTPS site in a normal browser profile and sign in online on each device before a shift. Wait for the catalog to load. A local encrypted snapshot of the available products, register settings and customer names allows the most recent successful login on that device to unlock cashier checkout for 12 hours. Use the same sign-in method. Keep the device protected and use separate profiles for different staff. Staff revocations and price changes cannot reach a disconnected device.

Completed offline sales are stored in this browser's IndexedDB. Pending transactions include receipt and customer information on the device. Never clear browser data, use private browsing, or reset the device with outstanding transactions. An open cart is not a completed offline sale. Hold, refund, remote approval and management operations require a connection. Confirm any electronic payment independently.

A pending receipt has an OFF- reference. With an active online session the POS retries when the connection returns. After an offline unlock or a session timeout, sign in again online as the original cashier. Wait for the pending count to clear before changing devices or closing a shift. Find the final invoice in sales by its OFF- reference. Cloud reporting uses the server posting time. If prices or permissions changed, check the pending message and reconcile before re-entering any sale.

## Xprinter

Use the printer icon and print a test slip. On Windows select System printer and the installed Xprinter driver. Choose the printer's roll size and disable browser headers and footers. On Android use Chrome with a USB OTG cable and a compatible ESC/POS bulk USB printer. Choose Direct USB, select the width and connect the printer. Grant access only to the correct printer. If Android or another driver owns the port, use a compatible system print service. A partial USB print may require a reprint. Do not repeat checkout.

For browser integration testing run a fresh isolated local Worker with test-only .dev.vars using `npx wrangler dev --local --port 8790 --persist-to .wrangler/offline-tests` after building. Run `node --env-file=.dev.vars offline-test.cjs` in another terminal. This creates test sales in that local database.
