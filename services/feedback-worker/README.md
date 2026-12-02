# Feedback relay (Cloudflare Worker)

The **Feedback** button on every course page opens a short form. This Worker receives the form, checks
it, verifies the spam check (Cloudflare Turnstile) and **emails the feedback privately to the course
author** through Cloudflare Email Routing. Readers stay on the site and need no account. They may leave
an email address if they would like a reply; it becomes the email's Reply-To.

Until the Worker is deployed and switched on in `assets/feedback.html`, the button still works: it
opens a prefilled issue on GitHub, which the reader submits with their own GitHub account. Once it is
switched on, the form never sends anyone to GitHub.

(The Worker can also open GitHub issues instead of sending email, if no email binding is set up. That
was the first design, from 2026-11-25; see "Optional: the GitHub route" below.)

## What is sent and stored

- **Emailed to the author, not published:** the kind of feedback, the message, the page address and
  title, any text the reader selected and chose to include, and the reader's email address only if they
  typed one.
- **Where the author's address lives:** only in Cloudflare, as the Worker secret `FEEDBACK_TO`. It is
  not in this repository and not on the site.
- **Not collected:** name or IP address. The form warns readers not to include patient information.
- The email is plain text. Its subject is built only from the kind of feedback and the page path, so
  nothing a reader types can change the subject or the recipient. The reply address is checked before
  use and can only become the Reply-To.

## One-time setup (about 20 minutes)

You do these steps yourself, because they verify your address and create secrets. Never paste a secret
key into a file in this repository, a chat or an issue.

1. **Turn on Email Routing** for `openepengineering.org` in the Cloudflare dashboard (**Email** →
   **Email Routing**). Cloudflare adds the mail records the domain needs. The domain receives no other
   email (checked 2026-12-01), so nothing else is affected.
2. **Verify your feedback address.** In Email Routing → **Destination addresses**, add the address you
   want feedback sent to, and click the link in the verification email Cloudflare sends to it.
3. **Spam check.** In the Cloudflare dashboard, open **Turnstile** → **Add widget**.
   - Hostname: `openepengineering.org`. Widget mode: Managed.
   - Note the **site key** (public) and the **secret key** (private).
4. **Deploy the Worker** from this folder (needs Node.js installed):

   ```sh
   cd services/feedback-worker
   npx wrangler login                        # opens Cloudflare in the browser
   npx wrangler deploy                       # creates feedback.openepengineering.org
   npx wrangler secret put FEEDBACK_TO       # type your verified feedback address when asked
   npx wrangler secret put TURNSTILE_SECRET  # paste the Turnstile secret key when asked
   ```

   `wrangler.toml` holds the public settings: the site address, the sender
   `feedback@openepengineering.org`, and the email binding, which may only send from that sender.
   If sending fails with "sender not verified", open **Email** in the dashboard and finish setting up
   `openepengineering.org` for sending, then try again.
5. **Switch the form on.** In `assets/feedback.html`, set the two public values and open a pull
   request:

   ```js
   endpoint: "https://feedback.openepengineering.org/",
   turnstileSiteKey: "<the site key from step 3>",
   ```

6. **Try it.** On the live site, send a test message from any page, once with a reply address and once
   without. Each should arrive in your inbox within a minute, from "Open EP Mapping Lab feedback".

## Day-to-day

- **Reply to a reader:** reply to the email. If they left an address, the reply goes to them.
- **Change the address:** verify the new one (step 2), then run `npx wrangler secret put FEEDBACK_TO`
  again.
- **Watch the Worker's log:** `npx wrangler tail` (shows failures such as an unverified address).
- **Turn the automatic form off:** set `endpoint: ""` in `assets/feedback.html`. The button goes back
  to opening a prefilled GitHub issue.
- **Spam:** every submission must pass Turnstile, and each Turnstile token works only once. If spam
  still gets through, add a Cloudflare rate-limiting rule for `feedback.openepengineering.org`.

## Optional: the GitHub route

If the `EMAIL` binding is removed from `wrangler.toml` (or `FEEDBACK_TO` is not set), the Worker opens a
**public** GitHub issue instead, labeled `feedback` by `.github/workflows/label-feedback.yml`. It needs a
fine-grained GitHub token with **Issues → Read and write** on this repository only, stored with
`npx wrangler secret put GITHUB_TOKEN`. On this route the reader's email is never included, because
issues are public. When both routes are set up, email wins.

## Testing

- `node --test test/*.test.js` runs the Worker tests with every outside call mocked (no network, no
  email, no token). `pytest` runs them too, through `tests/test_feedback.py`.
- To try the Worker locally without sending anything, create `.dev.vars` in this folder (it is in
  `.gitignore`) with Cloudflare's public test secret, which always passes, and dry-run mode:

  ```sh
  TURNSTILE_SECRET=1x0000000000000000000000000000000AA
  EXPECTED_HOSTNAME=
  DRY_RUN=1
  ```

  Then run `npx wrangler dev` and, in a second terminal, send a test message to the address it prints
  (the token below is Cloudflare's test token):

  ```sh
  curl -s -X POST http://localhost:8787/ \
    -H "Origin: https://openepengineering.org" -H "Content-Type: application/json" \
    -d '{"kind":"other","message":"Testing the feedback relay.","page":"https://openepengineering.org/","email":"me@example.com","token":"XXXX.DUMMY.TOKEN.XXXX"}'
  ```

  In dry-run mode, the Worker returns the email it would have sent (with the recipient hidden) instead
  of sending it.
