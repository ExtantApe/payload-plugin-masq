# Changelog

## Unreleased

Added: a `bannerSlot` option, a function that returns a React node shown inside the banner, beside the Return
button, while a masquerade is live. It is called with no arguments, so Masq tells it nothing about either
account or the session (it runs inside the request, so code of your own can still read the request). It shows
only to the masquerader: the request must carry the borrowed session's own token, made for this masquerader
and this target, and the hour must not be up. So not the person viewed, even holding the leftover state cookie
on a shared computer; not outside a masquerade; and not in the notice that a masquerade is over or no longer
allowed. The node sits in a box that clips and contains what it draws, so a fixed or very tall node cannot cover
or push away the Return button, and in an error boundary. If the function throws, rejects or takes longer than one
second, the banner shows without it, the failure is logged as the word timeout or error (never the host's own
error name or message), and the Return button works as before. Read-only, the one-hour limit and the audit hooks
are unchanged. A value that is not a function stops Payload from starting.

Tested: the full suite (270 tests) and the typecheck. New tests cover the node in both banners, no arguments,
nothing outside a masquerade, nothing for the person viewed (also with a borrowed token beside their own session) or once the hour is up, no slot in the ended
notice, a function that throws, rejects or hangs, a hostile thrown value and a failing logger, null and false
answers, the box and the boundary, and the option check. They fail on the old code. Not tested: a host app, a
real browser (the box's clipping and the boundary catching a node that throws while it renders in the browser),
and a host function that blocks the thread with a busy loop, which no timer can cut short.

Changed: the hint under the **Masquerade as this user** button on each account page now ends with
the same logged line as the Masquerade view, under the same rule: the default line only when
`onStart` is set, the host's `loggedHint` wording when given (picked by the admin's language), and
nothing for `loggedHint: false`. Before, it said read-only and never said logged. The button now
points at its hint with `aria-describedby`. One function decides the line for both places, so they
can't drift apart. The list column's buttons are unchanged and carry no hint.

Tested: the full suite (258 tests), the typecheck, the build and the leak check. New tests cover
the button hint with no hooks, with `onStart`, with only `onStop`, with `loggedHint: false`, with
per-language host wording, the button's `aria-describedby` matching the hint, nothing rendered to
someone refused or while masquerading, and the shared rule on its own. The new tests were checked
against the old code and fail there. Not tested: a host app, a real browser and a screen reader.

## 0.1.9 (2026-12-07)

Added: a `bannerColors` option takes hex colors for the banner and its Return button, for light and dark, and
checks them against WCAG 2.2 AA at start-up: 4.5:1 for the banner text and the button text, 3:1 for the button
against the banner. A set that fails, or isn't a plain hex color, stops Payload from starting, and is never
replaced by the fixed colors. Masq reads each value once at start-up and writes the page from its own frozen
copy. `contrastRatio`, `bannerColorProblems`, `assertBannerColors`, `checkedBannerColors` and
`DEFAULT_BANNER_COLORS` are exported.

**A site that wants its brand colors on the banner passes them in `bannerColors`.** The banner reads no CSS
variables: it doesn't follow Color Theory's `--palette-*` tokens, and there are no `--masq-*` variables to set.
An earlier draft of this change read both, each color falling back by itself, so a site with part of a palette
or one invalid value could get a banner color and a text color from different places with nothing checking the
pair. Without `bannerColors` the banner is white on dark red, as before.

Tested: the full suite, the typecheck, the build and the leak check. New tests cover the contrast math against
known values, the fixed colors in light and dark, no color variable read anywhere in the banner or the button,
passing and failing sets, hex-only values, the CSS written for light and dark as whole sets, nothing written for a
failing set, and a getter that changes its answer after the first read. Not tested: a real browser, a screen
reader, a live Color Theory site, and a host stylesheet that overrides the banner with its own rules.

