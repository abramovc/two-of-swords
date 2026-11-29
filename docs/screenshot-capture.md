# Reproduce the screenshot gallery

Use a separate checkout of the gallery checkpoint. This host bundles actual application components and styles with synthetic read-model props; it is not an authenticated installation or end-to-end application test. No product files, runtime labels or layouts are changed.

## Start locally

Use Node 22 and the repository lockfile. Do not copy an installation's environment files or provider assets.

```sh
npm ci --ignore-scripts
env -i HOME="$HOME" PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 npm run build
env -i HOME="$HOME" PATH="$PATH" node scripts/gallery/serve.mjs
```

The credential-free build supplies the application's compiled font files. Initial font retrieval uses the framework's normal font build; the running demo uses only local assets. The host binds only to http://127.0.0.1:3847 and does not read environment files, proxy an installation, or connect to a database/provider. Stop it with Ctrl-C.

The standalone esbuild plugin substitutes Next navigation, Clerk identity, analytics and server-action boundaries. Named server actions fail closed except local notification reads and the synthetic note context. The credentials endpoint accepts only an overview read and returns a dummy identifier. Other HTTP mutations are rejected. CSP blocks external subresources and connections, form submissions and embedded frames. These substitutions are confined to scripts/gallery and never enter the Next application entry points.

The display clock is fixed at November 18, 2026, 10:30 AM America/Phoenix. All displayed amounts and dates are illustrative. The residual fixture calls the existing calculator and standard-month projector. No fixture imports customer records or existing installation configuration. Documents are metadata-only; downloads, provider calls, signing, writes and delivery are deliberately unavailable.

## Capture

Use the configured browser extension / Codex browser controls, not standalone Playwright. Use a 1440 × 1000 CSS-pixel viewport, 100% browser scale, light application theme, expanded sidebar, and DPR 1. The dashboard's dark metric panel and the public form's distinct shell are the application's own presentation. Do not restyle them.

Open the paths below on the local host. Wait for fonts, transitions and local reads to settle; inspect the rendered screen before saving a viewport JPEG. Keep the top-of-page position unless an interaction is listed. Screenshots are direct browser JPEGs, already compressed; preserve the 1440 × 1000 frame and do not crop, composite, retouch or relabel the UI.

| Asset basename | Local path | Interaction |
| --- | --- | --- |
| dashboard-illustrative-metrics | / | Wait for the revenue animation to settle |
| opportunities-business-research | /opportunities | None |
| applications-overview | /applications | None |
| applications-next-step | /applications | Open View all notes (1) |
| online-forms-configuration | /online-forms | None |
| online-forms-merchant-completion | /forms/demo-retail | Select Back from Owner information to review Business details |
| documents-collection-status | /documents | None |
| merchants-relationship | /merchants | None |
| merchants-economics | /merchants | Select Economics |
| residuals-monthly-results | /residuals | None |
| residuals-partner-statement | /residuals/statement | Standard-user identity and shell are selected automatically |
| developers-test-credentials | /developers | Wait for DUMMY_NOT_A_CREDENTIAL |
| partners-portfolio | /partners | Expand Juniper Trail Outfitters accounts |
| tools-activity-history | /activity | None |
| tools-invite-user | /partners | Account menu → Invite User; enter Robin Vale and robin@example.test; do not send |

The simplified host maps each area to its selected existing view; it is not a replacement for the application's route controller. Record links, writes, downloads and other unlisted flows are outside the capture harness. The data illustrates successive lifecycle snapshots, not a live transaction journey. The standard-user statement changes the account identity and removes the admin-only Partners destination as the real shell does.

Save assets under docs/screenshots with the basenames above and the .jpg extension. The host's /gallery route renders docs/screenshot-gallery.md with its local image links for review. The Markdown also renders directly on GitHub.

## Verify before committing

Inspect every saved image at native size and read the gallery captions. Check identities, financial figures, filenames, domains, links, tokens and credential-like strings. Only fictional values, example domains, demo-prefixed identifiers, local loopback URLs and existing product/provider labels should appear. Do not capture debug overlays, transient skeletons, failed reads or a submitted invitation.

Run typecheck and focused lint on the harness. Check the local credentials read succeeds while issue/revoke and unknown API requests fail; verify the total residual allocations agree with the statement. Check image dimensions and all relative Markdown targets. Apply QA Profile 2 to this presentation harness and rendered gallery, with independent review under the repository's A/B workflow. Broader application/provider QA is outside this change.
