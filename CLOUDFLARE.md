# Host SN Super Mart POS on Cloudflare

This runs one shared online register, REG-01. Workers serves the UI and API. A SQLite-backed Durable Object keeps the event log, drafts, inventory and staff across restarts. The shop computer can be turned off. Sales need internet access. Use separate staff accounts because drafts are shared per staff member. Sessions expire on Worker restarts.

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