Added: a `notice` option puts your own note above the user search on the Masquerade view, and a
`loggedHint` option controls a line saying the session is logged. Both take plain text or one
string per language code. With no `notice` nothing is added. The logged line shows by default only
when `onStart` is set (`onStop` doesn't run on a timeout, a fail-closed stop or a throw, so it doesn't count), `loggedHint: false` hides it, and a string shows it either way.
The search box points at both with `aria-describedby`. The README now says that `masqStateOf` and
`masqueraderOf` read the state cookie only. Start-up now refuses a `notice` or `loggedHint` that is an
empty or blank string, an array, an empty object or an object with a blank or non-string value, so an
empty `loggedHint` can't hide the hint by accident. When `onStart` throws, the borrowed session is
removed from the target again (it stayed in the target's sessions until its hour ended).

Tested: the full suite, the typecheck and the leak check. New tests cover no notice (default), a
custom notice (escaped as text, above the search), the language pick, blank and invalid values, the
default hint with `onStart` and with only `onStop`, strict start-up checks, a throwing `onStart` leaving no session, a custom and a hidden hint, and nothing shown to someone
refused. Not tested: a host app, a real browser, a screen reader, and contrast in a live admin theme.

## 0.1.8 (2026-12-01)

**This is a security release.** It fixes how Return ends a borrowed session. Upgrade when you can.

What a host must do: run on a database with transactions (see below). Nothing else changes in your
config.

Upgrading: Masq now needs a database with transactions and checks for one at start-up. On
MongoDB that means a replica set. A host that can't run transactions sets
`allowNoTransactions: true`, which is unsafe when requests overlap; on a standalone MongoDB also
set `transactionOptions: false` on the adapter.

- Return now reliably ends the borrowed session it was started with, including when the browser
  lost its token or another sign-in sits beside it.
- Start and Return change the target's sessions inside a transaction, and try again after a short
  random wait when another request got there first: up to twelve tries, about two seconds at most.
- When Return can't confirm the borrowed session has ended, it fails closed: a 500 with
  `ok: false`, all Masq cookies cleared, your own session not restored, a redirect to the login
  page, no `onStop`, and an error in the log.
- An `onStop` hook that throws is logged instead of breaking Return.
- `expired` on Return is true only when the borrowed session had really ended before Return. A
  state cookie from 0.1.7 or earlier (at most 24 hours old) that doesn't match the session in use
  now ends nothing and reports `expired: false` until its hour is over. In 0.1.3 to 0.1.7 that
  case reported `expired: true`.
- The state cookie now carries the borrowed session's id.

Added: the `allowNoTransactions` option.

Known limits: a sign-in through Payload's own login at the same moment as a Return is not covered
by Masq's transaction. More than eight requests at once on the same account haven't been tested.
A later Return repeated after one has finished reports `onStop` again.

Tested: the full suite (217 tests, twice), the typecheck and the leak check, on an in-memory
MongoDB replica set and a standalone one. New unit tests in `test/retry.test.ts` pin the waits
between tries, a new transaction for each try, and the twelve-try limit, and a new race test has
two starts read the target before either writes. Each of those was checked by breaking the code
on purpose and watching a test fail. Conflicts and failed commits were simulated, not real
outages. Not tested: a host app, a real browser, Postgres and SQLite.

## 0.1.7 (2026-11-28)

Not a security release. A host that runs Masq beside plugins that wrap every auth strategy
(Hats 0.5.0 and MFA 0.2.1 among them) upgrades Masq; nothing else is required. Masq 0.1.6
refuses to start next to them with "read-only masquerade could not be put in place on the
masquerade sign-in check".

- Masq now starts when other plugins wrap its `masq-recheck` strategy in their `onInit`, before
  Masq's start-up check. Instead of looking for its own function in `payload.authStrategies`,
  Masq calls the strategy Payload holds and confirms that its recheck runs and that its answer
  comes back unchanged. It confirms again whenever the strategies change after start-up.
- Masq wraps each auth strategy so a borrowed token reaches a strategy only after the recheck
  has finished on that request and only while the headers it left are unchanged. Your own
  tokens are handed over as sent.
- Masq refuses to start when two strategies are named `masq-recheck`, or when the recheck comes
  after Payload's own sign-in.

Tested: the full suite (twice), the typecheck, the build and the leak check, on MongoDB. New
tests in `test/wrapped.test.ts` run Masq after two plugins that wrap every strategy the way
Hats and MFA do, with masquerade, read-only and the recheck working through them, and refusals
for the cases above. A throwaway check ran the published Hats 0.5.0 and MFA 0.2.1 beside the
built Masq in that plugin order: 0.1.6 refused to start, this build started, and a masquerade
was read-only and ended on a demotion. Not tested: a host app, Hats or MFA with their own
features in use (switching, a second step), Postgres and SQLite.

## 0.1.6 (2026-11-28)

Not a security release. Nothing is required of a host. A host that wraps Masq's `masq-recheck`
strategy to tell a recheck apart (0.1.5 refuses to start with a wrapped one) removes the wrapper
and reads `phase` instead.

- `canMasquerade` now gets `phase`: `'recheck'` when the per-request recheck of a borrowed
  session asks, and from the banner while a masquerade runs; `'start'` everywhere else (start,
  search, buttons, the Masquerade area and the return). On `'recheck'`, `user` is the
  masquerader read fresh from the database, so state a host's auth strategy puts on `req.user`
  for the signed-in session isn't there. Masq sets the phase itself; the request can't change
  it. The `phase` field is required on `MasqPermissionArgs`, and `MasqPhase` is exported.
- README: a section on `canMasquerade` and `phase` with an example, and the Hats note says its
  switched-session check only means something at start.

Tested: the full suite (twice), the typecheck, the build and the leak check, on MongoDB. New
tests cover the phase at each call site, a phase sent in the request being ignored, a host rule
that needs a session-bound mark only at start (the masquerade survives rechecks and still ends
on a demotion or a target change), and the banner. Not tested: a host app, a real second-step
or switched-session strategy (a test strategy stands in), Postgres and SQLite.

## 0.1.5 (2026-11-28)

### Security

Upgrade from 0.1.4. Nothing to run after upgrading.

What changes:

- Read-only masquerade now covers every collection and global Payload ends up with, including
  the ones Payload adds itself (folders, query presets, jobs) and the ones other plugins add or
  rebuild after Masq. Payload's preferences and document locks stay writable, as before.
- While masquerading, running, queueing and cancelling jobs answers 403, at
  `/api/payload-jobs/run`, `/api/payload-jobs/handle-schedules` and through `payload.jobs`
  when the call passes the masquerading request. Jobs Payload runs on its own are unchanged.
- Payload refuses to start if Masq can't confirm read-only mode is in place, with an error that
  names what was missing. If Payload starts with `disableOnInit`, the same check runs when a
  masquerade starts and on every request with a borrowed session. If it can't confirm it later,
  start answers 503 and a running borrowed session signs in as nobody until it can.

After upgrading, start your app once and check that it starts, and check any code of yours
that runs, queues or cancels jobs with a request.

Tested: the full suite (149 tests, twice), the typecheck, the build and the leak check, all on
MongoDB. Not tested: a host app, Postgres and SQLite, GraphQL on the newly covered
collections, a dev reload in a real Next.js app, and storage adapters' upload endpoints.

## 0.1.4 (2026-11-28)

Shorter README and changelog. No code changes, and nothing for a host to do after 0.1.3.

Tested: the full suite (134 tests), the typecheck and the leak check. Not tested: a host app.

## 0.1.3 (2026-11-28)

### Security

Upgrade from 0.1.2. End running masquerades before upgrading. Check that `canMasquerade`
answers `true` with no target for the people who may use masquerade. A target it allows still
starts, and who can masquerade as another user is unchanged.

Answers a client might rely on:

- If `canMasquerade` doesn't answer `true` for you with no target, start (`POST /:id/masq`)
  answers 403 "You may not masquerade as this user." for any id but your own that it won't let
  you use, including an id no user has and one that isn't valid.
- If it does answer `true`, a missing user, or a refused user your own read access doesn't
  find, answers 404 "User not found.". A refused user you can read answers 403.
- If loading the user fails (a database error or a read hook that throws), start logs it and
  gives the same answer as for a missing user.
- Your own account answers 400 "Choose another user.", and `canMasquerade` isn't asked about it
  as a target.
- A looked-up user without a usable id (a usable id is a non-empty string or a finite number)
  counts as not found, so read hooks need to keep the id.
- The masquerade's record, `onStop`'s `targetId`, the banner and the return use the account's
  own id.
- For a masquerade started before the upgrade, stop may look the target account up. When it
  confirms the account, `onStop` (with `expired: false`) and the return use the account's own
  id. When the lookup fails or doesn't match, stop answers as it did in 0.1.2.

Tested through Payload's REST router with MongoDB in memory, with its usual text ids and, for
start, a number `id` field. Some lookup failures were mocked. The banner was rendered in the
test harness. Not tested: Postgres or SQLite, GraphQL, a real Next.js server or browser, a
real upgrade of a running app, or upgrading while a masquerade is running.

### Development

- The Payload dev dependencies used by the tests move to 3.94.2. Peer ranges are unchanged.
  Tested with the full suite (134 tests) and the typecheck; not tested in a host app.

## 0.1.2 (2026-11-26)

### Security

- A borrowed session is checked on every request. Before, a masquerade kept working for the
  rest of its hour after the masquerader lost the right to it, and a borrowed token sent as
  `Authorization: Bearer` with no cookie kept it working with nothing to say it should stop.
  Now each request that carries a borrowed token asks `canMasquerade` again, with both users
  loaded fresh. A no deletes the borrowed session, so that request and every later one run
  signed out. If the check can't finish, because a read or the delete fails, the borrowed
  token is ignored for that request, so it still runs signed out.
- The delete reads the target's sessions again in a transaction, so a sign-in the target makes
  while a check is running is kept, and several requests at once report `onStop` once.
- Masq refuses a collection that isn't an auth collection, a `useSessions` other than `true` or
  left out (with sessions off there is no session to delete, so the recheck could never end a
  borrowed token), and a `readOnly` that isn't `true` or `false` (before, `0` turned read-only
  off). The sessions check runs when the config is built and again when Payload starts, so a
  plugin listed after Masq can't turn sessions off unnoticed. If sessions are off anyway, a
  borrowed token signs nobody in and start refuses.
