# Test audit

Newest first.

## 2026-12-13: the banner slot (K1297)

Suite: 270 tests, 12 of them new (checked against the old code, where they fail). Sources: the `bannerSlot` option docs and the CHANGELOG entry. The first version of this audit claimed the person viewed was covered, but its test used an unrelated user; the reviewer found the gap, and the rows below for the viewed person and the expired hour were added with the fix.

| Promise | Test |
| --- | --- |
| The node shows in both banners, beside the Return button | Banner slot: shows the host node |
| It is called with no arguments | same test, argument check |
| Never outside a masquerade, nor on the other pages | never shows it outside a masquerade |
| Not in the ended or no-longer-allowed notice | does not show it in the notice |
| A throw, rejection or hang leaves the banner and Return working, and logs no host message | keeps the banner and the way back |
| Null and false show nothing | shows nothing for null, false or nothing |
| The boundary renders nothing once failed, and Return sits outside it | wraps the node in a boundary |
| A non-function stops start-up | config: bannerSlot option |
| Never to the person viewed, who signs in normally holding the state cookie | never shows it to the person being viewed |
| Never to the person viewed who also sends a genuine borrowed token beside their own session (the slot is tied to the session they are signed in with) | never shows it to the person viewed who also sends a genuine borrowed token |
| Never once the state's hour is up | never shows it once the hour in the state is up |
| A hostile thrown value or a failing logger cannot take the banner down; only a fixed word is logged | keeps the banner when the thrown value is hostile |
| The node sits in a clipped, contained box | puts the node in a clipped, contained box |

