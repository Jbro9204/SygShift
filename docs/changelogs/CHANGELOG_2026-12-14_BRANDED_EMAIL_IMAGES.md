# 12/14/2026 — SygShift branded email images

Public email branding now loads from other origins. Cloudflare serves `/brand/sygshift-email-logo.png` with a single `Cross-Origin-Resource-Policy: cross-origin` value. The exact-file rule retains the standard content security, MIME, framing, transport, and referrer headers. The application logo and other public paths retain the same-origin resource policy.

The shared SygShift email wrapper still points to the same PNG URL. The optimized transparent PNG is 560 × 443 pixels, twice its nominal display width. It dropped from 295,147 to 130,894 bytes, a 55.7% reduction. The email reserves the corresponding layout dimensions for clients that use HTML image attributes.

The template audit covered onboarding and login instructions, password and username recovery, account and security notices, email verification, announcements, scheduling, timekeeping, call-off alerts, SygTasks, support, and employee notifications. They converge on the shared branded renderer and audited mail sender. Credential, work-first, preference, retry, and recipient safeguards remain owned by their existing delivery paths.

## Verification and rollback

- 149 targeted tests passed. The pinned local Wrangler asset runtime delivered the PNG with the exact cross-origin policy and retained hardening headers. Chromium rendered the real branded email on a separate origin at 1280, 412, and 320 CSS pixels. The logo decoded and the layout stayed within each viewport. The neighboring application logo remained blocked cross-origin.
- At the nominal 280-pixel width, the original and optimized image comparison measured 51.2 dB PSNR on the header background. The optimized image matches the direct original downsample at the 560-pixel raster size.
- This release has no database migration. Production rollout uses the guarded Cloudflare release process. The predecessor rollback point is Worker version `a9299d03-26cd-43f5-8103-801678d75715`. Verify the exact production image, related security headers, and the three authorized fresh Outlook deliveries after promotion.
