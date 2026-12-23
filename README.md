# PasteHere

Send files, images and text between two browsers. No install or account required.

## Pair two devices

1. Open the site on the first device. Scan its QR code from the second, or use Enter code.
2. Verify the four digits match before accepting the pairing. Keep your invite private.
3. Choose or drop files, paste an image or send a note from either side. Both tabs need to stay open. Save received files before closing the page.

## Transfer modes

WebRTC tries a direct connection first. When unavailable during pairing, both clients select an HTTPS relay automatically. No paid TURN service is required. Different networks are supported as long as both browsers can reach the host. If an established connection drops, reconnect and resend the interrupted item.

The relay uses ephemeral browser-generated P-256 ECDH keys and AES-GCM through Web Crypto. Each direction uses sequenced frames with random IVs. The server holds at most one outstanding encrypted frame per direction per session. A recipient acknowledgement clears the corresponding frame. The four digits come from both public keys and the pairing code. Compare them before accepting. The application depends on a trusted host serving the client code.

Connection metadata may include IP addresses. Unused invites expire in ten minutes. Relay sessions expire 30 minutes after approval. Disconnect removes session data. Expired records are inaccessible and cleared on subsequent pairing requests. Direct connections discard their pairing record after connecting. Individual items are limited to 100 MB and each direction to 250 MB per session. Received items use browser memory. No automatic file execution.

## Development

Use Node.js 22.14+ with built-in SQLite and run:

    npm run dev

Open http://127.0.0.1:3250/ in two browser windows and enter the pairing code manually. A localhost QR code cannot work across physical devices. Use the HTTPS deployment for cross-device tests. Development data is in memory.

## Browser tests

Install Chrome and run npm install --no-save playwright. Start the development server and run node verify.cjs in another terminal. Set BLOCK_DIRECT=1 to force relay mode, QR=1 to use the invite link and BASE_URL to test a deployed HTTPS origin including its trailing slash. The tests queue Unicode text before pairing, compare the received binary download byte for byte and check an image preview.

## Hosting

Run npm run build to bundle the page and scripts into dist/server/index.js. Deploy the resulting Worker with a D1 binding named DB. Apply the SQL files in drizzle in order before starting the Worker. The Worker serves the page and the POST /pair endpoint. A static host alone will not work.

No paid API or TURN key is needed. Server requests, database usage and bandwidth are subject to your hosting plan. Use free-tier limits and configure abuse protection before scaling.

## Credits

QR Code Generator for JavaScript by Kazuhiko Arase is distributed under the MIT license. See qr.js and QR-LICENSE.txt.

## Example deployment with Wrangler

1. Sign in using npx wrangler login and create a database using npx wrangler d1 create pastehere.
2. Copy wrangler.example.json to wrangler.json and replace REPLACE_WITH_DATABASE_ID with the returned database ID.
3. Run npm run build and then npx wrangler d1 migrations apply DB --remote.
4. Deploy with npx wrangler deploy and open the returned HTTPS URL on both devices.