Gaps skipped: the boundary catching a node that throws while rendering in a real browser (needs a browser; the boundary's own state logic is tested). Not covered: a host app.

## 2026-12-08: the logged line on the account-page button (K833)

Suite: 258 tests, 10 of them new. Sources: the README section "Notice and logged hint", the `loggedHint` option docs and the CHANGELOG entry.

| Promise | Test |
| --- | --- |
| The account-page hint says read-only and nothing about logging when nothing logs | `Account-page button says it is logged only when it is > says read-only but not logged by default…` |
| With `onStart` it ends with the default logged line, and the button points at the hint | `… > adds the logged line when onStart is set…` |
| Only `onStop`, or `loggedHint: false`, adds nothing (fail closed: no promise of a log) | `… > does not add it when only onStop is set, or when the host hides it` |
| Host wording is used, picked by language | `… > uses the host's wording, picked by language…` |
| Someone refused, or masquerading, gets no button and no hint | `… > shows nothing at all to someone refused…` |
| The list cell keeps no hint | `… > keeps the list cell without a hint` |
| One rule decides the line: `false` hides it, host wording shows, the default needs `onStart` to be a function | `loggedHintFor > …` (4 tests in `test/text.test.ts`) |

Gaps skipped: a real browser and screen reader (no harness here); the Masquerade view's own hint tests from 2026-12-02 already cover the view side of the shared rule.

## 2026-12-07: banner colors and the contrast check

Suite: 248 tests with this change. The first commit of this PR added 16; the review round of the same day replaced the variable-chain tests and added the read-once tests. Sources: the README section "Banner colors", the `bannerColors` option docs and the CHANGELOG entry.

| Promise | Test |
| --- | --- |
| The contrast math follows WCAG | `contrast ratio > matches the WCAG reference values` |
| The fixed colors pass AA in light and dark (4.5:1 text, 3:1 button) and can't be changed | `default banner colors … > pass WCAG 2.2 AA in light mode`, `… in dark mode`, `cannot be changed after the check` |
| The banner and the button read no CSS variable, so a partial palette or an invalid value can't change one color of a pair | `the banner never mixes color sources > the return button uses the fixed colors as literal hex…`, `a partial palette, or an invalid variable value, cannot reach the banner…`, and `the banner uses the fixed colors with no CSS variables…` in `test/rsc.test.tsx` |
| Host colors are written as a whole set of literal values | `… > host colors are written as one whole set…`, `colors a host supplies > writes CSS for light and dark…` |
| Passing host colors start; failing ones refuse to start, naming the pair and ratio | `colors a host supplies > keeps passing sets…`, `refuses text under 4.5:1…`, `refuses a button that blends…`, `accepts exactly the limits…` |
| Only plain hex reaches the page; malformed options refuse | `… > refuses anything that is not a plain hex color…`, `refuses malformed options` |
| Nothing is written for a failing set, and the banner then renders exactly as with no host colors (fail closed) | `… > writes nothing for a set that fails…`, and the `test/rsc.test.tsx` test above |
| Each host value is read once; the page is written from a frozen copy of what was checked | `host colors are read once > start-up keeps a frozen copy…`, `the CSS writer reads each value once too…`, `a light or dark getter is read once as well` |

### Gaps added (review of 2026-12-07)

- **Mixed sources.** The first commit chained `--masq-*`, then `--palette-*`, then hex, one color at a time. A site with `--palette-primary` and no `--palette-on-primary` got white text on its brand color, and an invalid `--masq-*` value never reached the hex. The chains are gone, and the three tests in "the banner never mixes color sources" replace the two that pinned them. The partial-palette test reads the three source files and fails if any of them names a color variable. That is a source check: no browser runs here, so nothing can render a page with half a palette.
- **A wrong README claim.** It said Color Theory checks the pairs the banner used. Color Theory pairs `--palette-primary` with `--palette-on-primary`; nothing checks `--palette-surface` (the button) against `--palette-primary` (the banner) at 3:1. The claim is removed along with the tokens, so there is no pair left that Masq uses and doesn't check itself.
- **Values read twice.** `bannerColorsCss` read the option again after the check, so a getter could answer differently, even with markup. The three "read once" tests cover it, each counting the reads.

### Gaps skipped (and why)

- A host stylesheet that overrides the banner with its own stronger rules. It is the host's CSS, Masq can't read it, and the README says so.
- A real browser: whether the `!important` rules beat the inline fixed colors is the CSS cascade, and no browser test exists here yet. The tests pin the exact rules written.

## 2026-12-02: the notice and the logged hint

Suite: 226 tests with the first commit of this PR (9 of them new), 228 after the review fixes. Sources: the README section "Notice and logged hint", the option docs and the CHANGELOG entry.

| Promise | Test |
| --- | --- |
| No notice and no hint by default, with nothing logging | `Masquerade view notice and logged hint > shows no notice and no hint by default…` |
| A host notice shows as a labeled note above the search, as plain text | `… > shows the host notice as a labeled note…` |
| A per-language notice is picked by language; blank or unusable values show nothing | `… > picks the notice by language…` |
| The default hint shows when `onStart` is set | `… > shows the default logged hint when onStart is set` |
| The default hint does not show when only `onStop` is set, because `onStop` doesn't run on a timeout, a fail-closed stop or a throw; a host string still shows | `… > does not show the default logged hint when only onStop is set` |
| A host can reword the hint, show it without hooks, or hide it with `false` | `… > lets the host reword the hint…` |
| Both are described together by the search box and neither shows to someone refused | `… > shows both, described together…` |
| Start-up refuses a notice or hint that is an empty or blank string, an array, an empty object, or an object with a blank or non-string value, and keeps a good one | `notice options > keeps a string or per-language notice and hint…` |
| When `onStart` throws, the start fails, no cookie is handed out and the borrowed session is removed from the target (it failed on the old code) | `start goes by the account found… > removes the borrowed session again when onStart throws…` |

### Gaps added (review of 2026-12-02)

- The `onStop`-only hint case, the strict start-up check and the `onStart` throw, each with the test above.

### Gaps skipped (and why)

- A revoke that itself fails while cleaning up after a throwing `onStart`: it is logged and the original error is rethrown, and the session ends with its hour. Making the revoke fail needs a fault-injecting database stand-in, and `test/retry.test.ts` already covers how `revoke` and its retries behave.
- Contrast and layout of the notice in a live admin theme, and a screen reader: no browser test exists yet. The colors come from the admin theme's own variables.

## 2026-12-01: the transactional stop brought onto 0.1.7 (K810)

Suite: 210 tests after the merge of main and the K810 branch, 217 after this pass. The two K810 entries below (2026-11-26) still describe the stop tests; this entry covers what changed on top of 0.1.7 and the retry rules they didn't pin.

- **Pre-upgrade cookies in `test/rest.test.ts`.** The tests for a state cookie set before an upgrade now drop `sid` from the cookie, since a cookie from 0.1.7 or earlier had none, and expect `expired: false` on a mismatch, matching the K810 decision (2026-12-01 in `docs/decisions.md`). Before this, they re-signed a current cookie that still named its session, so they tested the new path by accident.
- **New `test/retry.test.ts` (6 tests)**, on a stand-in database whose writes land only on commit and whose commit fails a set number of times: a wait before each retry and none before the first, waits that grow and stop at 250 ms, a new transaction for every try with the failed one rolled back, success on the twelfth try, giving up after twelve, and start under the same rules.
- **New race test in `test/stop.test.ts`**: two starts on one target both read before either writes, on the in-memory replica set. Both sessions are kept.

| Hand-made mutation of `src/revoke.ts` | Caught by |
| --- | --- |
| M6: no wait between retries | `waits before each retry…`, `caps a single wait…` |
| M7: one transaction begun once and reused by every try | 5 of the 6 retry tests, including `begins a new transaction for every try…` |
| M11: three tries instead of twelve | 5 of the 6 retry tests, including `succeeds on the twelfth try` and `gives up after twelve tries` |
| M12: start reads the target outside the transaction | the race test, and `start adds its session under the same rules…` |

Each mutation was made once by hand, seen to fail, and reverted; `src/revoke.ts` matches the K810 branch afterwards.

- **Shared MongoDB setup.** `test/stop.test.ts` and `test/transactions.test.ts` came from the K810 branch starting their own MongoDB. They now use `test/mongo.ts` (a new `startStandaloneMongo` for the standalone one), so every test file again starts MongoDB on 127.0.0.1 with no Unix socket, as the 2026-11-28 entry says.
- **Skipped.** Real write conflicts between more than eight requests, and real outages: conflicts and failed commits are simulated. Postgres and SQLite: not run.

## 2026-11-28: beside plugins that wrap every auth strategy (K912)

Suite: 159 tests before, 177 after. New file `test/wrapped.test.ts` (18 tests): Masq listed after two plugins that wrap every strategy in `onInit` before Masq's check, one narrowing the user like Hats, one able to sign a user out like MFA. Six hand-made mutations of `src/strategies.ts` (no confirmation call, ignoring the arguments object, ignoring a user answer, no mark from the recheck, no order check, and handing borrowed tokens to every strategy) each fail between 1 and 6 of these tests.

| Promise | Tests |
| --- | --- |
| Starts beside the wrappers, masquerade signs in as the target and is read-only | `…starts…`, `…signs a masquerade in as the target…` |
| The recheck still ends a masquerade through the wrappers, and the wrappers can still sign a target out | `…a demoted masquerader ends it`, `…sign out a target they refuse` |
| A strategy in front of the recheck gets no borrowed token; your own token is handed over as sent | `…listed before the recheck…` |
| A wrapper added after start-up is confirmed and the recheck keeps working through it | `…adds after start-up…` |
| If the recheck stops being reached, or gets a copy of the arguments, after start-up: the masquerade signs in as nobody, own sessions still work, start answers 503, and it recovers when put back | `…stops being reached after start-up…`, `…a copy of the arguments after start-up` |
| When the recheck can't finish and the headers it left are replaced or changed in place afterwards, the masquerade runs signed out and own sessions still work | `…can't finish and the headers it left are changed afterwards` (2). With the mark back to recording only that the recheck ran, both fail; without the in-place token comparison, the in-place one fails. Dropping only the headers-object comparison fails none: the token comparison covers it, since tokens are read from those two headers only |
| Start-up refuses a wrapper that never calls the recheck (name and fields copied), one that passes a copy of the arguments or new headers, one that answers with a user, one that throws, a missing recheck, a second strategy with its name, and a recheck after Payload's sign-in | `Payload refuses to start > …` (8) |

- **Checked outside the suite.** A throwaway run of the published Hats 0.5.0 and MFA 0.2.1 beside the built Masq, in the order hats, mfa, masq: 0.1.6 refuses to start, this build starts, masquerade is read-only and ends on a demotion. Not added to the repo's dependencies.
- **Skipped.** More per-request wrapper shapes: the rule that a borrowed token reaches a strategy only after the recheck has finished on the same arguments object covers them, and the two after-start-up tests prove that rule.

## 2026-11-28: `phase` on `canMasquerade` (K912)

Suite: 149 tests before, 159 after. New file `test/phase.test.ts` (7 tests) with a test auth strategy that marks the signed-in user the way a second sign-in step would; 3 new tests in `test/rsc.test.tsx`. With the recheck and the banner switched back to `'start'`, 5 of the 10 fail.

| Promise | Tests |
| --- | --- |
| Search, start, a refused start and the return ask with `'start'`; only the borrowed-session recheck asks with `'recheck'` | `each call site passes its phase > search, start, a refused start and stop…` |
| A phase in the request (header, body, query) doesn't change it | `…a phase sent in the request is ignored…` |
| Ordinary sign-ins never ask `canMasquerade` | `…people who are not masquerading are never asked…` |
| A session-bound rule limited to `'start'` refuses start without the mark, keeps the masquerade across rechecks, and the account rule still ends it on a demotion or a target change | `a session-bound rule limited to start > …` (3) |
| Control: the same rule in both phases ends the masquerade on its first recheck | `…(control) the same session-bound condition…` |
| The button, cell, nav link and view ask with `'start'`; the banner asks with `'recheck'` and keeps naming the target under a start-only rule | `Server Components ask with the right phase > …` (3) |

- **Mocked.** The session-bound state comes from a test strategy that reads a test header; no real second-step or switched-session plugin.
- **Skipped.** A type-level test that a call site can't omit the phase: `mayMasquerade` takes it as its own required argument, so the typecheck already refuses that.

## 2026-11-28: read-only mode on everything Payload built (K912)

Suite: 134 tests before, 149 after. New file `test/startup.test.ts` (15 tests, 5 of them controls for people who aren't masquerading). Every test file now starts its MongoDB on 127.0.0.1 with no Unix socket (`test/mongo.ts`).

| Promise | Tests |
| --- | --- |
| Start-up records that read-only mode is in place | `…records at start-up…` |
| Writes are refused on collections and globals a later plugin added, a collection whose hooks it rebuilt, and folders and query presets; reads still work and preferences stay writable | `…a later plugin added…`, `…folders and query presets…` |
| A borrowed session can't be refreshed after a later plugin rebuilt the auth collection hooks; your own session still refreshes | `…refreshing a borrowed session…` |
| Jobs run, handle-schedules, create, and the `payload.jobs` Local API refuse a masquerading request and leave queued jobs alone | `…running jobs…`, `…jobs Local API…`, `…creating jobs…` |
| Start answers 503 with no session or cookies when the sign-in check or a collection guard is missing, and works again once restored; a running borrowed session signs in as nobody meanwhile | `when read-only masquerade cannot be confirmed` (2) |
| Payload refuses to start when the guards can't be confirmed | `…Payload refuses to start` |
| People who aren't masquerading write to the same collections, run and queue jobs, and Payload runs jobs and migrations | `people who are not masquerading, and Payload itself` (4) |

- **Mocked.** The failures to confirm are made by removing the sign-in check or freezing a collection's hooks.
- **Skipped.** Postgres and SQLite, GraphQL on the newly covered collections (the same hooks run, and `test/rest.test.ts` covers GraphQL on the others), a dev reload in a real Next.js app, and storage adapters' upload endpoints.

## 2026-11-27: start and stop, for 0.1.3 (K891)

Suite: 90 tests before, 134 after.

| Promise | Tests |
| --- | --- |
| Start's status, body and headers for each kind of caller and user, with no audit hook on a refusal; a target the rule allows still starts | `test/rest.test.ts` |
| Start refuses yourself, and its record, the banner, `onStop` and the return use the account's own id; an unusable looked-up id starts nothing | `test/rest.test.ts`, `test/numeric-id.test.ts`, `test/rsc.test.tsx` |
| Stop for a masquerade started before the upgrade, including lookups that fail or don't match | `test/rest.test.ts` |

- **Mocked.** Some lookup failures and unusable results.
- **Skipped.** Postgres and SQLite (the suite runs on MongoDB), GraphQL (start and stop are REST endpoints), and number ids for stop (`test/numeric-id.test.ts` covers them for start).

## 2026-11-26: start adds in a transaction, start-up checks for transactions, retries wait (K810, review round)

A review of the K810 change found four gaps. Tests were written first: 13 of the 16 new tests failed on the source before this round, and three are controls. `test/stop.test.ts` grew from 17 to 27 tests and `test/transactions.test.ts` is new with 6. Suite: 107 → 123.

| Promise | Test |
| --- | --- |
| A session returned while start is asking `canMasquerade` stays ended | `start adds the borrowed session… > leaves a session ended that was stopped while start was being checked` |
| A sign-in the target makes while start is asking `canMasquerade` is kept | `…keeps the target's own sign-in made while start was being checked` |
| Four starts on one target at once each get a working session | `…gives every masquerader a working session when several start on one target at once` |
| Start answers 404 when the target was deleted while it was deciding | `…answers 404 when the target was deleted…` |
| Eight stops of one session at once all answer 200, `onStop` once, session gone | `many stops at once on one target > all eight answer 200…` |
| Eight masquerades of one target stopped at once all end, and the target's own session stays | `…eight masquerades of one target stopped at once all end, and only those` |
| A begin that throws is tried again; one that keeps throwing fails closed | `stop when a step around the delete fails > tries again…`, `…fails closed when beginning the transaction keeps throwing` |
| An `onStop` that throws on stop still clears the cookies and restores | `…still clears the cookies and restores the masquerader when onStop throws` |
| A commit with no answer, then the session found gone, is logged | `…logs it when a commit that gave no answer leaves nobody to report onStop` |
| Start-up refuses a database whose transaction can't run, and an adapter that gives none | `a database without transactions > stops start-up…` (2, on a standalone MongoDB) |
| `allowNoTransactions` must be a boolean | `…refuses an allowNoTransactions that is not true or false` |
| With `allowNoTransactions: true` a masquerade starts and stops on a standalone MongoDB | `allowNoTransactions: true > starts up, and a masquerade starts and stops without a transaction` |
| With the start-up check skipped and no opt-out, start refuses and adds nothing, and stop fails closed | `start-up checks skipped on a database without transactions > …` (2) |

What the overlap tests prove, and no more: the stop tests hold every request until all have signed in, then let them race, so the transaction's conflict and the retry are what keep the result right. The start tests hold start inside `canMasquerade` while one other change finishes, so they prove the fresh read, and the four-starts test proves the retry. Up to eight at once on one user is tested; more is not.

Skipped, with why: a sign-in through Payload's own login at the same moment as a Return. Masq's transaction doesn't cover it, so it is written as a known limit in the README and CHANGELOG with no test. The per-request check without a transaction has no test of its own; it goes through the same `revoke` that the stop test covers. A read or write that throws inside start has no test; start's catch is one block around `addSession`. Postgres and SQLite are not run, the start-up check included. Real outages are simulated by making one adapter call throw.

## 2026-11-26: stop deletes in a transaction, fails closed and reports `expired` accurately (K810)

A security fix. New file `test/stop.test.ts`, written first: 11 of its 17 tests failed on 0.1.2, and the other six are controls that passed before and after. Three older tests expected `expired: true` for a session that was alive, and now expect `false` and the session ended: two in `test/recheck.test.ts` and one in `test/masq.test.ts`. Suite: 90 → 107.

| Promise | Test |
| --- | --- |
| A sign-in the target makes while stop is running is kept | `stop removes the borrowed session in a transaction > keeps the target's own sign-in…` |
| Four stops at once report `onStop` once, with and without the state cookie, and each may restore | `…reports onStop once when several stops arrive at once` (2) |
| A failed delete: 500, `ok: false`, all cookies cleared, no restore, login redirect, no `onStop`, an error log | `stop fails closed… > signs the browser out…` (3: with the state cookie, without it, state cookie and no token) |
| `expired: false` when state and token match | `onStop's expired flag > is false when the state cookie and the borrowed token match` |
| A mismatched token beside the state cookie: the named session ends, `expired: false`, the other session is untouched (the target's own, another masquerader's, another target's) | `onStop's expired flag > is false when…` (3) |
| `expired: true` when the named session had ended, whatever else signs in | `…is true when the session the state cookie names has ended…` |
| No state cookie: the claim names the masquerader, `expired: false`, `restored: false` | `…is false, with the masquerader from the claim…` |
| A token past its hour reports `expired: true` | `…is true when the borrowed token has run out` (a one-second masquerade and a real wait) |
| The browser lost the token: an alive session is ended (`false`), a gone one reports `true` | `…lost the borrowed token…` (2), `masquerade refusals > reports a borrowed session that had already ended…` |
| A state cookie with no session id still ends a matching session, and on a mismatch ends nothing and doesn't say expired | `a state cookie issued before it carried the session id > …` (2) |

Skipped: the fail-closed case for a read that throws. (This note first said begin, read, write and commit share one catch. That was wrong for begin, which sat outside the retry loop until the review round below.) A non-overlapping repeat of stop reporting `onStop` twice is a known limit, written in the CHANGELOG, with no test. Not covered here and for the lead: Postgres and SQLite, where the id from the state cookie is turned into a number and that conversion has no test.

## 2026-11-26: borrowed sessions are rechecked on every request (K807)

A security fix. Before, a masquerade outlived the masquerader's permission for the rest of its hour, and a bearer token with no cookie had nothing to stop it. New file `test/recheck.test.ts`, written first: 9 of its first 12 tests failed on the old source. A review then found six more gaps, each with a test that fails on the old source: 18 tests, all passing. Two Server Component tests changed their expected banner from "You may no longer masquerade as this user." to "Your masquerade has ended.", because the session is now really gone. Suite: 49 → 67. A second review found that a borrowed token spelled loosely (padding or whitespace in the signature, spaces around the cookie name) signed in while Masq didn't see it as borrowed. Twelve tests now cover six spellings, each checked after a demotion and under read-only mode; ten failed on the old source (the percent-encoded cookie was already caught and stays as a guard). Suite: 67 → 79. A third review found that with `useSessions: false` the recheck did nothing, that `readOnly: 0` turned read-only off, that a repeated token was rechecked once per copy, and that stop picked the wrong claim when two borrowed tokens came in. Four tests, each failing on the old source, now cover them. Suite: 79 → 83. A fourth review found that the sessions check missed `0` and `''`, a plugin listed after Masq, and a built config changed before start-up, and that stop matched the claim by user only, so with two tokens for one target it could report the wrong masquerader or delete the target's own session. Each now has a test that fails on the old source: two config refusals, a refusal at start-up, a runtime check with sessions turned off after start-up, and two stop cases. Suite: 83 → 88. A fifth review found that with the state cookie present, stop still matched by user only. Two tests, both failing on the old source, cover the target's own token and another masquerader's token signing in beside the state cookie. Suite: 88 → 90.

| Promise | Test |
| --- | --- |
| A bearer token with no cookie stops working once the masquerader is demoted; the session is deleted and `onStop` gets `revoked: true` | `…a bearer token with no cookie stops working…` |
| The cookie stops working once the masquerader is demoted | `…the cookie stops working…` |
| The session ends when the target changes so the rule says no | `…ends when the target changes…` |
| The session ends when the masquerader account is deleted | `…ends when the masquerader account is deleted` |
| Return after a revoke restores nothing and reports `onStop` once | `…not restored by stop, and onStop is called once` |
| `recheck` gets both users, and `true` keeps the session | `the recheck option > passes the masquerader and the target…` |
| `false`, a truthy non-true, a resolved 1 and a throw all end the session | `the recheck option > ends the session on …` (4) |
| A failed delete runs the request signed out (cookie and bearer) | `fails closed > …deleting the borrowed session fails` |
| A failed read of the masquerader runs the request signed out, and the session works again once reads do | `fails closed > …reading the masquerader fails` |
| The target's own sign-in made during a check survives the revoke | `fails closed > keeps the target's own sign-in…` |
| Four requests at once revoke the session and report `onStop` once | `fails closed > reports onStop once…` |
| The stop endpoint with a trailing slash is left to the endpoint | `fails closed > …trailing slash` |
| A collection that isn't an auth collection is refused at startup | `config > refuses a collection…` |
| Ordinary sign-ins are never rechecked | `…leaves people's own sign-ins alone` |
| Control: an allowed session keeps working by cookie and bearer | `…keeps working while the rule still says yes` |
| A loosely spelled borrowed token (padding or whitespace in the signature, spaces around the cookie name) ends after a demotion and stays read-only | `other spellings of a borrowed token > …` (12) |
| `useSessions: false`, `0` and `''` are refused when the config is built | `config > refuses an auth collection with sessions turned off`, `…any other useSessions that Payload reads as off` |
| A plugin listed after Masq that turns sessions off makes start-up fail | `config > refuses to start when a plugin listed after masq turns sessions off` |
| With sessions turned off after start-up, a borrowed token signs nobody in, the admin's own token still works, and start refuses with no token cookie | `sessions turned off after start-up > …` |
| `readOnly` must be a boolean | `config > refuses a readOnly that is not true or false` |
| A token repeated in the cookie and the header is rechecked once | `repeated and paired borrowed tokens > rechecks a token repeated…` |
| Stop ends only the borrowed session that signed in, matched by user and session id, and names its masquerader in `onStop`, with or without the state cookie; the target's own session and another masquerader's session are left alone | `repeated and paired borrowed tokens > stop ends the borrowed session Payload signed in with…`, `stop reports the borrowed session that signed in > …` (4) |

Skipped: a separate GraphQL test. The strategy runs in Payload's shared auth step, which the REST `/me` and `payload.auth` tests already exercise.

## 2026-11-11 (re-read): the masqBy claim must be genuine

The re-read approved 1b4cf61 with one should: the stop endpoint read `masqBy` without checking its signature, so a plain user who sent their real token in `Authorization` and a cookie copy with a forged claim got a false `onStop` entry and lost their own session. The claim now counts only on a token signed with Payload's secret (HS256, as Payload checks its JWTs), and stop uses it only when the token signs in the user the request is authenticated as. Suite: 47 → 49.

| Promise | Test |
| --- | --- |
| A forged claim records nothing and ends nothing | `the masqBy claim must be genuine > a forged claim…` |
| A genuine borrowed token of someone else, beside a real sign-in, records nothing and ends nothing | `…a genuine borrowed token of someone else…` |

Mutation checks: signature not checked, 1 failure; claim not matched to the signed-in user, 1 (it survived until the second test was added). README notes added: a leftover masquerade cookie (up to 24 hours) makes forgot-password answer 403 until Return or expiry; the upgrade command signs everyone out; `/api/payload-jobs/run` isn't blocked.

## 2026-11-11 (later): security review of 6ba0366

The security review didn't approve 6ba0366. Each item below has a REST test (`handleEndpoints`) written first. Suite: 37 → 47.

| Promise | Test |
| --- | --- |
| Restoring a collection or global version is refused while masquerading (a global restore skips `beforeChange`, so globals now have a `beforeOperation` guard); the same restores work without a masquerade | `read-only over REST: every other write > refuses restoring collection and global versions…` |
| Unlock, forgot-password and reset-password are refused; the password is unchanged; unlock works without a masquerade | `…refuses unlock, forgot-password and reset-password` |
| Read-only holds for a borrowed token sent as `Authorization: JWT` or `Bearer` | `…Authorization header` |
| No nesting from a borrowed session without the state cookie | `…refuses nesting…` |
| Return ends the borrowed session with the state cookie gone, and restores nothing | `…stop ends the borrowed session…` |
| The README's upgrade step ends a 0.1.0-style borrowed session (no claim) | `…the documented upgrade step…` |
| `canMasquerade` must answer exactly `true`: a truthy value or a throw refuses start, search and restore (403, never 500), marks search results not allowed, and makes the components render nothing | `canMasquerade must answer exactly true > …` (3), `Server Components need an exact true` |

Payload 3.92's write operations that run `beforeOperation` were read from `node_modules/payload/dist`: collections `create`, `update`, `delete`, `restoreVersion`, `unlock`, `forgotPassword`, `resetPassword`; globals `update`, `restoreVersion`. All are refused now. Left allowed on purpose: `login` (it only records the sign-in, and blocking it could lock a masquerader out while a stale cookie lingers) and `refresh` (refused separately for borrowed tokens). Not reachable by any hook: `verifyEmail` (needs the emailed token) and `logout`.

Mutation checks (each fix reverted by a string replace, full suite run, file restored byte for byte), as failing tests: restoreVersion allowed 1; unlock allowed 1; resetPassword allowed 1; no global `beforeOperation` guard 1; stop ignoring the claim 1; `Authorization` header ignored 1; nesting check on the state cookie only 1; `exactlyTrue` accepting truthy values 4; `exactlyTrue` letting throws through 3; start check bypassing the helper 1. forgotPassword allowed survived the REST suite, because Payload's forgot-password also runs an internal `update` that the guard refuses; a hook-level test in `test/config.test.ts` now kills it (1).

0.1.0 borrowed tokens can't be told apart from normal sessions on the server, so the README and CHANGELOG now carry a required upgrade step: clear the sessions of the users who were masqueraded as (the borrowed session lives on the target, not the masquerader). The Local API command is tested; the `mongosh` equivalent is not.

## 2026-11-11: Server Components and real HTTP requests

Closes the two gaps the first audit left for the lead. Suite before: 19 tests. After: 37 (`test/rsc.test.tsx` 10, `test/rest.test.ts` 8).

| Promise | Test |
| --- | --- |
| The banner, account-page button, list cell, nav link and Masquerade view refuse signed-out people, people who may not masquerade, an admin whose permission was removed, and a tampered state cookie, and show no one's name or email when they refuse | `Server Components refuse > …` (7) |
| The banner names the target only while the borrowed session is live and the masquerader may still masquerade as them; otherwise it names nobody and offers the way back | `Server Components refuse > signed-out people holding a leftover state cookie…`, `…permission was removed mid-session…`, `…borrowed session is over, or that someone else is signed in under` |
| An allowed admin gets the button, cell, nav link and search view; no button on their own account; while masquerading a banner naming the target and no way to nest | `Server Components render for an allowed admin > …` (3) |
| Read-only everywhere Payload runs: REST creates, updates, bulk updates, deletes, bulk deletes and global writes refused; reads work; the same requests write when nobody is masquerading | `read-only over REST > …` |
| Same over GraphQL (`@payloadcms/next/routes` `GRAPHQL_POST`, from the dev dependencies): mutations on collections and globals refused, queries answered | `read-only over GraphQL > …` |
| Read-only holds when the browser drops the state cookie | `read-only over REST > stays read-only when the browser drops the state cookie…`, GraphQL test |
| A borrowed session can't be refreshed past its hour; a normal one still refreshes | `read-only over REST > does not let the borrowed session be refreshed past its hour` |
| Return over REST restores the own token, clears the state, and writes work again | `read-only over REST > returns over REST…` |

The harness mocks `next/headers` (the request's cookies), `next/navigation`, the admin's `DefaultTemplate` (a pass-through) and `@payloadcms/ui`'s `Button`. Payload, its auth and MongoDB (in memory) are real; REST goes through `handleEndpoints`, GraphQL through Payload's own route handler. Components are awaited like RSC and rendered with `react-dom/server`. Not seen in a real browser or a real Next.js server.

### Bugs found and fixed

1. **Read-only and the one-hour limit depended on a cookie the browser controls.** Dropping the `payload-masq` cookie (devtools) left a working borrowed session of the target that could create, change and delete as them, with no `masqueraderOf` record. The borrowed session could also be refreshed (`/refresh-token`, which the admin calls while you're active), past its hour. Fix: the borrowed token carries a `masqBy` claim; read-only, the global guard, `assertNotMasquerading`, the start endpoint's no-nesting check and the components treat that claim as masquerading too, and a `beforeOperation` hook on the masquerade collection refuses `refresh` for a borrowed token.
2. **The banner named the target to people it shouldn't.** With only a valid state cookie it showed the target's name and email to anyone at that browser: signed out after the borrowed session ended, signed in as someone else, or a masquerader who had lost permission. Fix: it names the target only when the signed-in user is the target and the masquerader may still masquerade as them; otherwise it says the masquerade has ended (or is no longer allowed), names nobody, and keeps **Return to my account**.
3. Smaller: the list cell, nav link and Masquerade view showed masquerade controls while masquerading as another admin, though starting would be refused (no nesting). They now hide, as the account-page button already did; the view says to return first.

Mutation checks (each fix reverted by a string replace, full suite run, file restored byte for byte): banner ignoring lost permission, 1 failure; banner trusting any signed-in viewer, 1; read-only keyed on the state cookie only, 3; refresh allowed, 1; borrowed token unmarked, 4; account-page button shown while masquerading, 2. The 0.1.0 banner fails 3 of the new component tests; the 0.1.0 read-only fails the dropped-cookie and refresh tests.

### Gaps skipped (and why)

- Rendering inside a real Next.js server or browser: the harness covers the components' own checks; the rest is Next and Payload's rendering.
- The client components' clicks (`fetch` calls to the endpoints): the endpoints themselves are tested over REST.

### Known limits (not bugs, recorded)

- Removing someone's permission doesn't end a borrowed session already running; it ends at its hour, or at return, which then signs them out. The banner stops naming the target straight away.
- Borrowed tokens issued before this fix carry no claim, so for them read-only still rests on the state cookie and refresh isn't refused. Masquerades started after the upgrade are covered; ending running ones at the upgrade clears this.

## 2026-11-10: first audit

Suite before: 9 tests. After: 19. Sources: the README, the option docs in `src/types.ts` and the comments in `src/plugin.ts` and `src/endpoints.ts`. There is no `docs/decisions.md`.

| Promise | Test |
| --- | --- |
| Endpoints, Masquerade view, banner, nav link, account-page field and list column are added | `masquerade > adds endpoints…` |
| A real one-hour session of the target; returns to the masquerader; the borrowed session ends on return | `masquerade > borrows a one-hour session…` |
| `onStart` gets the reason; `onStop` gets who, whom, expired, restored; `masqueraderOf(req)` | `masquerade > borrows a one-hour session…`, `refusals > reports an expired…`, `state and read-only edges > assertNotMasquerading…` |
| Never as yourself, no nesting | `masquerade > borrows a one-hour session…` |
| No public endpoints: signed out gets 401 on start and search | `refusals > refuses to start when signed out…`, `masquerade > searches users…` |
| `canMasquerade` decides, per target too; a missing user is 404; no browser sign-in is refused | `masquerade > borrows…` (member refused), `refusals > asks canMasquerade about the target…`, `refusals > refuses to start…` |
| `requireReason` refuses a blank reason | `refusals > asks canMasquerade about the target…` |
| Own token in an httpOnly cookie sent only to the stop endpoint | `refusals > scopes the cookies…` |
| Restore only a still-valid token of the same masquerader who may still masquerade | `masquerade > never restores from a forged state…`, `refusals > does not restore a masquerader who lost permission…`, `refusals > does not restore a valid token that belongs to someone other…` |
| Signed state cookie can't be forged, re-signed or malformed | `state and read-only edges > rejects a tampered…`, `masquerade > never restores from a forged state…` |
| Read-only: create, update, delete and global writes refused; reads work; the plugin's own writes and Payload bookkeeping still work; can be turned off | `options` (2), `masquerade > is read-only…`, `state and read-only edges > refuses deletes and global writes…` |
| `assertNotMasquerading` for server actions, off when read-only is off | `masquerade > is read-only…`, `state and read-only edges > assertNotMasquerading…` |
| Search only for people allowed to masquerade, read with their own access, never lists yourself, marks who they may use | `masquerade > searches users…`, `refusals > search lists only users the masquerader can read…` |
| Admins may masquerade as other admins when the rule says so | `masquerade > lets admins masquerade as other admins` |
| `enabled: false` adds nothing; a missing collection is refused | `options > adds nothing when disabled…` |

### Gaps added

- Start refusals: signed out (401), missing user (404), no browser sign-in, target-level `canMasquerade` refusal (403), blank reason when required.
- Cookie scope: all three httpOnly, the return token's path limited to the stop endpoint.
- Restore refusals: masquerader who lost permission (and is signed out), a valid token of someone else.
- Expired borrowed session reported to `onStop`.
- Search reads with the masquerader's own access; `allowed: false` for targets they may not use.
- State cookie: tampered body, another secret, malformed, missing fields.
- Read-only: deletes and global writes refused, globals untouched when read-only is off; `assertNotMasquerading` with read-only off; `masqueraderOf` without a masquerade.

### Gaps skipped (and why)

- Options that only pass a value through (`labelField` beyond the search label, `startPath`, `duration` other than the default, `adminBanner`, `adminView`, `listColumn` off): plain config wiring, and the defaults are already checked.
- Payload's own session and JWT handling: framework internals.

### For the lead

- The React Server Components (`MasqueradeField`, `MasqueradeCell`, `MasqueradeNavLink`, `MasqueradeView`, `MasqueradeBanner`) each hide themselves from people who may not masquerade, and none of that is tested. It needs a render harness with Next's `headers()` mocked, which is more than a small pass.
- REST and GraphQL writes while masquerading are only tested through the Local API with the request. A test through a real HTTP request would prove the "everywhere Payload runs" claim in the option docs.
