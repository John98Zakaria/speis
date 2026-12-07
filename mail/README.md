# Receipt mail worker

`worker.js` is a Cloudflare Email Worker. Cloudflare Email Routing hands it every mail sent to an address on `EMAIL_INGEST_MAIL_DOMAIN`. The worker rejects mail over 5 MB and posts the raw mail to `POST /api/inbound/receipts` with the secret, the recipient in `X-Speis-To`, and the envelope sender in `X-Speis-From`. Speis reads the receipts. See [Receipts by email](../docs/technical-design.md#receipts-by-email).

When Speis does not answer with a 2xx status, the worker throws. Cloudflare then answers the sending server with a temporary error, and that server retries later.

## Setup

1. In Cloudflare, open the zone of `PUBLIC_URL` and enable **Email Routing** on the subdomain that `EMAIL_INGEST_MAIL_DOMAIN` names, for example `bon.speis.jsorial.com`. Cloudflare adds the MX and SPF records for it.
2. Generate the secret once: `openssl rand -base64 32`. Set it as `EMAIL_INGEST_SECRET` in Coolify, together with `EMAIL_INGEST_MAIL_DOMAIN`, and redeploy Speis.
3. Deploy the worker from this folder: `npx wrangler deploy`. Set `SPEIS_URL` in `wrangler.toml` first if Speis runs somewhere else.
4. Give the worker the same secret: `npx wrangler secret put EMAIL_INGEST_SECRET`.
5. In **Email Routing → Routing rules**, set the **Catch-all address** action to **Send to a Worker** and pick `speis-mail`.
6. Check it: copy the address from the Household screen in Speis and forward an eBon mail to it from the address you sign in with. The receipt appears on Eat soon.

Speis takes mail only from members' sign-in addresses, so a store cannot send there directly. Forward the eBon from the address you sign in with. An automatic forwarding rule usually keeps the store as the sender, and Speis drops that mail.