- A borrowed token repeated in the cookie, or sent in the cookie and the header, is checked once.
- Stop ends the borrowed session the request is signed in with, matched by user and session, and
  with the state cookie only when it names that same masquerader and target.
  Before, with one borrowed token in the header and another in the cookie, it could end the wrong
  one or neither, report the wrong masquerader to `onStop`, or, when the target's own token signed
  in, delete the target's own session.
- A borrowed token is recognized however Payload would accept it. Before, padding or a space in
  the signature, or a space around the cookie name, signed in as the target while Masq didn't see
  the token as borrowed, so the recheck, read-only mode and the refresh refusal all missed it.

### Added

- `recheck` option: an extra per-request check after `canMasquerade`. Only exactly `true`
  passes.
- `onStop` gets `revoked: true` when the per-request check ended the session.

## 0.1.1 (2026-11-11)

### Upgrading

- **Required:** before or right after upgrading, end every running masquerade. The documented
  commands clear everyone's sessions, which signs every user out once. See "Upgrading from
  0.1.0" in the README.

### Fixed

- Read-only now refuses every write Payload 3.92 runs hooks for: restoring collection and global
  versions, unlock, forgot-password and reset-password, as well as create, update and delete.
  Global restores, which skip `beforeChange`, are refused in `beforeOperation`.
- The borrowed token carries a `masqBy` claim, so read-only, no-nesting and the components hold
  when the masquerade cookie is cleared, and the borrowed session can't be refreshed past its hour.
- Return ends the borrowed session even when the masquerade cookie is gone. The `masqBy` claim
  counts only on a token signed with Payload's secret, and only for the user the request is
  signed in as, so a forged or misplaced claim can't end a session or record an `onStop`.
- The banner names the target only while the borrowed session is live and still allowed.
- `canMasquerade` must answer exactly `true`; a truthy value or a thrown error is a no (403, or
  nothing rendered), never a 500.
- The list cell, nav link and Masquerade view hide while masquerading, like the account-page button.

## 0.1.0

- First release.
