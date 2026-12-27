# SN_POS
Modern POS System

[Deploy the online register to Cloudflare](CLOUDFLARE.md) · The steps below describe the local installation.

# Recovered edition

This public copy uses generic staff IDs and blank receipt contact fields. Configure the store address, phone and email in Settings before printing receipts. Start with a fresh database.

This source tree was reconstructed from the development history. No original sales, login secrets or live environment files are included. Use an empty directory for testing. The dependency manifest is recreated and the lock file must be regenerated. Never point a test register at your live database.

Use Node.js 24. From this directory run npm install, optionally npm run photos, then npm run build. For sample data create .env containing LOCAL_DEMO=yes and DATA_DIR=data/demo on separate lines. Run npm start and use npm run demo-access in a second terminal. For the browser tests set CHROMIUM to the installed browser executable. Run npm run check, npm run lint and npm test before deployment.

For Credit, select an existing customer. Enter cash collected today or leave zero for full credit. Any remaining amount is recorded against that customer. Credit returns reduce the balance before refunding cash. The balance view shows credit sales less returns. A later debt collection workflow is not included. Use Complete & print to skip the in-app preview. Browsers can still require the system print dialog.

# SN Super Mart POS

This is a development and hardware evaluation build. Start a sale as Admin by selecting **Dashboard → New Sale** or pressing F12 where available. The shopping cart icon also opens billing. Cashier1 and Cashier2 go straight to New Sale. F6 locks the register. Each account has an independent unfinished cart. A cashier can request approval for one refund or discount without switching accounts.

## Windows and local evaluation

