# 12/14/2026 — SygShift inline email logo

The SygShift logo was transparent, but the shared email template still used an external image. Clients that block downloads could hide the logo. The candidate uses the same inline Content-ID delivery pattern as Sygilant while retaining the SygShift artwork.

`worker/emailLogo.ts` bundles the existing 560 × 443 transparent PNG. The audited sender in `worker/index.ts` supplies one private copy of the fixed PNG per recipient, with a matching `cid:sygshift-logo@sygilant.us` reference. The binding type is in `worker/bindings.d.ts`. No caller supplies attachments, and the HTML contains no base64 image. The public URL and headers remain available to old messages.

The template uses Sygilant's dark masthead and action colors, fixed Outlook dimensions and a fluid mobile layout. The logo already includes the tagline. Both login variants stack details on narrow screens. No recipient selection, authorization, plain text, audit, retry, or queue behavior changed.

## Local checks

- Four new assertions failed against the prior renderer and sender. Tests in `src/worker.test.ts` and `src/emailBrandingAssetGuard.test.ts` cover the image reference, fixed hash, independent buffers, mobile login details, public compatibility, and mock provider payloads.
- All 192 focused tests passed. TypeScript, lint and the application suite passed (2,727 passed, one skipped). `pnpm check` passed on Node 24.19.0 and pnpm 11.25.0, including 196 synthetic operational email SQL checks. All 42 loopback Time Clock checks passed on desktop and mobile Chromium, followed by a fresh `pnpm build` and static-asset validation. The local checks were run individually, not as an exact-source `pnpm release:verify` run.
- The offline preview harness replaced the CID in captured HTML with the matching PNG bytes for each of four templates in Chromium and Firefox. All 24 cases at 1,280, 390, and 320 CSS pixels decoded the image and fit the viewport without network requests. Display sizes were 280 × 222 and, on the narrowest screen, 259 × 205. This tests layout, not a mailbox client.
- The production build contained one copy of the 130,894-byte PNG, identical to the retained public image. Pixel inspection found 190,828 fully transparent and 26,580 partially transparent pixels. The built Worker ran in an isolated local runtime with an in-memory mock for welcome, both login variants, and plain-text notifications. All eight captures across two synthetic recipients had one matching image and identical bytes, including after clearing the prior recipient's buffer. No external requests or real email.

## Release status

Local candidate on `codex/sygshift-inline-mail-20261214`, based on `a07196c06f777d82ab66ee22556bbae012f3f5b9`. No migration, database rollout, commit, push, Cloudflare deployment, or live health/readiness check. The clean, exact-source release gate and fresh authorized Outlook, Gmail, and mobile inbox checks remain pending. Older test messages do not prove this format. Roll back through the guarded Worker process using the verified predecessor at release time; no mail replay or data rollback.
