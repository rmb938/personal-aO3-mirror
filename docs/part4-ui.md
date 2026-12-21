# Part 4 — Web UI plan

> How to use this file: each stage below is one PR, followed by `/clear`. A new session reads
> CLAUDE.md, then this file's "Context", "Design" and its own stage section, implements it, ticks
> the stage's box, runs `make check`, then **stops and waits**: the user reviews the uncommitted
> changes and says when to commit and open the PR. Never commit, push or open a PR unasked. If a
> stage changes a decision, update this file in the same change. API work (routes, problems,
> request types, OpenAPI, `make generate`, the all-routes leak test) follows `docs/part2-api.md`
> "Conventions"; read only the parts a stage needs.

## Context

Parts 1–3 are done: the scraper, the JSON API (`ao3mirror serve`, `docs/part2-api.md`) and
master key rotation (`docs/part3-key-rotation.md`). Part 4 is the reading UI over that API,
used on both phones and desktops, reached through the same Cloudflare Tunnel as the API.

The user isn't a web developer and mostly reviews PRs, so the stack is chosen for quality,
readability in review and a mainstream ecosystem.

### Why a browser app (and why Svelte)

- **Not server-rendered.** html/template, templ or htmx would make `serve` turn fanwork into
  HTML outside the redact enforcer, breaking "no route outside it" (CLAUDE.md). The UI is a
  client app over the existing JSON API, so every fanwork string still passes the enforcer.
- **Not Go WASM** (e.g. go-app v10.1.11). The download is several MB even compressed and is
  re-downloaded on every release, which hurts on phones. Markup is a Go DSL, which makes
  AO3-like markup verbose. There is no good Go sanitizer for the browser, so it would call
  DOMPurify through JS interop anyway. go-app prerenders on the server by default (see the first
  point). It is a small, single-maintainer ecosystem. Little logic would be shared, since the
  business logic lives on the server.
- **Not Ember 7.x.** Modern Ember (template tag, Vite, Embroider) is very different from the
  Ember the user knew, and its community has shrunk.
- **Svelte 5 over Vue or React.** Its templates are close to plain HTML (easy to review), its
  bundles are the smallest, and SvelteKit brings a router. Vue was a close second; React's JSX is
  noisier to review for markup-heavy pages.

### Decisions made with the user (2026-11-25)

| Topic | Decision |
|---|---|
| Devices | Phone and desktop; mobile-first layouts. |
| Framework | Svelte 5 + TypeScript, SvelteKit as a static SPA (`adapter-static`, fallback page), built by Vite. |
| API client | A typed client generated from `docs/api/openapi.yaml` by orval (changed in stage 3 from openapi-typescript + openapi-fetch, now unmaintained; see "Build"). The reveal param's name is generated into a TS constant from `runtime.RevealParam` by `go generate`; its literal is never handwritten in UI code. |
| Look | AO3-inspired, not a clone: same layout ideas (blurbs, tag groups, chapter navigation), our own CSS tuned for phones. otwarchive's CSS is not reused. |
| Styling | Plain component-scoped Svelte CSS plus a small set of CSS variables (colors, spacing, reading size/width). No Tailwind or CSS library. |
| Serving | The built UI is embedded with `embed.FS` and served by `serve` on the public listener at `/`, same origin as `/api/v1` (no CORS). Non-API paths fall back to `index.html` so deep links work. A placeholder page is served when the UI wasn't built. The static files sit beside the enforcer as a narrow fixed-content exemption, which the user approves explicitly (stage 2). |
| Toolchain | Node is a build-time dependency only. `make build` builds the UI, then the Go binary; the result is one binary. |
| Release | GoReleaser on a git tag: build the UI, cross-compile linux/darwin × amd64/arm64, attach checksums to a GitHub release. Users never handle web assets. |
| npm deps | Few direct dependencies, exact versions, committed lockfile, `npm ci`, `npm audit` in `make check`, Dependabot for updates. Check versions with `npm view <pkg> version` before adding (as with `go list -m X@latest`). |
| Auth transport | Server-set cookies (see "Auth in the browser"). JS never sees a token. The CLI and `internal/apiclient` stay on bearer. |
| Chapter HTML | DOMPurify, configured to otwarchive's own HTML allowlist, then `{@html}`. A strict CSP with Trusted Types is the second layer. No iframes. |
| Work skins | Sanitized and scoped under `#workskin`, applied as constructable stylesheets, with a "hide creator's style" toggle. |
| Images | Only `<img src>` from the existing reveal-only `GET /api/v1/images/{sha256}`. |
| Reader comforts | Dark mode (follows the system), font size and reading width, remembered reading position. All per device in localStorage. |
| Offline | No PWA or service worker. Instead, EPUB download of a work, and of a whole series (which AO3 itself doesn't offer), built in the browser from the revealed JSON (fflate, changed from JSZip in stage 10a: see there). No server change. |
| TOTP setup | Render a QR code of the otpauth URI (one small QR dependency) and show the text secret. |
| MVP | Login and account pages, and reading works. Browse/search and source management come in Part 4b. |
| Dev data | A seeded fake server: a fresh temp data dir filled with lorem-ipsum works, tags, series, images and a test user. Claude reveals against it only in automated tests (Playwright under `make`, the server started by the test, like Go tests with `runtime.RevealParam`). **Claude never drives a browser with reveal**, against any server. |

## Design

### Layout

```
web/                     SvelteKit app (package.json, lockfile, vite.config.ts, eslint, tsconfig)
  go.mod                 not Go: keeps web/ (npm packages ship .go files) out of ./...
  scripts/               build helpers (externalize-boot.js, see "Build" below)
  orval.config.ts        generates src/lib/api/api.gen.ts from the OpenAPI spec
  src/lib/api/           api.gen.ts (generated client), http.ts (apiFetch: refresh/retry, CSRF header)
  src/lib/reveal.gen.ts  generated from runtime.RevealParam (go generate)
  src/lib/html/          TrustedHtml.svelte, the one component allowed to use {@html}
  src/lib/sanitize/      HTML and skin sanitizers (pure TS, no DOM state)
  src/routes/            pages
  playwright.config.ts   end-to-end tests (make ui-e2e)
  tests/                 Playwright tests (run against `ao3mirror dev ui-server`)
internal/e2eseed/        the synthetic works and test account ui-server serves
internal/web/ui/         the static handler, the UI's CSP, placeholder.html
  dist/                  the SvelteKit build (embed.FS), written there by `make ui`
  genreveal/             writes reveal.gen.ts (go generate; a test keeps it current)
.node-version            the Node version used locally (fnm) and in CI: the latest LTS. Its major
                         must match engines.node and @types/node in web/package.json
                         (web/scripts/node-version.test.js); raise all three together
```

### Build (stage 3)

- **Versions.** Every npm package is on its latest release, and Node is the latest LTS (26).
- **TypeScript 7 type-checks; 6 is only a library for tools.** TypeScript 7.0 (the native
  compiler) ships no JS API; a new, different one is planned for 7.1. Kit, svelte-check and
  typescript-eslint call the old API, so they need 6.x installed.
  Microsoft services 6.x (security, high-severity regressions, 6/7 compatibility) for exactly
  this side-by-side use, and recommends TS 7 for checking with 6 for tooling. We do the same,
  as Kit itself does: `typescript` is 6.0.3 (the last 6.x) and `@typescript/native` is an npm
  alias of `typescript@7`, whose `tsc` is the one on the path. `svelte-check --tsgo` transpiles
  the Svelte files and type-checks everything with TS 7. Its transpiled copies under
  `.svelte-kit/.svelte-check` aren't removed when a component is deleted (a ghost keeps
  reporting errors), so `npm run check` clears that directory first. Drop `typescript@6` once
  these tools move to the 7.1 API.