1. Install Node.js 24 LTS and Chrome or Edge. Extract the source into a private folder and open a terminal there. Run `npm install`, then `npm run build`. If the native SQLite package has no prebuilt binary for the machine, install Python and Visual Studio Build Tools with Desktop development with C++ and retry.
2. For sample data only, copy `.env.example` to `.env`, set `LOCAL_DEMO=yes` and `DATA_DIR=data/demo`. Leave the host on loopback. Run `npm start`. In another terminal run `npm run demo-access` to see that installation's generated sample login. These credentials only work in this development database. Development uses local password verification, 41 sample products and no cloud connection. No sales are seeded. The online indicator in this mode reports browser connectivity.
3. Open [the register](http://127.0.0.1:3000/) and install the app from the browser menu. Use Staff to set unique six-digit PINs and enable the cashiers. Sign in by email to administer staff in production. The admin PIN also works for billing and local management.
4. For automatic startup in Windows Task Scheduler, run npm.cmd with argument start in the application folder at login using a restricted service account. Keep the service alive. The installed PWA depends on the local register service for data and authentication. Do not run multiple services on the same database or use multiple browser tabs as independent registers.

## Dedicated Supabase setup

1. Create a dedicated Supabase project. Apply migration.sql once in the SQL editor. It creates private PostgreSQL tables with RLS and a transactional RPC executable by the service role. Turn off public signups. Create Admin's confirmed email account in Authentication, choose a strong password and put that account's UUID in ADMIN_ID. Set Auth site and redirect URLs to APP_URL. Password reset uses the Supabase implicit recovery link. Test email delivery and redirects in the intended browser.
2. With the register stopped, start from .env.example. Leave LOCAL_DEMO=no and choose an empty DATA_DIR. Set SUPABASE_URL, PUBLIC_KEY (publishable or anon), SERVICE_KEY (server secret or service role) and PIN_KEY (a unique 32-byte secret for this store, shared by its trusted register services). Generate it with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Back up that key privately. Never distribute the service key to browsers or untrusted devices. Restrict OS file access to the service account, encrypt the disk, and keep the server bound to loopback. Anyone who can read the service credentials can bypass register permissions. Use a trusted server or implement scoped device credentials before deploying on an unmanaged tablet.
3. Assign REG-01 to the PC and REG-02 to the tablet. Never reuse an existing ID with an empty database. Start REG-01 online and sign in by email with the authorization checkbox. Set Admin's PIN and enable staff. Add live inventory, including Sinhala names, barcodes and costs. Verify that Sync shows zero pending events before enrolling another register. Complete initial enrollment one register at a time. Set up a second register with a different ID and its own data directory. Keep clocks synchronized.
4. The app uses a Node service with SQLite WAL and full synchronous commits on each terminal. Local events form the sale ledger and outbox. The server pulls changes with a cursor and retries failures with backoff. Device revocation takes effect on server contact. An administrator should review any remaining local outbox before decommissioning a revoked device. Disconnected registers may oversell. Movements are additive and negative balances appear under low stock. Reconcile using a physical count after every register has synchronized. Concurrent catalog edits use timestamps. Only return items at the original register to prevent conflicting offline returns.
5. Never host dist alone as a production register. The service worker caches requested resources. Without local Node and SQLite the browser alone cannot sell offline. Do not expose the service directly to the internet.

## Android

On a managed device, the independent offline arrangement requires a local Node runtime and a working native better-sqlite3 build. For a technical trial use Termux in its private home directory with nodejs-lts, python, make, clang and pkg-config. Copy the source without node_modules or secrets, install dependencies locally and follow the build and setup above using a unique register. Open the loopback URL in Chrome, choose Install app or Add to Home screen and disable battery suspension for the service. Configure Termux:Boot to start the service after reboot. Native module support varies by architecture and this path has not been verified on Android. A tablet using an HTTPS reverse proxy to the PC depends on the LAN and shares the PC's register. It cannot work independently if Wi-Fi drops.

## Checkout and hardware acceptance

- Configure a USB or Bluetooth scanner as a keyboard with one Enter suffix, no prefix and a fast inter-key delay. With New Sale open, scan sample coconut 4790000000106 ten times. Expect one line of ten. F2 searches aliases such as seeni, ala and parippu. Use arrows and Enter. F3 selects a customer. F4/F5 edit quantity or weight. F7 holds a bill and F8 retrieves one.
- Scan carrot 4790000000100 and enter 750 g. Expect Rs. 360.00. Verify the physical keypad, PIN masking and absence of an unwanted Android keyboard. F9 opens payment. Enter cash and press F10. Card, QR and bank entries record payments already confirmed externally. Use Credit for deferred payments. There is no payment gateway.
- Install the printer manufacturer's Windows driver or Android print service. Set the default roll to 80 mm, margins to none, scale to 100% and disable browser headers and footers. Print using the system dialog. Check Sinhala glyphs, clipping, paper feed and cutter. Scan the Code 128 receipt in sales history. Reprint and verify COPY. Test a sale of one Munchee Cream Cracker and 2 kg of beans for Rs. 240 savings. Browser printing uses bundled fonts. No direct ESC/POS driver or silent print bridge is included.
- Disconnect upstream internet, reboot and unlock using each PIN. Make 50 sales, switch cashiers and retry a failed upload. Confirm receipt uniqueness and exact stock after reconnecting two devices. Verify a revoked device stops syncing. Compare cash counted with expected cash. Costs use latest received unit cost, copied into each sale. Net profit subtracts recorded expenses. For a physical count, count the opening snapshot and account separately for stock moving during counting. Save the draft before navigating away. Blank items remain unchanged.

## Backup and testing

Use Sync → Backup SQLite database. Encrypt backups and keep a separate protected copy of the configuration and PIN key. To restore, stop the service, retain the current directory as a fallback, and put the snapshot in an empty directory as register.sqlite. Set DATA_DIR to that directory and retain the original register identity, key and mode. For a sample database retain its key file. Never use stale WAL files. Before resuming sales, reconcile later receipts and outbox events and verify that the receipt sequence is current. An old backup cannot recover missing unsynced sales. Do not operate a restored copy alongside the original.

Run `npm run lint`, `npm run check`, `npm run build` and `npm test`. Set CHROMIUM to the local Chrome or Chromium executable path if it differs from /usr/bin/chromium. Tests use a temporary database, a headless browser, and PGlite for the PostgreSQL migration. They do not connect to a hosted Supabase project or physical peripherals.

## Remaining deployment work

Live Supabase Auth, remote sync and failure recovery still require staging validation. This implementation uses a local service instead of Dexie. It has no native installer, OS keystore integration, device-scoped cloud gateway, remote wipe or unattended printer integration. Some management screens and field labels are English only. Shortcuts are fixed. Count drafts stay on the register. Purchases are recorded one product at a time. Exports are CSV. Advanced reports, supplier settlement, device monitoring, automated conflict review, a full restore wizard and load testing on large histories remain unfinished. The service rebuilds projections from its ledger and currently sends history in state refreshes. Test capacity and security before handling real customer data.

Optional photography can be restored with npm run photos from images.unsplash.com. The login image is photo-1518843875459-f738682238a6. Sample product photo IDs are 1447175008436-054170c2e979, 1518977676601-b53f82aba655, 1508747703725-719777637510, 1546094096-0df4bcaaa337, 1598030343246-eec71cb44231, 1570586437263-ab629fccc818, 1571771894821-ce9b6c11b08e and 1517282009859-f000ec3b26fe. Replace sample images in Inventory.
