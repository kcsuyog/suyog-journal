# Suyog’s journal

An animated personal blog built with Astro, TypeScript, and plain CSS. Original writing and photographs migrated from [krazzyblog](https://github.com/suyogkrazz/krazzyblog), keeping `/review-of-norwegian-wood/` and `/retreat-to-tatopani/` intact.

## Run locally

Node 22.12 or newer is required; `.nvmrc` selects Node 22.

```sh
npm ci
npm run dev
```

Open http://localhost:4321. Build and preview with `npm run build` and `npm run preview`.

## Write a post

```sh
npm run new:post -- "A weekend in the mountains"
```

This creates a draft in `src/content/posts/`. Edit the Markdown, add your photo to `public/images/`, and update the frontmatter. The filename is its public URL: use a unique, lowercase, hyphenated filename and keep it unchanged once published. Avoid filenames matching pages such as `about`, `contact`, or `404`.

```yaml
---
title: "A weekend in the mountains"
description: "A short preview for readers and search engines."
date: "2026-09-24"
category: "Life"
cover: "/images/mountains.jpg"
coverAlt: "Clouds over the mountains at sunrise"
draft: false
---
```

Images within posts use `![Description](/images/mountains.jpg)`. Dates are interpreted in UTC. Drafts and future-dated posts are excluded from pages, search, sitemap, and RSS. Future posts need a new deployment on or after their publication date; there is no scheduled publishing service. To preview a draft, temporarily set `draft: false` and a non-future date locally, then revert before committing. Categories are generated from published posts. Commit and push to the connected GitHub branch to publish.

## Admin editor

`/admin/` is a browser editor, adapted from `kcsuyog/suryachhetriblogs`. Sign in with a fixed username and password to list, search, preview, write, publish, and remove posts. Bodies are written in Markdown, and a preview uses the site's own stylesheet. Cover and inline images (JPG, PNG, WebP, or GIF; up to 1 MB each and 3 MB for each save) are committed together with the post in one Git commit on `main` through `netlify/functions/admin.mjs`. Netlify then rebuilds the site. The editor stops a save, and does not overwrite, when the post changed on GitHub after you loaded it. A signed HttpOnly session cookie lasts 12 hours.

Add these Netlify environment variables (Functions scope):

| Variable | Value |
| --- | --- |
| `ADMIN_USERNAME` | Login name |
| `ADMIN_PASSWORD` | At least 12 characters |
| `ADMIN_SESSION_SECRET` | At least 32 characters (`openssl rand -hex 32`) |
| `GITHUB_TOKEN` | Fine-grained token for `kcsuyog/suyog-journal` only, **Contents: Read and write** |

If you change the password or the secret, all current sessions end. Plain `npm run dev` does not run the function. To test locally, use Netlify Dev with a gitignored `.env`. `/admin/` is not in the sitemap and `robots.txt`, and it sends `noindex`.

## Validate

```sh
npm run check
npm run build
npm test
```

`npm test` checks generated pages and feeds, exercises the post generator’s overwrite protection, and uses Chrome/Chromium for desktop/mobile interaction checks. Install a browser with `npx playwright install chromium` if Chrome is not installed. It starts and stops its own preview server. Review screenshots are saved to the ignored `test-results/` directory.

## Hosting

Use **Netlify**, matching the existing blog’s host. The `netlify.toml` file sets the build command, output directory, Node version, and redirects from retired pages. Static Astro needs no server adapter, database, or environment secrets.

1. Use the repository [kcsuyog/suyog-journal](https://github.com/kcsuyog/suyog-journal). This project lives at its root.
2. In Netlify, import that repository as a **new site**. Build: `npm run build`; publish directory: `dist`; Node: `22`. The checked-in configuration supplies these settings.
3. Review its temporary `*.netlify.app` URL on desktop and phone. Check article URLs, images, keyboard navigation, RSS, and email link. Keep the existing production site available during review.
4. When ready, use the existing production Netlify site’s repository settings to connect the new repo, check the build settings, and deploy. This keeps its current domain association and avoids unnecessary DNS changes. Alternatively, transfer the domains to the new Netlify site after removing them from the old site.
5. Keep `www.suyogkc.com.np` as primary to match the canonical URL in `astro.config.mjs` and sitemap in `public/robots.txt`; redirect the apex to it in Netlify. If you prefer the apex, change both files first. Confirm TLS and both hostnames after deployment.
6. Check previously published URLs and `/rss.xml`. The old Gatsby app registered an offline service worker: check an existing browser profile for stale caches during cutover, and retire that worker if it remains active before announcing the new site.
7. Keep the old GitHub repo and previous production deploy for rollback. In Netlify, republish the previous deploy if needed, and restore its repository connection before further automatic builds.

The project repository is `kcsuyog/suyog-journal`. Netlify deployment and DNS changes remain pending.

Astro’s [Netlify deployment guide](https://docs.astro.build/en/guides/deploy/netlify/) documents static hosting. [Cloudflare Pages](https://developers.cloudflare.com/pages/framework-guides/deploy-an-astro-site/) is an alternative with the same build command and `dist` output; Netlify is the simpler migration for this existing site. Hosting charges depend on the account’s current plan and usage; no paid plan is required by the application itself.

## Design and scope

The site uses lavender, ink blue, and yellow-green with Manrope and Fraunces, self-hosted through Fontsource. The photography is yours. Five colored agent cursors assemble the menu, headings, photos, and content as you scroll on every public page. After the visible content finishes building, those same cursors point at different completed elements and follow desktop mouse movements in a wide orbit. When the mouse stops, they return to pointing. Scrolling to unfinished content puts them back to work. Hovering a clickable element scatters the agents to separate places away from the control. Idle agents avoid clickable targets. Mobile uses two builders. Footer controls let you replay from the top or reveal the whole page immediately. OS reduced-motion preferences and the persistent footer pause button disable the effects. Native document scrolling, semantic links, keyboard focus, and static HTML remain usable without JavaScript; filtering controls only appear when JavaScript runs.

The agent effect is an original implementation inspired by [Joel Califa's Swarm](https://califa.github.io/swarm-site/) and [reveal-cursors](https://github.com/harshit403-pixel/reveal-cursors). It runs locally in the browser without extra dependencies or audio. The shared `src/layouts/Layout.astro` installs it across public pages. `src/components/AgentSwarm.astro` contains the controls, `src/scripts/agent-swarm.ts` manages the build queue and cursors, and `src/styles/agent-swarm.css` styles the effect. Elements opt in with `data-agent-build`; article body blocks are registered automatically. The menu builds on a direct visit or explicit replay. Navigation from another page on the site keeps the menu visible and builds the new content. Hovering or focusing a menu link reveals it immediately. The admin editor has its own layout.

An inline head script prepares content before the first paint, so a finished page does not flash before construction. If the animation module takes more than three seconds to initialize, the page becomes readable and a late module skips the initial build. No-JavaScript and reduced-motion views remain readable immediately.

There is no CMS, analytics, external search service, comments system, or contact backend. Contact opens an email draft or links to your public profiles. Add those services only if you want their specific workflows. Search currently runs over the published article text embedded in the homepage; revisit this when the archive reaches hundreds of posts.

See [the review and implementation plan](docs/review-and-plan.md) for findings and framework tradeoffs. Original content/assets retain their provenance; the legacy repository’s MIT notice is preserved in `LICENSE.legacy`.

## Profile and résumé

Edit `src/data/profile.json` to update the profile and HTML résumé together. Rebuild the downloadable PDF with `uv run --with reportlab --with pypdf scripts/build-resume.py`, then run the site checks and commit the JSON and PDF together. The PDF is checked in so Netlify does not need Python. Employment roles and dates follow the supplied LinkedIn experience screenshot, including the April–May 2023 overlap between ShiftCare roles. Education and numerical achievements remain omitted until supplied and verified.

Article pages retain a scroll-linked reading bar alongside the cursor build. All effects respect the existing pause control and OS reduced-motion setting.