- **API client: orval** (replacing the planned openapi-typescript + openapi-fetch, which went
  into maintenance mode with no further updates, security fixes included, on 2026-09-19:
  openapi-ts/openapi-typescript#2874). Compared on 2026-11-25:
  - orval 8.49.0: commits daily, 22 open issues, built with TypeScript 7 and needs no
    TypeScript at run time, clean `npm audit`, and generates all 67 operations including the 6
    OpenAPI 3.2 `QUERY` ones (openapi-typescript silently dropped them).
  - hey-api: no commits since 2026-09-30, 681 open issues, and its latest release pulls in a
    js-yaml with high-severity advisories (fails our `npm audit`).
  - Kubb: active, but its TypeScript plugin needs the TypeScript 6 API (`@typescript/typescript6`).
  - openapi-typesafe (an openapi-typescript drop-in): three weeks old, release candidates only,
    and an unknown maintainer: too new to trust with the supply chain.

  `orval.config.ts` generates `src/lib/api/api.gen.ts`: types plus one plain `fetch`-style
  function per operation, each response typed as a union by status, and no runtime library.
  Every call goes through `apiFetch` (`src/lib/api/http.ts`), which adds the reveal param and
  the CSRF header and refreshes the session (stage 5a; see "Auth in the browser"). orval reads `tsconfig.json`, which extends Kit's generated
  `$app/tsconfig`, so the scripts run `svelte-kit sync` first. orval depends on esbuild, whose
  postinstall script only checks the platform binary npm already installed;
  `package.json` `allowScripts` denies it, so no install scripts run.
- **SvelteKit 3** takes its config as the argument to the `sveltekit()` Vite plugin (in
  `vite.config.ts`; there is no `svelte.config.js`), and `$lib` is gone: imports use `#lib/…`,
  a Node subpath import declared in `package.json`. The pattern maps paths as written, so the
  import names the file with its extension (`#lib/reveal.gen.ts`; TypeScript allows `.ts`
  imports here). The generated base tsconfig is
  `$app/tsconfig` (under `node_modules`).
- **No inline script.** Kit always writes its start-up code as an inline `<script>` in the
  page. `scripts/externalize-boot.js` wraps adapter-static: after the build it moves that script
  to `_app/immutable/boot.<hash>.js` (a classic script in the same place, since it finds its
  mount point with `document.currentScript`) and fails the build if the page still has an
  inline script, `<style>`, style attribute or event handler. `paths.relative` is off, so the
  one `index.html` works at any deep link. A Go test checks a real embedded build the same
  way and that every file it references is served (`internal/web/ui`).
- **Trusted Types work with `{@html}`** (checked in headless Chromium under the UI CSP):
  Svelte 5 creates its own policy, `svelte-trusted-html`, for its compiled templates, and
  `{@html}` passes a `TrustedHTML` through untouched, while a plain string is refused. So the
  CSP allows exactly two policy names, `ao3mirror-html` (the sanitizer's, stage 7) and
  `svelte-trusted-html`; a second policy with either name is refused.
- **No inline styles: the console stays free of CSP violations.** Kit's route announcer
  (`#svelte-announcer` in its `root.svelte`) hides itself with a style attribute, which
  `style-src 'self'` blocks. The browser logged that on every page load. The Vite plugin
  `scripts/no-inline-styles.js` removes that one attribute before Svelte compiles the component
  (it fails if the attribute isn't where it expects; a test runs it on Kit's real file), and
  `app.css` hides the announcer instead. The plugin also fails the client build if any compiled
  template still has a style attribute. ESLint's `svelte/no-inline-styles` rejects `style=` and
  `style:` in our components (dynamic ones too, which the build scan can't see) and transitions,
  which inject `<style>` elements. Style with classes in component CSS. Allowing Kit's
  attribute by hash (`'unsafe-hashes'`) would tie the Go CSP to Kit's markup, so we don't.
  Checked in headless Chromium under the UI CSP: no console messages at all.
- **`{@html}` rule.** ESLint's `svelte/no-at-html-tags` is on everywhere except
  `src/lib/html/TrustedHtml.svelte`, whose prop is a `TrustedHTML` (`@types/trusted-types`;
  TypeScript 6's DOM types lack it). `no-restricted-properties` also rejects `innerHTML`,
  `outerHTML`, `insertAdjacentHTML`, `setHTMLUnsafe` and `document.write` in `src/`.
- **Make.** `make ui` runs `npm ci` when the lockfile changes, builds, and copies `web/build`
  into `internal/web/ui/dist` (keeping `.gitkeep`); `make build` runs it first. `make ui-check`
  (part of `make check`) runs `orval --outdated` (fails on a stale `api.gen.ts`), `prettier
  --check`, svelte-check, ESLint and Stylelint (`npm run lint`), Knip, Vitest, the build and `npm
  audit`. `make generate` also writes `reveal.gen.ts` and
  `api.gen.ts`. Vitest has two projects (`vite.config.ts`): `node` for most tests, and
  `browser` for `*.browser.test.ts`, run in Playwright's headless Chromium (stage 7a), which
  `make web-browser` installs before ui-check and ui-e2e.
- **Format.** Prettier (`prettier-plugin-svelte` for components) is the UI's gofmt:
  `web/prettier.config.js` (tabs, single quotes, no trailing commas, width 120, the style the
  code had), `make fmt` (or `make ui-fmt`) writes, ui-check fails on any file it would change.
  It skips what `.gitignore` lists plus the generated `*.gen.ts` and the lockfile
  (`.prettierignore`).
  ESLint leaves layout to it (`eslint-config-prettier`, `svelte.configs.prettier`). The
  reformat commit is in `.git-blame-ignore-revs` (GitHub's blame skips it; locally, `git config
  blame.ignoreRevsFile .git-blame-ignore-revs`).
- **CSS lint.** Stylelint (`web/stylelint.config.js`) checks `app.css` and the components'
  `<style>` blocks (`stylelint-config-html/svelte`, through `postcss-html`) against
  `stylelint-config-standard`, which has no layout rules, so it doesn't argue with Prettier.
  Two exceptions: Svelte's `:global`, and font names in `--font-*` custom properties (Stylelint
  can't tell them from keywords there). A disable comment needs a reason and must still be
  needed. `npm run lint:fix` applies ESLint's and Stylelint's fixes.
- **Unused code.** Knip (`web/knip.config.js`, `npm run knip`) fails on unused files, exports,
  types and dependencies: Go's `unused` and `make deadcode` in one, but a hard check. An export
  only its own file uses loses its `export`. Its plugins find the entry points (routes, Vite,
  Vitest, Playwright and the tool configs), plus `src/params.ts` (SvelteKit 3's matchers, which
  the plugin doesn't know yet). The generated `*.gen.ts` may export what nothing uses, and
  `@typescript/native` is a binary (`svelte-check --tsgo`), not an import. The script runs
  `svelte-kit sync` first: Knip loads the configs through `tsconfig.json`, which extends
  `node_modules/$app/tsconfig.json`, and `npm install` removes that. Once an export goes, an
  unused local is ESLint's (`@typescript-eslint/no-unused-vars`). `make ui-deadcode` (run by
  `make deadcode`, advisory) is Knip's production mode: what only tests, scripts or configs
  reach, like deadcode's first list.

`internal/web/ui/dist` is not committed except `dist/.gitkeep` (go:embed needs a file), and
`make ui` writes the build into it (go:embed can't reach `web/build` from `internal/web/ui`).
Without an `index.html` there the handler serves the placeholder page, so `go build` from a
clean checkout works and serves "UI not built" (and `serve` logs a warning).

### E2E harness (stage 4)

- **`ao3mirror dev ui-server`** (`cmd/ao3mirror/uiserver.go`) makes a new temp dir
  (`os.MkdirTemp`; it takes no data dir, so it can never open a real one), seeds it, and runs
  the real `serve` code (`newServerOn`) on it with reveal on, on a loopback address only
  (default port 0, a free one; `public_url` is the bound address). Rate limits are raised so
  one test run never meets them. It prints one JSON line (URL, account, seeded IDs), and stops
  on SIGINT/SIGTERM or when its stdin closes, then deletes the dir.
- **The seed** (`internal/e2eseed`) writes rows with store calls directly, like the Go tests'
  seeds (test data, not business logic). Lorem and fixture names only. It refuses a non-empty
  directory. Contents: work 1001 (3 of 4 chapters, notes and chapter notes, a skin, a mirrored
  PNG and SVG (whose script must never run) and one still-queued image, series part 1); 1002
  (one-shot, series part 3); 1003 (anonymous); 1004 (two creators, a collection, XSS payloads
  in its summary, notes and chapter 2, and a hostile skin, for stages 7–8; a payload that runs
  sets `window.__ao3mirrorXSS`). Series 2001 has 4 parts, 2 mirrored. The accounts
  (`e2eseed.Accounts`, stage 6a) are one per group of tests, since a test that changes an
  account (password, recovery codes, sessions, backoff, last TOTP step) would disturb any other
  test using it: `e2e_reader` (login), `e2e_sessions`, `e2e_password` and `e2e_recovery` (the
  account page), `e2e_works` and `e2e_settings` (stages 8 and 9a), `e2e_places` and
  `e2e_reading` (stages 9b and 9c-b), `e2e_epub` (stage 10a), `e2e_screenshots` (the
  screenshots below), and `e2e_reset_both`,
  `e2e_reset_password`, `e2e_reset_totp` and `e2e_reset_shots` (stage 6b, one per reset link). Each has its own random TOTP secret and recovery codes, printed in the JSON
  line under `accounts`, keyed by the part after `e2e_`. Under `links` are the invite and reset
  links as paths (stage 6b): `signup` and `signup_shots`, and a reset link per `reset_*` key
  that resets the account of the same key.
- **Why not in-memory storage** (asked 2026-11-25): SQLite files opened by path in WAL mode,
  the image files and the admin unix socket all need paths, and an in-memory variant would be
  code production never runs. The temp dir is private (0700) and deleted at the end.
- **Playwright** (`web/playwright.config.ts`, `web/tests/`): global setup spawns
  `bin/ao3mirror-e2e dev ui-server` (a fixed path, never from the environment) and passes its line to the tests in an environment
  variable; `tests/fixtures.ts` sets `baseURL` from it and exposes it as the `server` fixture.
  Teardown closes the server's stdin. Chromium only, headless shell. `make ui-e2e` builds the
  UI, builds `bin/ao3mirror-e2e` with it embedded, installs Chromium if missing, and runs the
  tests.
- **Login in tests (stage 5):** a TOTP code is accepted once per 30 s step per account
  (replay check), so tests that sign in repeatedly should use the recovery codes or reuse a
  stored session. `tests/signin.ts` holds the sign-in steps the test files share.
- **Screenshots for pull requests** (asked 2026-11-26): `tests/screenshots.spec.ts` runs with
  the other tests and saves every page and notable state at desktop (1280 px) and phone
  (390 px) width, each in light and dark mode (the UI follows the system's scheme), to
  `web/screenshots/` (gitignored, emptied first), as `<page>-<state>-<viewport>-<scheme>.png`.
  CI uploads them as the `ui-screenshots` artifact. A stage
  that adds a page or state adds its shots there, and its PR gets the changed ones attached as
  a comment (`gh pr comment --attach`; CLAUDE.md "Dev workflow"). They show only the seed's
  synthetic content.

### Serving (stage 2, approved by the user 2026-11-25)

On the public listener, a path that is exactly `/api` or under `/api/` (the decoded path, so an
escaped spelling still reaches the API) goes to the API router, unchanged. Every other path
goes to a small separate chain: request ID, client IP, access log (route `/*`, never the raw
path), recoverer, security headers, Host check, URL limits, its own rate-limit budget
(`api.rate.ui_per_min`, default 600; stage 3 split it from `general_per_min`, whose 120 a few
hard refreshes used up, since each fetches the page and every asset) and a throttle, then the
`internal/web/ui` handler. That chain has no enforcer, auth or reveal: it is the one approved
exemption from the enforcer, limited to files embedded at build time, with no store access and
nothing echoed from the request. The handler answers GET/HEAD only (else 405, plain text). An
existing file is served with an explicit content-type table and an ETag; a missing path under
`/_app/` or whose last segment has a dot is 404; anything else gets `index.html` (SPA
fallback). `/_app/immutable/` is cached a year (`immutable`), everything else `no-cache`. Every
response carries the UI CSP, `nosniff`, `no-referrer`, and same-origin CORP and COOP. The admin
socket has no UI. The CSP's trusted-types policy names are settled in "Build" below.

### Fanwork protection in the UI

- The UI adds the reveal param to every API request and every image URL: a signed-in user is
  reading their own mirror. `serve --no-reveal` still wins (403), and the UI shows a clear
  "this server refuses reveal" message instead of hashes.
- The UI never sends content anywhere but its own origin. There are no CDN fonts, analytics,
  error reporters or external links fetched in the background (`connect-src 'self'`).
- The UI never writes fanwork to localStorage. Reading position stores IDs and numbers only
  (work ID, chapter position, scroll fraction). EPUBs are built in memory and handed to the
  browser as a download.
- Claude's testing: see "Dev data" above and stage 4.

### Security model

| Threat | Defense |
|---|---|
| Malicious HTML in a chapter, notes or summary | DOMPurify, limited to otwarchive's sanitizer allowlist (tags, attributes, URL schemes; read from otwarchive's code and pinned to a commit in stage 7). Only sanitizer output may reach `{@html}`: an ESLint rule rejects any other use. |
| Script that gets past the sanitizer | The UI's CSP (below), with Trusted Types required, so the browser rejects HTML insertion that didn't go through the sanitizer's policy. Stage 3 verifies that Svelte's `{@html}` works with Trusted Types; if it doesn't, the doc is updated with the fallback before building on it. |
| Malicious work skin | The skin sanitizer parses the CSS with the browser's parser, keeps only style rules with otwarchive's allowed properties, drops every at-rule (`@import`, `@font-face`, ...), every `url()` and other loading function, and `position: fixed`, and puts the rules in `@scope` around `#workskin`, so they can't match anything outside it; a `contain: paint` frame keeps overlays inside the work. It is applied with constructable stylesheets (`adoptedStyleSheets`), so the CSP needs no `'unsafe-inline'` for styles. |
| Malicious SVG, tracking pixels | Images come only from our image route via `<img src>`, where SVG can't run script. The route already sends `nosniff` and a sandbox CSP. `img-src 'self'` blocks any external image a chapter references; the sanitizer rewrites mirrored image references to our route. |
| Token theft | Tokens live only in HttpOnly cookies, which JS cannot read. |
| CSRF | SameSite=Strict cookies, plus a `Sec-Fetch-Site`/`Origin` same-origin check and a required custom header on every state-changing request authenticated by cookie. |
| Clickjacking | `frame-ancestors 'none'` on the UI too. |

UI CSP (on `index.html` and the fallback, set by `internal/web/ui`):
`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self';
object-src 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'self';
require-trusted-types-for 'script'; trusted-types ao3mirror-html svelte-trusted-html`. The
SvelteKit build must not emit inline scripts (see "Build": the boot script is moved to a file,
and both the build and a Go test check the HTML).

### Auth in the browser

The cookie transport `bearerToken(r)` (`internal/web/api/runtime/bearer.go`) was left room for.

- **Opt-in per login.** The two routes that issue tokens, `POST /api/v1/auth/login/totp` and
  `/api/v1/auth/refresh`, take an optional `"transport"`: `bearer` (the default when omitted,
  so the CLI, `internal/apiclient` and other API clients change nothing) or `cookie`. With
  `cookie` the response sets the tokens as cookies and its body is a `CookieSession`
  (`transport`, `expires_in`, `refresh_expires_at`) with no token; the spec's 200 is a
  `oneOf` of it and `TokenPair`. Signup and reset confirm issue no tokens (the user logs in
  afterwards), so they don't take it.
- **Cookies.** `__Host-ao3mirror-access` and `__Host-ao3mirror-refresh`: `Secure`,
  `HttpOnly`, `SameSite=Strict`, `Path=/`, no `Domain`. Lifetimes are `Max-Age` (not
  `Expires`, so the client's clock doesn't matter): the access TTL, and until the session's
  refresh expiry. The server is the only one that sets or clears them: a cookie JS can write
  can't be HttpOnly. They are not an OpenAPI security scheme (that would change the generated
  client's security source); the spec describes them in prose (the Transport schema).
- **Refresh.** The UI calls `POST /api/v1/auth/refresh` with `{"transport":"cookie"}` and no
  token (on a 401, or shortly before `expires_in`). The browser attaches the refresh cookie,
  the server rotates both cookies, and the UI retries the request. Reuse detection works
  unchanged and has no grace window, so **two refreshes with the same cookie end the
  session**: stage 5 must single-flight refresh across tabs (Web Locks API,
  `navigator.locks.request`), and after taking the lock first retry the request, since another
  tab may already have refreshed (the cookies are shared).
  As built (stage 5a, `apiFetch`): only a 401 `unauthorized` triggers it (other 401s, such as
  `invalid-credentials` from a login step, are answers, not a lost session); there is no
  refresh ahead of `expires_in`, since the first 401 after expiry costs one extra round trip.
  Under the lock it retries, then refreshes, then retries once more. A refused refresh (401)
  fires `onSessionLost`, which the layout turns into the redirect to login (5b); any other
  refresh failure (429, 5xx) hands the caller the original 401 without it. Every request gets
  the reveal param, and every method but GET/HEAD the CSRF header. Problems are branched on
  by their type's slug (`problemSlug`, `src/lib/api/problem.ts`), never the detail.
- **Logout** revokes the session and, when it was signed in by the access cookie, clears both
  cookies (`Max-Age=0`).
- **CSRF.** A request carrying either session cookie must send `X-Ao3mirror-Csrf: 1` on every
  method except GET/HEAD, and be same-origin: `Sec-Fetch-Site: same-origin`, or without that
  header an `Origin` naming the request's host; otherwise 403 `forbidden`. A cookie-transport
  login or refresh needs the same, checked before anything is spent (a challenge try, a
  refresh token). Go's CrossOriginProtection still runs first on every unsafe request. Bearer
  requests (no cookies) are unaffected. `Authorization` together with the access cookie is 400
  `bad-request` (ambiguous); the refresh cookie alone never signs a request in.
- **Admin socket** drops the `Cookie` header, so there is no cookie transport there.
- **Logs:** `auth` as before, plus `auth_transport` (`bearer` or `cookie`); never a token.
- **Invite and reset links** (`{api.public_url}/signup#token=…`, `/reset#token=…&scope=…`)
  land on UI pages that read the fragment, so the token never reaches the server's logs or
  Cloudflare.

## Stages

Stages 1–2 are Go only; 3 onwards add the UI. Each stage keeps `make check` green.

- [x] **0. This doc.** Plus the Part 4 row in `docs/plan.md` and the status line in CLAUDE.md.
- [x] **1. Cookie auth transport (Go).** "Auth in the browser": the `transport` member on the
  token-issuing routes, cookie set/rotate/clear, `bearerToken(r)` reading the access cookie,
  the CSRF check, problems for the new 403s, OpenAPI and `make generate`, tests in
  `internal/web/api` (cookie attributes, refresh rotation and reuse via cookie, logout clears,
  CSRF rejections, both-credentials rejection, bearer unchanged, admin socket ignores cookies).
- [x] **2. Static UI serving (Go).** See "Serving". `internal/web/ui`: embedded files, the placeholder, SPA
  fallback for non-`/api/` paths, correct content types, `nosniff`, the UI CSP, long cache
  headers for hashed asset names and `no-cache` for `index.html`. Mounted on the public
  listener only. The enforcer exemption is limited to these embedded files (fixed content, no
  store access) and needs the user's explicit approval. The all-routes leak test covers the
  UI routes.
- [x] **3. Frontend scaffold.** As built: see "Build" under Design. `web/` with SvelteKit static, TS strict, generated schema
  types and `reveal.gen.ts` (`go generate`, so `make generate` also refreshes them), ESLint
  (with the `{@html}` rule), svelte-check, Vitest, `npm audit`. `make ui`, `make build` running
  it first, `make check` running the frontend checks. Node added to `check.yml` and
  Dependabot config for npm. Verifies no inline scripts and Trusted Types with `{@html}`.
- [x] **4. Seeded fake server + Playwright harness.** As built: see "E2E harness" under
  Design. `ao3mirror dev ui-server` over `internal/e2eseed`, Playwright 1.65.1 starting it in
  global setup, `make ui-e2e` (part of `make check`; CI installs Chromium with `--with-deps`).
  First tests: the app (not the placeholder) loads with the UI CSP and no console messages, a
  deep link reaches the client router, Trusted Types refuse a raw `innerHTML`, the API answers
  same-origin. The guard blocks Claude starting `dev ui-server` (CLAUDE.md updated).
- **5. Login UI**, split in two PRs (agreed with the user 2026-11-25):
  - [x] **5a. Fetch wrapper.** `apiFetch`: the reveal param, the CSRF header, refresh and
    retry single-flighted across tabs, `onSessionLost` (see "Auth in the browser", "As built"),
    with Vitest tests against a fake cookie session, including concurrent requests and a
    second lock holder standing in for another tab.
  - [x] **5b. Login pages.** Two-step login (password, then TOTP or a recovery code), logout,
    the redirect to login on session loss (and back afterwards), the lockout, rate-limit and
    reveal-disabled messages, and Playwright tests (sign in both ways, wrong password, logout,
    a cleared access cookie refreshed, two tabs refreshing together without ending the session).
    As built: pages that need a session live in the `(app)` route group, whose layout checks
    the session (`getAccount`), shows the header (username, log out) and turns
    `onSessionLost` into `/login?next=<path>`; `/login` (and stage 6's signup and reset pages)
    sit outside it. `next` is followed only when it is a same-origin path outside `/api` and
    `/login` (`#lib/auth/next.ts`). Messages come from the problem slug
    (`#lib/auth/messages.ts`, unit-tested, reveal-disabled included: the e2e server always
    reveals); a 429 (the per-client limit or the username's backoff, which is the lockout the
    API exposes; a disabled account is indistinguishable from a wrong password) disables the
    button for `Retry-After`. The second step can't tell a wrong code from a spent challenge
    (both `invalid-credentials`), so it counts wrong codes and starts over after the API's 5,
    or when `expires_at` has passed; "Start over" is always offered. `ui-server` raises the
    login and refresh limits too. The e2e tests sign in with TOTP once (one code per 30 s
    step) and otherwise with a recovery code each, by index (`tests/login.spec.ts`); the
    two-tab test holds each refresh back 500 ms and asserts only one is sent, so it fails
    without the Web Lock (checked by removing it).
- **6. Signup and account pages**, split in two PRs (agreed with the user 2026-11-26):
  - [x] **6a. Account page.** Password change, regenerate recovery codes, sessions list with
    revoke, and the recovery-codes display 6b reuses (shown once, copy/download). As built:
    `/account` in the `(app)` group, linked from the header; its sections are components in
    `#lib/account/`. The API's `Session` gained `current` (the caller's own session; always
    false on the admin socket), so the list marks "This device", which has no sign-out button
    (Log out in the header ends it and clears its cookies). A password change remounts the list
    (`{#key}`), since it ends the other sessions. `#lib/auth/RecoveryCodes.svelte` lists the
    codes with Copy (`navigator.clipboard`) and Download (a `blob:` URL of a text file, built in
    memory and revoked when the codes go away); the codes are never stored. Messages: a
    signed-in change's 403 `forbidden` means a wrong current password or code
    (`describeFailure`'s `forbidden` text), and a 422 at `/password` shows the password policy
    (`passwordRefused`; the pointer is read, never the detail). `#lib/auth/cooldown.svelte.ts`
    is the Retry-After countdown, shared with the login page. Playwright
    (`tests/account.spec.ts`, one seeded account per test): signing another device out, a
    password change (mismatch, policy, wrong current password and its backoff, other devices
    signed out, the new password signs in), new recovery codes (copy, download, no console
    messages, an old code refused and a new one accepted).
  - [x] **6b. Signup and reset pages.** Invite signup from the fragment link (password policy
    messages, TOTP QR + text secret, confirm code, recovery codes shown once with
    copy/download), reset from link. The seed adds invite and reset links to the JSON line.
    As built: a reset link didn't say whether it replaces the password, so (asked 2026-11-26)
    admin reset links now end `&scope=password|totp|both` (`controllers.Auth.createInvite`, the
    `InviteURL` pattern and the spec); the server still checks the password against the
    invite's own scope, so the fragment is only a hint. `/signup` and `/reset` sit outside the
    `(app)` group. `#lib/auth/enroll.ts` reads the fragment (a malformed token or scope shows
    "incomplete link" and sends nothing), and `#lib/auth/TotpSetup.svelte` shows the new
    secret: a QR code (uqr 0.1.3, zero dependencies, encodes to a module matrix that
    `#lib/auth/qr.ts` draws as one SVG path, so no markup string reaches the page; dark on
    light in both themes), the otpauth URI as a link for a phone, and the key in groups of
    four with Copy. A pending signup or reset has no attempt limit, only its 15-minute expiry
    (then the page starts over) and `signup_per_hour`, which `ui-server` raises. The reset
    page takes the username for the recovery-codes download from the otpauth URI's label. New
    messages: a taken username (`already-exists`) and the username rule (422 at
    `/username`). Playwright: `tests/signup.spec.ts` (refusals, setup, wrong and right code,
    sign-in with the new account, invite used up), `tests/reset.spec.ts` (one test per scope,
    incomplete link, link used up), and screenshots of each step.
- **7. Sanitizers**, split in two PRs (agreed with the user 2026-11-26). Pure TS with heavy
  unit tests, including known XSS and CSS-injection payloads.
  - [x] **7a. HTML sanitizer.** otwarchive allowlist, image references rewritten to our route,
    external images dropped. As built: `#lib/sanitize/html.ts` (`sanitizeHtml(dirty,
    imageMap(work.images))` → `TrustedHTML`) runs its own DOMPurify 3.5.0 instance. The
    allowlist (`#lib/sanitize/allowlist.ts`) is otwarchive's `Sanitize::Config::ARCHIVE` plus
    `class` (CSS_ALLOWED, with UserClassSanitizer's class-name rule), read at otwarchive
    commit `452391b6` (2026-11-01); its media and embed sanitizers are left out (audio, video
    and iframes load from other hosts, which the CSP refuses). DOMPurify's attribute list is
    flat, so an `uponSanitizeAttribute` hook applies the per-element attributes and URL
    schemes: `a href` keeps ftp/http/https/mailto and `#fragment` links (AO3's footnotes),
    `blockquote`/`q` `cite` http/https, and a relative URL is resolved against AO3, where it
    was written. otwarchive's `rel="nofollow"` is not added (nothing indexes this mirror; the
    UI already sends `no-referrer`). An image whose src matches a downloaded `images` entry
    (both sides through the browser's URL parser, fragment dropped, as imagefetch stores
    them) gets `/api/v1/images/{sha256}` with the reveal param (`withReveal`, shared with
    `apiFetch`); any other image becomes a `span.ao3m-missing-image` note with its alt text,
    and only src values the call wrote survive. Trusted Types: DOMPurify's own fix for a
    strict CSP (`TRUSTED_TYPES_POLICY: null`, sanitizing inside your policy) can't work under
    `require-trusted-types-for`, since DOMPurify parses its input with `DOMParser`, itself a
    sink. So the `ao3mirror-html` policy passes strings through and is handed to DOMPurify; it
    never leaves the module, the CSP allows it once, and ESLint rejects `createPolicy`
    anywhere else. Tests run in headless Chromium (Vitest browser mode,
    `*.browser.test.ts`; `make web-browser` installs it for ui-check and ui-e2e): the
    allowlist, links and schemes, images, and ~65 XSS/mXSS/clobbering payloads, each checked
    for allowed elements and attributes only, a stable second pass, and nothing run when
    inserted live. Under the real CSP it is first exercised by stage 8's work page.
  - [x] **7b. Skin sanitizer.** Parse, scope under `#workskin`, drop (see "Security model"),
    applied with `adoptedStyleSheets`. As built: `#lib/sanitize/skin.ts`
    (`sanitizeSkin(css)` → a `CSSStyleSheet`, or undefined when nothing survives or the
    browser lacks `@scope`). The browser's own parser reads the skin (a constructed sheet's
    `replaceSync`, which never loads `@import`), so there is no second parser to disagree with
    it. Only top-level style rules are kept (AO3's cleaner keeps only rule sets): every at-rule
    and nested rule is dropped. Each declaration, as the longhands the browser holds, must pass
    otwarchive's property allowlist (`#lib/sanitize/skin-allowlist.ts`: SUPPORTED_CSS_PROPERTIES,
    vendor-prefixed forms, and SUPPORTED_CSS_SHORTHAND_PROPERTIES matched anywhere in the name,
    as `legal_shorthand_property?` does) and WorkSkin's rules (no custom properties, no `var()`,
    no `position: fixed`), read at otwarchive commit `452391b6`. Its value regexes are not
    ported: the browser has already validated the value, so instead every function in it must
    be on a list of ones that load nothing (colors, math, gradients, transforms, filters,
    shapes, timing, counters, grid), which drops `url()`, `image-set()`, `cross-fade()`,
    `element()`, `paint()`, `src()`, `attr()` and `env()` (so skin images are not shown). The
    kept rules are copied through the CSSOM, never as text (`insertRule` of the parsed
    selector, one `setProperty` per declaration), into a new sheet's
    `@scope (.ao3m-skin-scope)`: its rules can only match elements below that element, and a
    selector without `:scope` or `&` is relative to it. Stage 8 renders
    `frame > .ao3m-skin-scope > #workskin`, where the frame (out of the skin's reach) has
    `contain: paint`, so an absolutely positioned or transformed element can't paint over the
    page. Tests (`skin.browser.test.ts`, Chromium) check the scope live against ~25 selectors
    aimed outside it, every at-rule kind, the property and function lists, and ~55
    CSS-injection payloads (loads, old script extensions, attribute reads, breaking out of a
    rule, overlays). Stage 8 checks that a skin's dropped `@import` logs nothing to the
    console.
- **8. Work page**, split in three PRs (agreed with the user 2026-11-27). Metadata and tags,
  chapter-by-chapter and full-work views, chapter navigation, notes and end notes, images, the
  work skin with the hide toggle, and the partial-series banner ("parts 3 and 5 are not
  mirrored"; the "mirror the whole series" action waits for Part 4b). A minimal home page
  listing works so there is a way in.
  - [x] **8a. Home page and work header.** As built: the home page (`(app)/+page.svelte`)
    lists every work as a blurb (`#lib/work/WorkBlurb.svelte`: title linking to the work,
    byline, fandoms, then warnings (bold), relationships, characters and additional tags as
    otwarchive's `blurb_tag_block` orders them, summary, a stats line), newest first, 20 a page with `?page=N`. The work
    page is `(app)/works/[id=id]`; SvelteKit 3's matchers live in one `src/params.ts`
    (`defineParams`), and `id` hands the page a number (`parseId`), so a non-ID segment is the
    router's 404 and an ID the mirror lacks is "This work isn't in your mirror." Like AO3, the
    metadata box comes first (`#lib/work/WorkMeta.svelte`: tag groups in AO3's order with its
    labels, language, series part, collections, stats), then a banner per partly mirrored
    series (`seriesGap`: the missing part numbers, else "N of its M works"), one for a
    deleted/hidden/restricted/unrevealed work and one for a listing-only work, then title,
    byline, summary, notes, the chapter list (plain until 8b links it) and end notes. Tags,
    series, creators and collections are plain text until their pages exist (Part 4b). Every
    HTML fragment goes through `#lib/work/WorkHtml.svelte` (`sanitizeHtml` with the work's
    `imageMap`; a blurb has no image list, so its images are dropped). The wording is in
    `#lib/work/meta.ts`, unit-tested. Playwright (`tests/work.spec.ts`, the seeded `works`
    account): the list and its link, the chaptered work's header and banner, the anonymous
    work, the hostile work's summary and notes under the real CSP (no payload runs, nothing
    logged), an unknown ID and a non-ID path.
  - [x] **8b. Reading.** Chapter-by-chapter and full-work views, chapter navigation, chapter
    summaries, notes and end notes, images, the `work-too-large` fallback to one chapter at a
    time. As built, after otwarchive's works/show and chapters/show (commit `452391b6`):
    `works/[id=id]/+layout.svelte` loads the work once and hands it (with its `imageMap`) to
    its views through `#lib/work/context.ts`, so moving between chapters fetches only the
    chapter. `/works/N` is the entire work (`getWorkChapters`) for a one-shot or with
    `?view_full_work=true` (AO3's param); a work of several chapters otherwise replaces it with
    its first chapter. `/works/N/chapters/P` is one chapter by position, as the API addresses
    it (`getChapter`; a one-shot's chapter has no AO3 ID, since AO3 renders its text without a
    chapter heading to read one from), with a `position` matcher bounded by the API's 100000. Both
    render `#lib/work/WorkReader.svelte`: the navigation (`ChapterNav.svelte`: Entire Work or
    Chapter by Chapter, previous/next from the chapter list so gaps are stepped over, a
    `<details>` chapter index; at the bottom previous/next and ↑ Top; previous/next land on
    `#workskin`, as AO3's do, while Chapter by Chapter and the index open at the top), the metadata and banners, then `#workskin` with the preface (title, byline,
    and on the first chapter the work's summary and notes, with AO3's "See the end of the work
    for notes" link), the chapters (`Chapter.svelte`: for a chaptered work, AO3's
    `chaptered?` rule, the heading, chapter summary and notes, then the text and chapter end
    notes) and on the last chapter the work's end notes. Inside `#workskin` the ids and classes
    are AO3's (`#chapters`, `.chapter#chapter-N`, `#chapter_N_endnotes`, `#work_endnotes`,
    `.preface.group`, `.notes.module`, ...), so 8c's skins find what they were written for.
    The look follows otwarchive's `14-group-preface.css`: a rule above each chapter preface
    group (where a chapter starts, and where its text ends before the end notes), a rule under
    each Summary/Notes heading, and the groups set in from the text on a wide screen; the
    afterword gets a rule above it too (AO3's has none), so the last chapter's end shows alike.
    8a's plain chapter list became the index. After a chapter loads, the URL's fragment is
    scrolled to (the router tried before the text was in). A `work-too-large` refusal replaces
    the entire-work view with the first chapter, its page state (`App.PageState.workTooLarge`)
    showing a note. Playwright (`tests/work.spec.ts`): chapter by chapter (images from the
    mirror and the queued one as a note, the index, both note jumps landing in view), the
    entire work (index fragments, ↑ Top, back to chapters), the too-large fallback (the 422
    answered by `page.route`, since seeding 16 MiB is too slow), the one-shot, the hostile
    work's chapter 2 payloads, and an unknown or out-of-range chapter; screenshots `work` (now
    chapter 1) and `work-entire`.
  - [x] **8c. Work skin.** The sanitized skin applied with `adoptedStyleSheets` in the
    `frame > .ao3m-skin-scope > #workskin` structure (7b), the "hide creator's style" toggle,
    and the check that a skin's dropped `@import` logs nothing to the console. As built: the
    work layout fetches the skin (`getWorkSkin`) once the work is there (so a missing work is
    one 404) and before the text shows (so it never shows unstyled first), sanitizes it, and
    hands it to the views through the work context (`Skin`: none, a sheet, or failed, which
    shows a note). An `$effect` adopts the sheet on `document` while the work is open and its
    style shown, and takes it off on leaving. `WorkReader` wraps `#workskin` in
    `div.skin-frame` (`contain: paint`, the containing block of anything the skin positions,
    and its clip) and the scope element, and above the navigation offers AO3's "Hide
    Creator's Style" / "Show Creator's Style" button when there is a skin; hiding lasts while
    the work is open, chapter to chapter (remembering it is stage 9's). A real texting skin
    showed why the markup inside `#workskin` must be AO3's and only AO3's: its bubble class was
    `.text`, which 8b's chapter-text wrapper (`div.text.module`) also had, so the whole chapter
    became one floated bubble. So the chapter text is now AO3's
    `.chapter > div.userstuff.module[role=article]`, a one-shot's text sits straight in
    `#chapters` (`div.userstuff`, no `.chapter`), summaries and notes are
    `blockquote.userstuff`, and any class of ours there starts `ao3m-`; a Playwright check
    fails on any other class in `#workskin` outside the work's own HTML. The same skin's
    bubble tails (a border beside a transparent content area) need the browser's
    `content-box`, which AO3 keeps; `app.css` restores it under `.ao3m-skin-scope`, below the
    page's border-box reset. Chrome logs a warning
    for each `@import` a constructed sheet refuses, so `sanitizeSkin` first renames `@import`
    to an unknown at-rule, which is dropped silently; it changes no rule's extent and protects
    nothing (a missed escaped `@import` is still refused, with a warning). The hostile seed's
    skin gained a `body` rule and an absolutely positioned `.escape` aimed above the work.
    Playwright (`tests/work.spec.ts`): the chaptered work's skin applies, hides, stays hidden
    across chapters, shows again and leaves with the work; the hostile skin keeps its colour,
    loses its image and fixed overlay, doesn't reach `body`, the escape is clipped by the
    frame (checked to fail without `contain: paint`), and nothing is logged; the one-shot has
    no toggle. Screenshot `work-style-hidden`.
- **9. Reader settings**, split in two PRs (agreed with the user 2026-11-30). Per device,
  IDs, numbers and choices only.
  - [x] **9a. Theme, text size, reading width.** Decided with the user: a System / Light /
    Dark theme (System by default), a "Settings" popover in the signed-in header, and a work
    skin shown unchanged in dark mode (skins assume AO3's white page, so some may read poorly
    on dark; "Hide Creator's Style" is the way out). As built: `#lib/settings/settings.ts`
    holds the three settings as short tokens (theme; text size 85–175 %; width narrow 32rem,
    medium 40rem, wide 52rem, full), parses localStorage's `ao3mirror.settings` (anything
    unknown is its default) and stores exactly those three keys. They are set on `<html>` as
    `data-theme`, `data-text-size` and `data-reading-width`, which `app.css` styles: its
    colours became `light-dark()` pairs, so `color-scheme` (the system's, or the theme's)
    picks them all, form controls included. `#lib/settings/settings-boot.js`, a classic script
    in `app.html`'s head (a file, since the CSP allows no inline script), copies the stored
    tokens there before anything paints; it takes any short lowercase token and leaves deciding
    which are real to the app (a Vitest runs it in `node:vm` against `applySettings`). It isn't
    in Kit's `static/` (copied unhashed, so it would be revalidated on every load): the build
    wrapper (`scripts/externalize-boot.js`, `hashScript`) writes it to
    `_app/immutable/settings-boot.<hash>.js` and points `app.html`'s
    `<script src="/settings-boot.js">` at it, so it is cached a year like every other asset.
    (`vite dev` doesn't run the wrapper, so there the script 404s and the settings apply once
    the app starts.) The panel's "Reset to defaults" puts all three back.
    `state.svelte.ts` keeps them as shared `$state`; the root layout's `syncSettings` applies
    and stores each change and takes other tabs' (the `storage` event). `ReaderSettings.svelte`
    is the panel (a native `popover`, anchored under its button). The text size is the
    `.skin-frame`'s font size, so the work text and a skin's relative sizes scale while the
    navigation and metadata keep the UI's; the width is `--reading-width` (the work page and
    the home page). Playwright (`tests/settings.spec.ts`, seeded account `settings`): the theme
    over a light and a dark system, stored as the three keys only and on `<html>` when
    `<body>` first appears after a reload; the text size's steps, ends and reload; each width;
    a change in one tab reaching another; the reset; the boot script served hashed and
    immutable. Screenshot `work-settings`.
  - [x] **9b. Remembered position.** Per work: the chapter position and scroll fraction (IDs
    and numbers only), and a way back to it. Decided with the user (2026-11-30): saving is
    manual only, so skimming a work to see how long it is never moves the saved place. A
    floating "Save my place" button (bottom-right, while a work's text is shown) saves the
    chapter at the top of the screen, the block of its text there and how far into it (so it
    stays on the same paragraph when the width or text size changes; asked 2026-11-30), and
    the view (chapter by chapter, or entire work).
    The way back is offered, never jumped to: the work's opening views (its first chapter, the
    entire work, a one-shot) show a banner, "Your saved place: Chapter 5, about 40% through",
    with Continue reading and Forget my place, and the home page's blurb of a work with a
    saved place gets a Continue link and a Forget button. The Settings popover gets "Forget all
    saved places". Finishing a work is nothing special: the place stays where it was saved.
    Kept in localStorage (`ao3mirror.places`: work ID → view, position, chapter fraction,
    anchor, saved time), the 500 most recently saved, and synced across the device's tabs. As
    built: the anchor (`#lib/place/anchor.ts`) is a path of child indices from the chapter's
    text (`div.userstuff`) down to the block at the top of the screen, going into wrapper
    blocks (some works wrap their whole text in one div) but not inline elements, up to 8
    deep, and the fraction of that block's span, which runs to the next block's top so a line
    in the margin between paragraphs comes back exactly. The work's HTML is the same at any
    width or size, so the path names the same paragraph; a fraction of the whole chapter drifts
    instead (images, rules and short paragraphs don't reflow in step with the text). The
    chapter fraction stays as the fallback, for a top of screen in the chapter's heading or
    notes, or a path the text no longer has (mirrored again with changes). Indices only, never
    content. `#lib/place/places.ts` parses (anything malformed is left out; a malformed anchor
    alone is dropped), caps and serializes the places (exactly the known fields) and holds the
    arithmetic (`placeAt`, `scrollDelta`), unit-tested; `anchor.browser.test.ts` checks
    anchors against real layout (the same paragraph after a width change, wrappers, inline and
    boxless children, the gap between paragraphs, paths that no longer resolve).
    `state.svelte.ts` keeps them as shared state, each change a read-modify-write
    of storage so another tab's change isn't lost, and the root layout's `syncPlaces` takes
    other tabs' (the `storage` event). `WorkReader` measures each loaded chapter's element
    (`#chapter-N`, or a one-shot's `#chapters`, so nothing of ours goes inside `#workskin`). A
    Continue link (`#lib/place/links.ts`) is the place's view with `?resume=1`; the reader, once
    the text is in, waits for the chapter images (at most 3 s, so a late image can't move the
    text) and a frame (after the router's own scroll), scrolls there, and takes the param out
    with a shallow replace, so a reload stays where the reader has got to. Each Continue asks
    once (`afterNavigate`, plus the URL the reader mounted at, since arriving from another page
    it mounts after the work loads) and an effect answers once the text is in. Not part of
    loading, since a Continue to the view already shown loads nothing, and not read from
    `page.url`, which a shallow replace leaves holding the param, so a second Continue there
    changed nothing and didn't scroll (found by the user; the one-shot test continues twice).
    `#lib/place/PlaceOffer.svelte` is the banner; `WorkBlurb` has the home page's link and
    Forget; Settings has "Forget all saved places", which asks first. Playwright
    (`tests/places.spec.ts`, seeded account `places`): saving stores numbers only and Continue
    from the blurb and the banner lands at the same fraction, the same paragraph after Narrow
    and a larger text size (chapter 1, whose images and list make the chapter fraction land
    40% off; checked to fail without the anchor), a later chapter offers nothing,
    the param is gone after a reload; scrolling without saving stores nothing; the entire
    work's place continues in the entire work; a one-shot; forgetting from the banner, the
    blurb and Settings (with its Keep them); another tab's blurb updating. Screenshots
    `work-place-saved`, `work-place-offer` and `home-place`.
  - **9c. Currently reading.** (Asked by the user 2026-11-30, as a follow-up to 9b.) A page
    listing the works this device has a saved place for, most recently saved first, each as a
    blurb with its Continue link and Forget, linked from the header. Decided with the user
    (2026-11-30), in two PRs:
    - [x] **9c-a. Works by ID (Go).** `GET /api/v1/works` takes `ids`, 1 to 100 distinct work
      IDs as one comma-separated value (`style: form, explode: false`; the API refuses
      repeated names and caps a request at 32 values, so not `ids=1&ids=2`). Not QUERY, whose
      shared search rate limit a page of the reading list shouldn't spend, and not a new
      route. The sort and paging still apply, and IDs the mirror lacks are left out of the
      items and the total. The scoped works lists (tag, creator, collection) don't take it.
      As built: `model.WorkFilter.IDs` (at most `MaxWorkFilterIDs`, 100) is a primary key
      `IN` in `workWhere` (a plan test checks it reads by primary key under every sort), and
      `runtime.Params.IDList` parses the list (`DetailIDList`). Orval's client sends an array
      as `ids=1%2C2`, which decodes to the same list.
    - [x] **9c-b. The page.** `/reading`, "Currently reading" in the header. The places sorted
      by saved time, paged on the client 20 at a time (`?page=N`, like the home page), so a
      page is one `listWorks({ ids, per_page: 20 })`, its items put back in saved order. Each
      blurb gets its saved place ("Chapter 5, about 40% through", when saved), Continue and
      Forget. A place whose work isn't in the mirror keeps its position as "Work N is no
      longer in your mirror" with the saved date and Forget; nothing is forgotten
      automatically. The page count and each page's rows come from the saved places, never
      from the API's `total` (which leaves missing works out), so a page with a missing work
      still has 20 rows and the paging doesn't shift. A page only ever sends its own 20 IDs,
      so the API's 100-ID cap never binds, even at 9b's 500 places; a future view needing
      every place at once would split the IDs into requests of 100, sent in parallel (at most
      5).
      As built: `placesPage` (`#lib/place/places.ts`, unit-tested) sorts and pages the places
      (ties by work ID; a page past the end shows the last, so forgetting the last page's
      places never leaves it empty). The page keeps the blurbs it has fetched by ID (null for
      a work the mirror left out) and asks only for the rows it lacks: the whole page on
      arrival, then, after a Forget, just the row moved up from the next page; going back to
      a page already seen asks for nothing. A failed request shows the error with Try again.
      `WorkBlurb`'s `savedTime` adds ", saved <date and time>" to its place line
      (`formatTime` now also takes epoch ms). Playwright (`tests/reading.spec.ts`, seeded
      account `reading`, places written straight to storage): the order, a missing work's
      row and its Forget, the blurb's place line and Continue link, one request per page with
      exactly its IDs, a Forget asking only for the moved-up row while the page keeps 20
      rows, paging both ways and past the end, and the empty page. Screenshot `reading`.
- [x] **10a. EPUB of a work.** Built in the browser (EPUB 3) from the revealed work and
  chapters, sanitized the same way, images included, skin left out. Decided with the user
  (2026-12-02): **fflate** 0.8.3 instead of JSZip, whose last real release was 3.10.1 (2022;
  3.10.2 is a metadata republish) and which pulls in pako 1, readable-stream 2, lie and
  setimmediate; fflate has no dependencies, keeps the entries in the order given and stores an
  entry uncompressed on request (both checked in its `zipSync` source), which OCF needs for
  `mimetype`. **Raster images only**: JPEG, PNG, GIF and WebP, recognised by their bytes (never
  the stored Content-Type); an SVG or anything else gets the page's "[Image not mirrored]"
  note, since some e-readers run an SVG's script. **The button** sits with "Hide Creator's
  Style" in a row of the work's actions above the chapter navigation (so a one-shot, which has
  no navigation, gets it too), shown when the work's text is mirrored.
  As built: `#lib/epub/download.ts` fetches the chapters (`getWorkChapters`, or one
  `getChapter` at a time after a 422 `work-too-large`, as the reader falls back), then each
  downloaded image once (`getImage`; a 404 is left out), builds the book and saves it through an
  object URL and `<a download>` (`epubFilename`: the title without characters file systems
  refuse, cut at 100 graphemes, else `work-<id>`). `apiFetch` now hands a success that isn't
  JSON over as a Blob, as the generated types always said (it used to JSON-parse an image).
  **Laid out as AO3's own download** (asked by the user 2026-12-02), read from otwarchive:
  AO3 renders `app/views/downloads/show.html.erb` (preface, chapters, afterword) in the
  `barebones` layout and has Calibre's `ebook-convert` split it at the preface, each chapter
  and the afterword (`DownloadWriter`, its `--chapter` XPaths), adding
  `public/stylesheets/ebooks.css`. So the book's pages have the templates' elements, ids,
  classes and words (`#preface` with its hidden `h2.toc-heading`, the "Posted originally on
  the Archive of Our Own at …" message, `.meta dl.tags` with Tag::VISIBLE's types only and
  "Additional Tags", AO3's four stats (Published, Updated/Completed, Words, Chapters; not the
  kudos, hits, comments and bookmarks the page shows), `h1`, `.byline`, "Summary" and "Notes"
  as plain paragraphs, `.endnote-link`; `#chapters.userstuff` with `div.meta.group` and
  `h2.heading`, or a one-shot's hidden title heading, and `#endnotesN`; `#afterword` always,
  with `#endnotes` and "Please drop by the Archive and comment…" linking to the work's AO3
  comment form), and `style.css` is the layout's styles followed by `ebooks.css`, plus
  ebook-convert's default 5pt page margins. Except the layout's `.meta h2 { page-break-before:
  always }`: ebook-convert splits the book into files at those headings, and ours are files
  already, so a break at each chapter page's top offset the jump to it from the contents
  (found by the user in an e-reader). **Open:** in Okular (scrolling), a jump from the
  contents still lands about half a page off, above or below the chapter's start. Calibre's
  viewer jumps to each chapter correctly, so this looks like Okular's. On hold
  (2026-12-02) until AO3's EPUB downloads are back, to compare one in Okular. If
  AO3's lands right, the candidates are contents entries pointing at an anchor on the
  chapter heading (if Calibre does that; check its code), and images without a width and
  height (read from their bytes) moving the text as they load. The table of contents is Preface, each chapter's
  heading (a one-shot's title) and Afterword, in `nav.xhtml` and in an EPUB 2 `toc.ncx` (as
  Calibre writes), which older e-readers jump between chapters with. The metadata is what
  AO3 passes ebook-convert: the creators as one name (`Download#authors`, sorted), publisher
  "Archive of Our Own", the subjects "Fanworks" then the tags, the revised date, and the
  first series (Calibre's `calibre:series` meta and an EPUB 3 collection). Left different:
  `dc:language` (below), tags and series as text rather than AO3 links, a one-shot's
  chapter end notes kept (AO3's one-shot page drops them), and the "[Image not mirrored]"
  note.
  `#lib/epub/build.ts` writes `mimetype` (first, stored), `META-INF/container.xml`, and in
  `OEBPS/` the package document, `nav.xhtml`, `toc.ncx`, `style.css`, `preface.xhtml`,
  `chapter-N.xhtml`, `afterword.xhtml`, and `images/<sha256>.<ext>` for the images a page
  uses. (`workStats` moved from `WorkMeta` into `meta.ts` along the way.) Every page is an
  XHTML document built with the DOM and written by
  XMLSerializer, so nothing is spliced into markup by hand; the work's HTML goes through
  `sanitizeFragment` (the page's sanitizer and allowlist, returning an inert fragment, with
  images pointing into the book). Before writing, `<a name>` becomes an id (XHTML has no
  `name`; footnote links point at them), a repeated id is dropped, and characters XML can't
  hold are removed (control characters the HTML parser passes, lone surrogates). The AO3
  address is the identifier and source, the summary the plain-text description.
  `dc:language` is `und`: the mirror stores the language's name ("English"), not its
  code; storing AO3's `lang` would need the parser, store and API. Progress ("Fetching the
  images (2 of 5)…") is a polite live region, not `role=status`, which "Save my place" has.
  Tests: `files.test.ts` (signatures, names), `build.browser.test.ts` (the zip's first entry,
  well-formed XML, manifest and spine, metadata, AO3's preface, chapters, one-shot and
  afterword, both tables of contents, the stylesheet, images and notes, sanitizing,
  XML-illegal characters, ids); Playwright (`tests/epub.spec.ts`,
  seeded account `epub`): the chaptered work's pages and PNG (named by its SHA-256) with the
  SVG and the queued image as notes and no skin, the hostile work's payloads absent, a
  one-shot, the chapter-at-a-time fallback, and a failure with Try again. Screenshot
  `work-epub-saved`.
- [x] **10b. EPUB of a series.** The mirrored works in order, one EPUB, with a note on missing
  parts. Decided with the user (2026-12-02): every part the mirror lacks is listed in the
  series preface **and** has a short page of its own in reading order, so the gap shows where
  it is. The button goes on the work page, beside each "Part N of <series>" in the metadata
  box (no series page until Part 4b, where it moves to). Two PRs:
  - [x] **10b-a. Reusable work pages (refactor).** `build.ts` builds a work's pages (preface,
    chapters, afterword) as a section under a file-name prefix, with a table of contents that
    nests, and the images shared by SHA-256. A work's EPUB uses no prefix and one level, so its
    files and the 10a tests stay the same.
    As built: `workPages` (with a `WorkPages` prefix), `TocEntry` (nav.xhtml nests `ol`s,
    toc.ncx nests `navPoint`s numbered in reading order, `dtb:depth` from the tree), `BookMeta`
    (what the package document says), `ImageUse` (the images, a sanitizer per work, the ones
    used) and `bookFiles`/`zipBook` for the assembly. Checked byte for byte: a work's files
    and zip were the same before and after, for three fixture books.
  - [x] **10b-b. The series book.** `downloadSeriesEpub`: `getSeries`, then every page of
    `listSeriesWorks` (100 a page), then `getWork` for each listed work and its chapters as
    10a fetches them, then the images of every work once. The parts in order: a mirrored work
    (fetched, with chapters) at its part number, and a placeholder for each of the series'
    `missing_positions` (part numbers no fetched work has) and for a fetched work without
    text; unknown part numbers last, as `listSeriesWorks` orders them. A placeholder links to
    the work on AO3 when a listed blurb has that part number, else to the series. The book:
    a series preface (after AO3's series page: "Posted originally on the Archive of Our Own
    at <series URL>", title, creators, Begun/Updated, Words, Works, Complete, Description,
    Notes, then the parts with the missing ones marked), then each work's 10a pages under
    `wN-` (`w1001-preface.xhtml`, `w1001-chapter-3.xhtml`, …) or a placeholder page
    `part-N.xhtml`. The contents nest each work's pages under its title (`nav.xhtml` and
    `toc.ncx`, depth 2). Metadata: the series URL as identifier and source, the series title
    and creators (sorted, as AO3's `Download#authors`), "Fanworks" then each work's tags once,
    the series' updated date, its description as plain text; no `calibre:series`. Saved as
    the series title (`epubFilename`, else `series-<id>`). The button shows when the series
    has a mirrored work (`works_mirrored` > 0), with the same progress, outcome and Try again
    as 10a (the progress names the work: "Fetching part 3's chapters…"). Tests: build tests
    for the series book; Playwright on the seeded series 2001 (parts 1 and 3 mirrored, 2 and
    4 placeholders).
    As built: `#lib/epub/series.ts` `seriesSlots` (pure, unit-tested) orders the parts from the
    series and its listing; only works the listing shows as fetched (`last_fetched_at`) get a
    `getWork`, and a blurb-only work is a placeholder with its title, standing in for its part
    number. A placeholder without a part number is `w<id>-missing.xhtml` (`part-x<n>` if two
    gaps share a number). In the preface and contents a part is "Part N: <title>", a gap marked
    "(not in the mirror)" or "(its text isn't in the mirror)". The series' own HTML has no
    mirrored images, so any image in it is the not-mirrored note. A series with no work text
    at all fails with a message rather than saving an empty book. `EpubButton` takes a label
    and the download to run; the series button is described by its "Part N of <series>" line.
    `epubFilename` takes the fallback name. Screenshot `work-series-epub-saved`.
- [x] **11. Release workflow.** GoReleaser on tags: UI build, cross-compiled binaries,
  checksums, GitHub release.
  As built: `.goreleaser.yaml` runs `make ui` as a before hook, then builds `ao3mirror` for
  linux and darwin, amd64 and arm64 (`CGO_ENABLED=0`, `-trimpath`, `-s -w`, the version from
  the tag into `internal/version.Version`, file times from the commit), one `tar.gz` each with
  `LICENSE`, `README.md` and `ao3mirror.example.yaml`, and `checksums.txt` (SHA-256). No
  Windows: the scraper's run lock uses `syscall.Flock` (`cmd/ao3mirror/run.go`), which
  doesn't build there. `.github/workflows/release.yml` runs on a `v*` tag: the check workflow
  first (`check.yml` gained `workflow_call`; its `push` is now branches only, so a tag runs it
  once), then GoReleaser (no build caches) publishes the release (a `-rc.N`-style tag makes a
  pre-release), and `actions/attest-build-provenance` attests every archive in
  `checksums.txt`. `check.yml` also runs `goreleaser check`, so a broken config fails before
  a tag. Locally: `make release-check`, and `make release-snapshot` (archives into `dist/`,
  publishes nothing). GoReleaser is a `go tool` in go.mod (the Makefile and both workflows run
  `go tool goreleaser`), so Dependabot keeps it current; it adds many indirect requirements to
  go.mod, none of them in the binary's build beyond minor bumps of shared modules.

### Part 4b — browse, search, sources

Browse and search (tag, fandom, series, creator and collection pages; AO3-style sort and
filter; QUERY search), "mirror this URL" (source add), read-only sources/jobs/status pages, and
opening a pasted AO3 link (work, chapter, tag, series, creator, collection) at its local page.
Same workflow as Part 4: one PR per stage, `/clear` between, the session stops for review.

#### Decisions made with the user (2026-12-09)

| Topic | Decision |
|---|---|
| Source management | Read-only. Sources, jobs and status are view-only pages; the UI's one write is adding a source (`POST /sources`). Pause, resume, cancel, confirm, refresh, edit and delete stay admin-socket (CLI) only; a large add waiting for confirmation shows the `ao3mirror source confirm <id>` command to run. |
| Pasted AO3 links | One box that opens the local copy when it is mirrored and offers to mirror it otherwise. A new Go route parses the URL with `ao3url` (one parser, no TypeScript port) and returns the local IDs. Covers AO3 chapter links (`/works/N/chapters/C`, `/chapters/C`) through the stored chapter IDs. |
| Search state | In the URL query string, so Back, reload and bookmarks work. A reload sends it to `serve`, whose UI chain logs only the route `/*`, and through Cloudflare, which already sees API bodies. Tags are in it as IDs, never names. |
| Filters | Everything `QUERY /works` takes, on every works list (all works, tag, creator, collection): `q`, sort and direction, include/exclude tags (a name picker over `QUERY /tags`), complete, crossover, single chapter, fetched, language, statuses, the five count ranges, revised and published dates. |

#### Design

- **Pages** (all in the `(app)` group, so all need a session):

  | Path | Shows | API |
  |---|---|---|
  | `/` | every work, with sort and filter | `GET` / `QUERY /works` |
  | `/series/[id]` | series header, parts in order, series EPUB, mirror | `GET /series/{id}`, `/series/{id}/works` |
  | `/tags/[id]` | tag header and relations, its works with sort and filter | `GET /tags/{id}`, `GET` / `QUERY /tags/{id}/works` |
  | `/tags` | tag search (name, types, canonical) | `QUERY /tags` |
  | `/media`, `/media/[id]` | fandoms by medium, as AO3's Fandoms menu | `GET /media`, `/media/{id}/fandoms` |
  | `/creators/[id]`, `/creators` | a creator's works; creator search | `GET /creators/{id}`, `GET` / `QUERY /creators/{id}/works`, `QUERY /creators` |
  | `/collections/[id]` | a collection's works | `GET /collections/{id}`, `GET` / `QUERY /collections/{id}/works` |
  | `/sources`, `/sources/[id]` | sources, one source and its jobs | `GET /sources`, `/sources/{id}`, `/jobs?source_id=` |
  | `/sources/new` | add a source (`?url=` prefills it) | `POST /sources` |
  | `/source-adds/[job_id]` | where a queued add stands (a reload keeps it) | `GET /source-adds/{job_id}` |
  | `/jobs`, `/jobs/[id]` | jobs with state/kind/source filters; one job | `GET /jobs`, `/jobs/{id}` |
  | `/status` | daemon, queue and progress overview | `GET /status` |

- **Navigation.** A second header row (wrapping on phones): Works, Fandoms, Tags, Creators,
  Sources, Status. The "Open an AO3 link" box sits on the home page and on `/sources/new`, not
  in the header. Every tag, creator, series and collection name in a blurb or work header
  becomes a link as its page lands (they are plain text today: `WorkMeta`, `Byline`).
- **Works lists** share one component: the blurbs, the total, a pager that keeps the other
  query params, loading and error states, and the "Sort and filter" panel (collapsed on phones,
  beside the list on wide screens, as AO3's sidebar). With no filter set the list uses the
  `GET` route; otherwise `QUERY` (the search rate limit, `search_per_min` 30 by default).
  Search runs on submit only, never per keystroke.
- **Filter state** is a pure TS module (`#lib/search/`, unit tested): URL params ⇄ the
  `WorkQuery` body. Param names: `q`, `sort`, `direction`, `tag` and `exclude_tag`
  (repeated IDs), `complete`, `crossover`, `single_chapter`, `fetched` (`1`/`0`), `language`,
  `status` (repeated), `words_min` … `bookmarks_max`, `revised_from` … `published_to`, `page`.
  Its caps are the API's (20 tags each, 256-rune `q`, ranges, `best_match` only with `q`), so
  a URL it accepts never gets a 422; a value it rejects is dropped and the URL rewritten
  (`replaceState`) with a short notice. A 422 or 400 that still comes back is shown through
  `describeFailure`.
- **Tag picker.** Typing a name (2+ characters, 300 ms debounce) runs `QUERY /tags` with the
  name, at most 10 results, canonical first; picking one adds its ID. Chosen tags show as
  chips with their names, loaded for the URL's IDs by `QUERY /tags` with a new `ids` filter
  (stage 14b-1). The picker and the searches share the search budget; a 429 shows "Searching
  too fast, try again in a moment" with `Retry-After`. If that proves too tight in use, the
  user raises `search_per_min` (no separate budget planned).
- **Mirror flow** (`/sources/new`): the URL, plus order, priority and poll interval under
  "More options". `201` (a single work) opens the work page; `202` goes to
  `/source-adds/[job_id]`, which polls `GET /source-adds/{job_id}` (every 3 s while visible,
  stopping on a final state) and links the source when done; `409 already-exists` links the
  existing source (its `Location`); a source left `pending_confirm` shows its size estimate
  and the CLI confirm command. "Mirror this on AO3" buttons on the series, tag, creator and
  collection pages open `/sources/new?url=<mirror_source_url>`.
- **Seed.** `internal/e2eseed` grows as stages need it, lorem and fixture names only: tag
  relations (a medium over the fandom, a meta and a sub tag, a synonym), a second creator
  pseud and collection, enough blurb-only works to need a second page (existing tests that
  count works move to the seeded constants), sources in each state with jobs, a done and a
  queued source add, and one waiting for confirmation. `ui-server` runs no scheduler, so
  seeded jobs stay as seeded.

#### Stages

- [x] **12. This plan.** Plus the status line in CLAUDE.md.
- [x] **13. Browse pages.**
  - [x] **13a. Works list component (refactor).** The home page's list and pager become
    `#lib/works/WorkList.svelte`, taking a loader `(page) => Promise<WorkList response>`; the
    pager keeps other query params. No visible change. As built: the loader is
    `(page, perPage) => Promise<listWorksResponse>` (every works-list route's response has the
    same shape) and the empty-list text is an `empty` snippet; a new `load` fetches again, and
    only the latest fetch's answer shows. The pager is `#lib/works/Pager.svelte`, which the
    reading page uses too, over `#lib/works/paging.ts` (`currentPage`, `pageCount`,
    `pageHref`, unit-tested). Playwright checks the home pager keeps other params, with the API
    answer's total raised (the seed has 4 works).
  - [x] **13b. Series page.** Header (title, creators, summary and notes through
    `TrustedHtml`, dates, words, bookmarks, complete, "N of M parts mirrored", missing parts),
    the parts in order (blurbs; a placeholder line for a known but unfetched part), and the
    series EPUB button, which moves here from `WorkMeta` (the work's series line links here).
    As built: `/series/[id=id]` loads every stored work (`#lib/series/works.ts`, shared with
    the series EPUB) and orders them with the EPUB's `seriesSlots` (`#lib/series/parts.ts`,
    unit-tested): a blurb for each stored work, blurb-only ones marked "text not mirrored
    yet", and "Part N: not in your mirror." for each missing part number. The list pages
    client-side, 20 parts a page, through the shared pager. AO3's counts (words, works,
    complete, bookmarks) show only once the series page was fetched; "Mirrored: 2 of 4 works"
    always, with the work page's partial-series banner. The work page's series line and its
    banner link here. Playwright (`tests/browse.spec.ts`, a new seeded `browse` account)
    covers the page, paging (with the API's missing parts raised), the links and a 404.
  - [x] **13c. Tag page.** Header (type, canonical or not, "made a synonym of" link, parents,
    meta tags, sub tags, synonyms and children as linked groups with "and N more"), then the
    tag's works (`GET /tags/{id}/works`). Tags in `WorkMeta` and blurbs link here.
    As built: `/tags/[id=id]` follows AO3's tags/show wording and order ("This tag belongs to
    the Fandom Category. It's a canonical tag.", Mergers, then parent tags, tags with the same
    meaning, metatags, subtags and child tags), from `#lib/tags/relations.ts` (unit-tested). A
    group is labelled with its type only where the relation mixes types or isn't the tag's
    own; a tag whose AO3 page wasn't read gets a banner saying its relations aren't known. The
    works list is the shared `WorkList` over `GET /tags/{id}/works`. The seed records tag info
    (`seedTags`): Fixture Fandom has a medium, a meta tag, a sub tag (Fixture Sub Fandom, on
    the hostile work), a synonym and a child (Fixture Character A); `Seeded.tags` gives their
    IDs by name. Playwright covers the page, the synonym and sub tag pages, the links from a
    work and a blurb, "and N more" (with the API's total raised) and a 404.
  - [x] **13d. Creator and collection pages.** Header (pseud and user / title and name, works
    count) and works. `Byline` and `WorkMeta`'s collections link here.
    As built: `/creators/[id=id]` shows the pseud, with "A pseud of <login>." when the login
    differs, and `/collections/[id=id]` the title and "Collection name: <name>"; the works
    count is the shared `WorkList`'s total, over `GET /creators/{id}/works` and
    `GET /collections/{id}/works`. Every creator in a byline (blurbs, the work page, the
    series page) links to their page, and a work's collections to theirs. The seed already
    had what the pages need (a co-created work with a second pseud, in a collection), so it
    is unchanged. Playwright covers both pages from their links, the pseud line and 404s;
    the `browse` account's ten recovery codes are now all used, so 13e's tests need another
    account.
  - [x] **13e. Fandoms.** `/media` (each medium, its top five fandoms, "all N fandoms") and
    `/media/[id]` (fandoms by name or uses, paged; each links to its tag page). The header
    nav row arrives here.
    As built: `/media` lists the media (50 a page), each heading linking to its fandoms, its
    top five as "Name (uses)" (`#lib/tags/TagUses.svelte`, which adds "not canonical" for a
    fandom known not to be), and "All N fandoms" only when there are more than five.
    `/media/[id=id]` is "<Medium> Fandoms" (the name from `GET /tags/{id}`; a tag that isn't a
    medium gets the 404 text), "Sort by: Name Uses" as links (`?sort=uses`,
    `#lib/tags/sort.ts`, unit-tested, for 14d's `/tags` too; a new sort goes back to page 1),
    then the fandoms 100 a page. The pager takes its links' words (Previous/Next here; Newer/
    Older stays the default). The header's second row (`nav` "Browse") has Works and Fandoms,
    the current one marked; the other links join as their pages land. The seed gives
    `Seeded.tags["Fixture Media"]` and a new `fandoms` account. Playwright
    (`tests/fandoms.spec.ts`) covers the nav, both pages, sort and paging (with the API's
    totals raised), the links to tag pages and 404s.
- [x] **14. Sort, filter and search.**
  - [x] **14a. Filter state and the simple filters.** The `#lib/search/` module and the panel
    with `q`, sort, direction and the yes/no/either filters, on every works list (`GET` →
    `QUERY` when filtered).
    As built: `#lib/search/works.ts` (unit-tested) parses and writes the params; it ports the
    API's search-text rules (`searchTerms`, the same cases as `internal/searchquery`'s tests),
    so a `q` the API would refuse is caught first. `WorkList` takes `list` (GET, which also
    takes sort and direction, so a sort alone stays off the search rate limit) and `query`
    (QUERY) routes and reads the URL itself; a link with unusable params is rewritten without
    them (`goto` with `replace`) and a note names them. The panel
    (`#lib/works/WorkFilters.svelte`) follows AO3's sidebar wording: Sort by (Best Match
    disabled without search text, shown as the default once there is some), Direction (back to
    the sort's default when the sort changes), Completion status, Crossovers, Mirrored text
    (`fetched`), Only single-chapter works and Search within results; defaults are left out of
    the URL. It sits beside the list once the list is 44rem wide (a container query; list pages
    widen to `--list-page-width`), and behind a Filters button otherwise. A 429 says "Searching
    too fast" with the wait. orval 8.52.0 left `page` and `per_page` out of every QUERY
    operation's URL, so QUERY lists were stuck on page 1; `orval.config.ts` gives those six
    operations a serializer (`src/lib/api/params.ts`, tested against the generated URLs) until
    orval writes them itself. Playwright (`tests/filters.spec.ts`, a new seeded `filters`
    account) covers GET vs QUERY, Back, Clear filters, search, a rewritten link, QUERY paging on
    a tag page, a 429 and the phone layout.
  - [x] **14b-1. `ids` on `QUERY /tags` (Go).** 1 to 100 distinct IDs, as `GET /works?ids`
    (9c-a); store, request, validation, leak sample, OpenAPI, `make generate`.
    As built: a body member, `TagQuery.ids` (`[]` is a validation error, as absent means every
    tag), validated with the other id lists and capped by `model.MaxTagFilterIDs` (a convert
    test keeps the two caps equal). It combines with the other filters; the sort and paging
    still apply, and IDs the mirror lacks are left out of the items and the total. The store
    adds a primary key `IN`; a plan test checks both sorts read the listed tags by primary key
    and never walk every tag. The leak sample's body now carries `ids`.
  - [x] **14b-2. Tag include/exclude.** The picker and chips; a tag page's "Filter works with
    this tag" adds it on `/`.
    As built: `#lib/search/works.ts` reads and writes the repeated `tag` and `exclude_tag`
    params; a list is used whole or dropped (an ID that isn't one, a repeat, more than 20), and
    a tag in both lists is left to the API (nothing matches). The panel has "Tags to include"
    and "Tags to exclude" (`#lib/works/TagPicker.svelte`, an ARIA combobox): 2+ characters and
    300 ms after the last key it runs `QUERY /tags` with the name sorted by uses, 10 at most,
    and `#lib/search/tags.ts` (unit-tested, with the API's name rules) puts canonical ones
    first and leaves out tags already chosen in either list. Arrows and Enter pick without
    submitting; Escape shuts the list. Chips show names, remove with a button and, like
    everything in the panel, apply on submit. Names for a URL's IDs come from one
    `QUERY /tags` with `ids`, kept for the panel's life; an ID the mirror lacks shows as
    "Tag N (not in your mirror)". The tag page's link goes to `/?tag=<id>`. The seed gives
    `Seeded.tags["Fixture Freeform One"]` and a new `tag_filters` account. Playwright
    (`tests/tag-filters.spec.ts`) covers picking by click and keyboard, include and exclude,
    a link's chips (with a missing ID) and removing them, the two-character wait, no matches,
    a 429 and the tag page's link; a screenshot shows the chips and open suggestions.
  - [x] **14c. Ranges, dates, language, statuses.** The rest of `WorkQuery`.
    As built: `#lib/search/works.ts` reads and writes `language`, `status` (repeated; used
    whole or dropped, as tags), `<count>_min`/`_max` for words, kudos, hits, comments and
    bookmarks (whole numbers 0 to 2^31-1, no leading zeros) and `<date>_from`/`_to` for
    revised and published (calendar dates, YYYY-MM-DD). A range whose ends cross drops both
    params. The panel follows AO3's sidebar order: Word Count and Date Updated (From/To) after
    the yes/no filters, then Search within results and Language (a text box, matched exactly,
    "As AO3 names it"). The rest (Kudos, Hits, Comments, Bookmarks, Date Posted and "Status on
    AO3" checkboxes) are under a "More filters" disclosure, opened when the URL sets one of
    them. A crossed range is refused on submit with a message under it and focus on its From
    (opening More filters if needed); the number inputs' own min/max/step cover the rest.
    `ui-server` now raises `search_per_min` with the other limits, since the run's QUERY
    calls passed 30 a minute (the 429 tests mock theirs). A new seeded `range_filters` account;
    Playwright (`tests/range-filters.spec.ts`) covers a word count and date, crossed ranges
    (one under More filters), language, the More filters counts and statuses, and a link with
    unusable ranges; a screenshot shows the panel with More filters open and a crossed range.
  - [x] **14d. Tag and creator search pages.** `/tags` (name, types, canonical, sort by name
    or uses) and `/creators` (name, sort by name or works).
    As built: both pages are a form above the results, after AO3's tag search. `/tags` has
    Tag name, Types (a checkbox per type, none meaning any), Wrangling status (Any, Canonical,
    Not canonical), Sort by (Name, Uses) and Direction; each result reads "Fandom: <name>
    (uses)", linking to its tag page. `/creators` has Name (words in the pseud or login), Sort
    by (Name, Works) and Direction; each result is the pseud linking to its page, the login in
    brackets when it differs, and its works count. The search is in the URL
    (`#lib/search/tags.ts`, `#lib/search/creators.ts`, unit-tested: `name`, repeated `type`,
    `canonical` 1/0, `sort`, `direction`; defaults left out) and runs on submit; with nothing
    set the page lists every stored tag or creator. Neither has a GET route, so every load is a
    QUERY under the search rate limit. A name the API would refuse is caught on submit with a
    message under it (`#lib/search/names.ts`, shared with the tag picker). The URL reading and
    writing that works lists had (one value, a whole list, the href, the rewrite of a link
    with unusable params) moved to `#lib/search/params.ts`, and the "Searching too fast"
    message to `#lib/search/failure.ts`, for the works lists, the tag picker and these pages;
    `#lib/search/SearchResults.svelte` (generic over the query and list) shows the count,
    results and pager, 50 a page. The header's browse row gains Tags and Creators, marked on
    their search pages and on the tag and creator pages below them. A new seeded `searches`
    account; Playwright (`tests/searches.spec.ts`) covers both searches from the header (the
    QUERY bodies, URLs, sort and direction, Back, the links to tag and creator pages), Clear
    search, a refused name never sent, a rewritten link, paging (with the API's total raised),
    a 429 and no matches; screenshots show both pages with a search run.
- [x] **15. Sources, jobs, status (read-only).**
  - [x] **15a. Status and sources.** `/status`; `/sources` (paged, state, counts, next poll);
    `/sources/[id]` (every field, backfill progress, last error, its recent jobs).
    As built: `/status` follows `ao3mirror status`: the daemon (running or not, or never ran
    with the command to start it; heartbeat, phase, current job, the pacer's interval, failures,
    breaker, backoff and requests against the daily budget), the mirror's counts, the queue as a
    table (a row per job kind, a column per state), AO3 requests by outcome, sources by state,
    partial series (linking their pages), and the latest request errors and failed jobs; it
    loads once, with a Reload button. `/sources` is a table of 50 a page (the source, as
    "Tag: <name>" or "Work <id>", state, works mirrored and on AO3, next poll, last error).
    `/sources/[id=id]` shows every field `source show` prints, a progress bar of works mirrored,
    the backfill cursor in words, and its 20 most recent jobs; a work or series source links
    its page, and one waiting for confirmation shows `ao3mirror source confirm <id>`. Times
    read "3 hours ago" with the date in the tooltip, or both in the field lists
    (`#lib/ops/When.svelte`); the wording (labels, Go durations, sizes, the backfill cursor) is
    `#lib/ops/format.ts` (unit-tested), and `#lib/ops/JobTable.svelte` is the jobs table, for
    15b too. Job IDs stay plain text until 15b's job page. The tables (`table.data`, in a
    `.table-scroll` box that scrolls sideways on a phone) and the field lists (`dl.fields`) are
    styled in `app.css`. The header's browse row gains Sources and Status. The seed
    (`internal/e2eseed/sources.go`) adds a source in each state (`Seeded.sources`, by key), the
    active one with a job in each state (a retry waiting its turn among them), a tag info job, a
    cleanly stopped daemon's heartbeat (so "Not running" holds however long the run takes) and
    three AO3 requests; a new `sources` account. Playwright (`tests/sources.spec.ts`) covers
    both pages from the header, the daemon running and never run (mocked), a failed load, each
    source state, more jobs than shown, paging and a 404; screenshots show the status page, the
    sources, the active source and one waiting for confirmation.
  - [x] **15b. Jobs.** `/jobs` (state, kind and source filters in the URL, paged) and
    `/jobs/[id]`.
    As built: `/jobs` has a form (State, Kind, Source ID) that applies on submit; the filters
    are in the URL (`state`, `kind`, `source_id`; `#lib/ops/jobs.ts`, unit-tested, over
    `#lib/search/params.ts`), and a link with unusable ones is rewritten without them with the
    search pages' note. A source ID that isn't one is refused under its box, never sent. The list
    is `JobTable`, 50 a page, "Newest first." or, filtered to queued jobs, "In queue order"; with
    a source filter it names the source ("Jobs of Tag: …", or "(not in your mirror)") and drops
    the source column. `/jobs/[id=id]` shows every field: the target links the work once a work
    fetch is done, and always the tag or series of an info job (those are only queued for stored
    ones); the source links by its title, plus "its jobs"; "Waits until" shows for a queued job
    held back. Links in: every job ID in `JobTable`, the status page's current job, its request
    errors' jobs, each nonzero queue count (`/jobs?kind=…&state=…`), "All jobs" and "All failed
    jobs", and a source's "All its jobs" when it has more than its page shows. The header marks
    Status on the jobs pages (no nav entry of their own). A new seeded `jobs` account; Playwright
    (`tests/jobs.spec.ts`) covers the links from the status and source pages, each filter, Back,
    Clear filters, a refused source ID, a rewritten link, a missing source, paging (with the API's
    total raised), the retry, tag info and (mocked) done work job pages and a 404; screenshots
    show the list filtered to a source and the retry's page.
- [x] **16. Mirror and open links.**
  - [x] **16a. `mirror_source_url` on tags (Go).** `dto.Tag` gains it (`ao3url.BasePath` of the
    tag source), hashed like the others; OpenAPI, `make generate`.
    As built: `GET /tags/{id}` and `/tags/by-name/{name}` carry it, always set, as series,
    creators and collections do (`convert.tagSourceURL`, the tag's own name with AO3's
    escaping; a synonym gets its own URL, not its merger's). Tag listings (`QUERY /tags`) don't.
    The integration test checks it is hashed, and revealed parses back to the tag source.
  - [x] **16b. Add a source.** `/sources/new` and `/source-adds/[job_id]` ("Mirror flow"
    above), and the "Mirror this on AO3" buttons.
    As built: `/sources/new` (linked as "Add a source" from `/sources`) has the AO3 link, then
    Backfill order, Priority and "Check for updates every" under More options; `?url=` fills the
    link in. `#lib/ops/add.ts` (unit-tested) builds the body (blank options left to the
    server), refuses before sending what the API couldn't decode (no link, a priority not a
    whole number, a poll interval not a Go duration), reads the source ID from a `Location` and
    maps a 422's errors to their fields: each shows its catalogue detail under its box (for a
    link, `ao3url`'s hint), More options opening for one there, focus on the first. A 201 opens
    the work's page once it is mirrored, else its source's (a work just added isn't fetched
    yet, so its page would 404); a 202 opens `/source-adds/[job_id=id]` (with `?already=1`
    when the same add was already queued, which says this request's options were dropped); a
    409 says "That is already a source." with a link. `/source-adds/[job_id=id]` checks every
    3 s while the page is visible (a check due while hidden runs when it shows again) and stops
    on done, failed or cancelled; a failed check keeps the last answer and says it keeps
    checking. It shows waiting (with a link to Status, as nothing happens without the daemon),
    running, a retry's last error, done (the source linked, its state, the estimate: works,
    page-1 blurbs, listing pages, requests, time, disk; the confirm command when it waits for
    confirmation), already a source (linked from `existing_source_id`), failed (the error) and
    cancelled; the header marks Sources there. "Mirror this on AO3" (`#lib/ops/MirrorLink.svelte`,
    a link styled as a button) is beside the series EPUB button and under the tag, creator and
    collection headers. The seed (`seedSourceAdds`) adds five source add jobs: queued, done (the
    active source), done waiting for confirmation (the pending one), failed as already a source
    and failed not found (`Seeded.source_adds`); jobs and status tests count them. ui-server
    raises `source_add_per_hour`. A new `add_sources` account; Playwright
    (`tests/add-source.spec.ts`) covers the link from `/sources`, refusals before sending and
    the API's (a link to another site, a short interval), an existing source, a work's 201 (the
    body with every option), a listing's 202 and the checks to done (clock-driven, stopping
    there), each seeded add, `?already=1`, a 404, a 429 and every "Mirror this on AO3" link.
    Answers that would add a source or queue a job (201, 202, 429) are mocked, since the other
    specs count the seeded sources and jobs as they run alongside; the refusals and seeded adds
    are real. Screenshots show the form refusing a link, a queued add and one waiting for
    confirmation.
  - [x] **16c. Resolve an AO3 link (Go).** `QUERY /api/v1/ao3-links` (name settled in the
    stage) with body `{url}`: 200 with the URL's `kind` (an `ao3url.Kind`, or `chapter`) and
    the local IDs that exist (`work_id` and `chapter_position`, `tag_id`, `series_id`,
    `creator_id`, `collection_id`), plus `mirrorable` (false for a bare `/chapters/C` whose
    work isn't stored). A URL `ao3url.Parse` rejects is the source add's 422 at `/url` with
    the same details, except `/chapters/C`, which is looked up by stored chapter ID. A user URL
    resolves to the pseud named like the login (AO3's default pseud). Listing filters in the
    URL are ignored for the local page. New store reads: creator by login and pseud,
    collection by name, chapter by AO3 chapter ID (with indexes if the plans need them). The
    URL is free text, so reveal-only (400 hashed); the search rate limit; never logged; only
    IDs and enums in the response. Leak sample, OpenAPI, `make generate`.
    As built: `QUERY /api/v1/ao3-links`, body `request.AO3LinkQuery` (`{url}`), answering
    `dto.AO3Link`: `kind` (`dto.AO3LinkKind`, its own enum: the source kinds plus `chapter`, for
    both chapter URL forms), `work_id`, `chapter_position`, `tag_id`, `series_id`, `creator_id`,
    `collection_id` (each omitted when not stored) and `mirrorable`. `ao3url.ParseLink` is
    `Parse` that also reads chapter URLs (`/works/N/chapters/C` keeps the work source plus the
    chapter ID; `/chapters/C` is the chapter ID alone; a chapter segment that isn't a positive ID
    leaves a work URL a plain work link), fuzzed like `Parse`. The url's 422s are the source
    add's (one `validateAO3URL` for both bodies). `controllers.ResolveAO3Link` reads in one
    transaction: a work by ID, its chapter's position only when the chapter is that work's (so a
    stale chapter link still opens the work), a bare chapter's work and position, a series by ID,
    a tag by name (case-insensitive, as `by-name`), a creator by exact login and pseud (a user URL
    uses the pseud named like the login) and a collection by exact name. A user's bookmarks have
    no local page (only `mirrorable`). New store reads in `store/links.go` return 0 for none; meta
    migration 0013 adds a partial index on `chapters (chapter_id)` for known IDs, and a plan test
    checks each lookup reads one row by index. The route is reveal-only after validation (400
    hashed, like `QUERY /tags` with a name), under the search rate limit (tested), and logs
    nothing of the url. The leak sample is the 400 (the revealed answer has no content to find);
    `integration/ao3links_test.go` covers each kind against the seed.
  - [x] **16d. The "Open an AO3 link" box.** On `/` and `/sources/new`: opens the local page
    (a chapter at its position), or offers "Not in the mirror yet. Mirror it?" leading to
    `/sources/new?url=`.
    As built: `#lib/ops/OpenLink.svelte`, under the home page's "Works" heading and below the
    add form ("Already mirrored?"). On submit (an empty box is refused unsent) it runs
    `QUERY /ao3-links` with the trimmed link; `#lib/ops/open.ts` (unit-tested) reads the answer
    by its kind: the work, the chapter at its position (a chapter the work lacks opens the work),
    the tag, series, creator (user or pseud) or collection page. Otherwise it offers the add
    page with the link: "Not in the mirror yet. Mirror it?", or for a user's bookmarks, which
    have no page, "Bookmarks have no page of their own in the mirror. Mirror them?"; a bare
    `/chapters/C` the mirror lacks says to paste its work's link instead. A 422's detail shows
    under the box, and a 429 says "Searching too fast" with the wait. The add page's specs find
    its input with an exact label now. A new seeded `open_links` account; Playwright
    (`tests/open-link.spec.ts`) covers each kind against the seed (a chapter by either link
    form, a stale chapter, a tag link with filters, user and pseud links), the offers from both
    pages, the refusals and a (mocked) 429; a screenshot shows the offer on the home page.

- [ ] **17. Source membership and unfollowed works.** A source's "N of M works mirrored"
  mixes works still on AO3 with ones gone from it (a deleted work stays a member and counts as
  mirrored), and nothing names the works a full rescan missed. A work that leaves its last
  source while still on AO3 is kept but never fetched again (every automatic fetch comes from a
  source), and nothing says so. Decided with the user (2026-12-13):
  - No rescan triggered by AO3's total changing (a busy tag would be rescanned daily); show
    what the mirror already knows instead.
  - Sources decide what is kept current; the mirror keeps everything it ever fetched. A work in
    no source ("unfollowed") is a lasting state of the work, not an event to catch in time: it
    stays listed until something follows it again. Nothing is fetched for it automatically;
    the user can follow it with "Keep updating this work" (a single-work source).
  - **17a. Membership and unfollowed works (Go).** Split in two PRs with the user (2026-12-14).
    A work stored with no source at all (an on-demand fetch, a status-only row for an unknown
    work, a too-large marker) counts as unfollowed too: `unfollowed_at` is set exactly when a
    work has no `source_works` row.
    - [x] **17a-1. Unfollowed works.**
      - `works.unfollowed_at`: set when a work's last `source_works` row goes (every place that
        deletes them: missed rescans, series moves, source removal), cleared when a source links
        it again. Migration (existing works in no source get the migration time). The work DTO
        carries it (`unfollowed_at`, omitted while followed).
      - `WorkQuery` gains `unfollowed` (`true`: only works in no source), sortable by
        `unfollowed_at` (newest first). `GET /status` gains the count of unfollowed works.
      As built: meta migration 0014 adds the column and the index `works_unfollowed`. The
      store keeps it in step: a new work row starts unfollowed (its insert time), every insert
      into `source_works` (`LinkSourceWorks`, `AddSourceWork`) clears it, and every delete
      (`RecordMissedRescan`'s drop without a check, `DropMissedSourceWorks`,
      `DropLeftSeriesSourceWorks`, `DeleteSource` in one set-based statement before the
      cascade) sets it to now for works left in none; a later drop never moves the time. Each
      change logs `work unfollowed` / `work followed again` with the work ID. `WorkRow`,
      `dto.Work` and `dto.WorkBlurb` carry `unfollowed_at`; `WorkQuery.unfollowed` is a
      yes/no filter (`false`, works some source follows, keeps off the index with a unary `+`)
      and `unfollowed` is a new `WorkSort` (descending by default; on GET too).
      `GET /status` has `works.unfollowed`, and `ao3mirror status` prints it when nonzero. Store
      tests walk every path with an invariant check, plus the migration and the plans (the
      filter reads `works_unfollowed`, and sorts by it with no sort step); the integration
      tests cover the filter, sort and count against the seed (whose works are in no source).
    - [x] **17a-2. Source membership.**
      - `dto.Source` splits its counts: mirrored and still on AO3, gone from AO3 (deleted,
        hidden or restricted, by status), and missed by rescans (`missed_rescans > 0`, not yet
        dropped).
      - A new route lists a source's member works (paged; filter by gone from AO3 and missed by
        rescans): each work's ID, status, `missed_rescans` and `last_seen`.
      - Store reads (indexes if the plans need them), leak samples, OpenAPI, `make generate`.
      As built: `dto.Source` keeps `member_works` and `fetched_works` (fetched, gone or not) and
      gains `mirrored_works` (fetched and still on AO3: what 17b compares with `total_works`),
      `gone_works` (`{deleted, hidden, restricted}`, fetched or not; `model.GoneStatuses`, so an
      unrevealed work counts as still on AO3) and `missed_works` (may overlap the gone ones).
      The store reads every count in one grouped pass over the sources' memberships
      (`fillSourceCounts`, for `GetSource` and a `ListSources` page) in place of a correlated
      subquery per count. `GET /api/v1/sources/{id}/members` (`membership=gone|missed`, page,
      per_page; 404 for no source) lists `dto.SourceMember`s by work ID: `work_id`, `status`,
      `missed_rescans`, `last_seen_at` (the enforcer passes times only under `_at` keys). No
      index needed: a plan test checks the page and its count read the source's rows by
      `source_works`' primary key with no sort step. The leak sample is an empty page (IDs,
      enums and times only); `integration/source_members_test.go` links seeded works to the tag
      source for the counts, filters and paging.
  - [ ] **17b. Membership on the source page.** The split counts, and a "Membership changes"
    list (the 17a route): works gone from AO3 and works rescans missed, each linked to its page,
    with its status and how many rescans missed it.
  - [ ] **17c. Unfollowed works in the UI.**
    - The work page, for an unfollowed work: a note at the top ("No source updates this work
      any more (left its last source on <date>). Your copy is from <last fetched>.") with
      **Keep updating this work**, which adds it as a single-work source (`POST /sources`, the
      16b flow) and drops the note.
    - `/status`: "N works aren't updated by any source", linking to the filtered works list.
    - The works filter panel: "Not updated by any source", with the sort by when they left.

Each UI stage adds Playwright tests and screenshots of its new pages and states (seeded
content only). Run `make deadcode` after 17c.

## Verification

- Per stage: `make check` (Go and frontend checks, Playwright tests against the seeded fake
  server), plus the stage's own tests.
- Security: tests assert the UI CSP and cookie attributes on real responses, the sanitizers
  against payload lists, and that no inline script ships in the build.
- Manual checks against the real server (real login, real content) are done by the user only;
  Claude gives the commands.
