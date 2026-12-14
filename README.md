# payload-plugin-masq

Masquerade for [Payload](https://payloadcms.com) 3: an admin signs in as another user to see
the site and admin exactly as they do, then returns to their own account with one click.
Built for support and troubleshooting.

> **Beta (0.x).** Used in production on a live site. Feedback and issues welcome.

## What you get

- **Masquerade as this user**: a button on each account page, shown only to people allowed
  to masquerade as that user.
- **Masquerade area** (`/admin/masquerade`): a "Masquerade as…" autocomplete for quick
  switching, plus a user search with a Masquerade button on every result. Only people allowed to
  masquerade see it, and the search reads with their own access, so it never lists anyone
  they could not already see. The users list gets a Masquerade column with a button per row.
- **A banner** in the admin (and on your site, with `<MasqueradeBanner />`): who you are
  masquerading as, the time left, and **Return to my account**. Once the borrowed session is
  over, or you're no longer allowed to masquerade as that user, it names nobody and only offers
  the way back.
- **A real, short session**: the masquerader gets a genuine Payload session of the target
  (the same mechanism as a normal login, sessions included), so every access rule applies
  exactly as for that user. One hour by default, and it can't be refreshed past that.
- **Safe return**: your own token waits in an httpOnly cookie sent only to the stop endpoint,
  and comes back only if it is still valid and you are still allowed to masquerade. The
  borrowed session is ended when you return.
- **Audit hooks**: `onStart` (with an optional reason) and `onStop`, and `masqueraderOf(req)`
  so your audit trail can record who really made a change.
- **Read-only** (default): look everywhere the user can, but change nothing. While
  masquerading, Payload refuses (403) on every collection: create, update, delete (single and
  bulk), restoring a version, unlock, forgot-password and reset-password; and on every global:
  update and restoring a version. That covers the collections Payload adds itself (folders,
  query presets, jobs) and the collections and globals other plugins add or rebuild after Masq.
  Running, queueing and cancelling jobs is refused too, at `/api/payload-jobs/run`,
  `/api/payload-jobs/handle-schedules` and through `payload.jobs` when you pass the request.
  That holds over REST, GraphQL and the Local API when you pass the request. The borrowed token
  itself is marked, so clearing the masquerade cookie doesn't lift it, whether the token comes
  in the cookie or an `Authorization` header. Still allowed: reads, Payload's own bookkeeping
  (preferences, document locks), signing in, signing out, and the plugin's own return. Not
  covered: your own endpoints and server actions, and custom endpoints other plugins add (call
  `assertNotMasquerading(payload, headers)` in yours), Local API calls made without the
  request, writes made straight through `payload.db` or `payload.kv`, and email verification
  links, which Payload runs without hooks.
- **Checked at start-up.** When Payload starts, Masq puts read-only mode on everything Payload
  built and checks it. If it can't confirm that, Payload doesn't start, and the error names
  what was missing. If Payload starts with `disableOnInit`, the same check runs when a
  masquerade starts and on every request with a borrowed session. If it later can't confirm it
  (for example after a dev reload), start answers 503 "Masquerade is unavailable right now. The
  server log says why." and the log says what was missing, and a running borrowed session signs
  in as nobody until it's back.
- **A leftover masquerade cookie** lasts up to 24 hours if you never press **Return to my
  account** (for example, the borrowed hour ran out). Until it's cleared, that browser is
  treated as masquerading, so forgot-password and other writes answer 403. Press **Return to my
  account** in the banner to clear it, or wait for the cookie to expire.
- **`canMasquerade` must answer exactly `true`.** A truthy value, or an error it throws, is a
  no: the endpoints refuse and the components show nothing.
- **How start answers a refusal.** If `canMasquerade` with no target isn't `true` for you,
  start answers 403 for any id but your own that it won't let you use. If it is `true`, you get
  404 "User not found." for a missing user, and for a refused user your own read access doesn't
  find; a refused user you can read answers 403. So make `canMasquerade` answer `true` with no
  target for the people who may use masquerade. A failure while loading the user is logged and
  answered like a missing user.
- **Checked on every request.** While a borrowed session is live, every request that carries
  its token, in the cookie or an `Authorization` header, asks `canMasquerade` again with
  `phase: 'recheck'` and the masquerader and the target loaded fresh, then your `recheck` if you
  set one. See **`canMasquerade` and `phase`** below. If the answer
  is no (the masquerader was demoted or deleted, or the target changed so the rule refuses),
  the borrowed session is deleted on that request, the request runs signed out, and `onStop`
  gets `revoked: true`. If the check itself fails (a read or the delete throws), the borrowed
  token is ignored for that request, so it runs signed out. The cost is two reads by ID on
  requests that carry a borrowed token. Every request that carries any token also has its token
  signature checked once per auth strategy, with no extra reads; other requests cost nothing.
- **Other plugins that wrap auth strategies.** The check is an auth strategy that Masq puts
  first on its collection. Plugins that wrap every strategy in their own `onInit` (Hats and MFA
  do) can sit before Masq in `plugins`. At start-up, and again whenever the strategies change,
  Masq confirms that calling the strategy Payload holds still runs the check and hands its
  answer back unchanged; if not, Payload doesn't start, or start answers 503 and borrowed tokens
  sign in as nobody. No strategy, in front of the check or after it, is handed a borrowed token
  on a request the check hasn't finished, or once the headers it left have changed. The check
  must come before Payload's own sign-in.
- **Limits of the check.** A strategy added or swapped in after start-up isn't covered until the
  check next runs, on the next request that carries a borrowed token. Signing the masquerader out everywhere doesn't end a borrowed session; if that
  should end it, check it in `recheck`. `recheck` runs before anyone is signed in, so
  `req.user` isn't set yet; use the `masquerader` and `target` it gets. The token is read from
  the cookie even on cross-site requests, the same as Payload's own sign-in. Behind a Next.js
  `basePath`, stopping a revoked masquerade can report `onStop` twice.
- **Return ends one session.** **Return to my account** ends the borrowed session its masquerade
  cookie was issued with, also when the browser has lost the borrowed token. `onStop` gets
  `expired: true` only when that session had already ended. If Return can't confirm the session
  ended, it answers 500, signs the browser out, sends it to the login page, skips `onStop` and
  logs an error; the borrowed session then ends with its hour at the latest, and the per-request
  check still covers it. Pressing Return again after it has finished reports `onStop` a second
  time, with `expired: true`.
- **A database with transactions.** Masq starts and ends borrowed sessions inside a transaction.
  At start-up it begins one, reads in it and commits; if that fails, Payload doesn't start and the
  error says why. MongoDB needs a replica set. Tested on a MongoDB replica set only.
- **`allowNoTransactions: true` is unsafe when requests overlap.** It skips that check and lets
  Masq change sessions without a transaction. Requests that arrive together can then undo each
  other's changes to a user's sessions, so use it only on a single-user development database. On
  a standalone MongoDB also set `transactionOptions: false` on the adapter.
- **Payload's own sign-in.** A sign-in by the target at the same moment as a start or a Return of
  a masquerade of them can undo that change, and Masq can't prevent it. A borrowed session stays
  read-only, checked on every request, never refreshed, and over with its hour. Not tested.
- **Many changes at once.** Starts and Returns that collide on one user retry after a short random
  wait, up to twelve times, about two seconds at most. Tested with eight at once. Past that, the
  answer is a 500 as described above.
- Never as yourself, no nesting, no public endpoints: masquerading needs a signed-in user the
  rules allow.

## Upgrading from 0.1.7

Masq now needs a database with transactions and checks for one at start-up. On MongoDB that
means a replica set. A host that can't run them sets `allowNoTransactions: true`, which is
unsafe when requests overlap. On a standalone MongoDB, also set `transactionOptions: false` on
the adapter. A masquerade started on 0.1.7 or earlier (at most 24 hours old) that is still open
after the upgrade can't be matched to its session. For that one, Return ends nothing and
reports `expired: false` until its hour is over.

## Upgrading from 0.1.4

Nothing to run. After upgrading, start your app once and check that it starts. If it refuses
with "read-only masquerade could not be put in place", the error lists what Masq couldn't
guard; usually another plugin replaced hooks or access after start-up. Check any job runner,
cron or hook of yours that runs, queues or cancels jobs with a request: while that request is
masquerading, it now gets 403.

## Upgrading from 0.1.2

End running masquerades before upgrading. Each person masquerading can press **Return to my
account**. To end them all at once, run the command under **Upgrading from 0.1.0** below. It
signs every user out.

## Upgrading from 0.1.0

Required, once: before or right after upgrading, end every running masquerade. Borrowed
sessions started by 0.1.0 carry no mark, so with the masquerade cookie cleared they can still
write, and Payload keeps refreshing them. There is no sound way to tell them apart from normal
sessions afterwards. A borrowed session is stored on the **target's** account, so signing the
masquerader out isn't enough. The commands below clear **everyone's** sessions, so every user
is signed out once and signs in again. (Clearing only the masqueraded users' sessions would be
enough, but no command for that is given here because none has been tested.)

With the Local API (any database adapter; tested), for the default `users` collection:

```ts
await payload.db.updateMany({ collection: 'users', where: {}, data: { sessions: [] } })
```

Or on MongoDB from the command line (the same change, not tested here):

```sh
mongosh "$DATABASE_URI" --eval 'db.users.updateMany({}, { $set: { sessions: [] } })'
```

From 0.1.2, Masq needs `useSessions` left out or set to `true` on its auth collection, because it
ends a borrowed token by deleting its session. Any other value (`false`, `0`, an empty string)
stops the build. It checks again when Payload starts, so a plugin listed after Masq or a change
to the built config that turns sessions off stops start-up too. If sessions are off anyway, for
example when start-up checks were skipped, no borrowed token signs anyone in and no masquerade
can start. If you ran 0.1.0 or 0.1.1 that way, changing
`PAYLOAD_SECRET` is the only way to end the old tokens, and it signs everyone out.

## On its own, and with others

**On its own:** it needs an auth collection (default `users`) with sessions on, which is Payload's default, and your `canMasquerade`. It doesn't need any other plugin. Auditing is up to your `onStart` and `onStop`.

**Needs:** Payload `^3.80.0`, `@payloadcms/next` `^3.80.0`, `@payloadcms/ui` `^3.80.0`, Next.js `>=15` and React `>=19` as peer dependencies. No other EXTANT APE plugin is required.

**Works with:**
- **Audit Trail:** call Audit Trail's `recordEvent` from `onStart` and `onStop` (with `masquerade` in its `actions`), and use `masqueraderOf(req)` in its `via` so a change made while masquerading says who really made it.
- **Hats:** as Hats' design describes, Hats' `blocked(req)` refuses switching while masquerading, and your `canMasquerade` refuses a switched session (`hatsStateOf(user).via`) when `phase` is `'start'`. On `'recheck'`, `user` is read fresh from the database and carries no Hats state, so that check only means something at start.

**Color Theory:** The banner and its Return button don't read Color Theory's tokens, or any other CSS variable. A site that wants its brand colors on the banner passes them in `bannerColors`, where Masq checks them at start-up. See "Banner colors" below. The admin's user search uses Payload's own `--theme-*` variables, like the rest of the admin.

**Family:** It's part of the **Identity** family (a working draft): plugins designed to sit together for accounts and access.

## Install

```bash
npm install @extantape/payload-plugin-masq
```

```ts
import { masqPlugin } from '@extantape/payload-plugin-masq'

export default buildConfig({
  plugins: [
    masqPlugin({
      // Required. Who may masquerade (target absent = may they use masquerade at all).
      canMasquerade: ({ user, target }) => user.role === 'admin',
      onStart: async ({ req, masquerader, target, reason }) => {
        await req.payload.create({
          collection: 'audit-log',
          data: { action: 'masquerade-start', by: masquerader.id, user: target.id, reason },
          req,
        })
      },
      onStop: async ({ req, masqueraderId, targetId, expired, revoked }) => {
        /* … */
      },
    }),
  ],
})
```

Then run `payload generate:importmap`. Add the banner to your site layout (a Server
Component) so masqueraders see it outside the admin too:

```tsx
import { MasqueradeBanner } from '@extantape/payload-plugin-masq/rsc'

<MasqueradeBanner payload={payload} />
```

## `canMasquerade` and `phase`

`canMasquerade` gets `{ payload, user, target?, phase }`. Masq sets `phase` itself at every place
it asks; nothing in the request can change it.

- **`'start'`**: starting a masquerade, the search, the buttons, the Masquerade area and its
  menu link, and the return to your own account. `user` is the user signed in on that request,
  as your auth strategies built it. On the return, it is signed in from their own token alone,
  without the request's other cookies; a no there signs them out instead of restoring them.
- **`'recheck'`**: a borrowed session is running, on every request it makes and in the banner.
  `user` is the masquerader read fresh from the database by ID. Anything your own auth strategy
  only puts on `req.user` for a signed-in session, such as a second sign-in step or a switched
  session, isn't there.

Apply account rules (role, deny lists, anything stored on the account) in both phases. That is
what ends a masquerade when the masquerader is demoted or the target changes. Limit only
session-bound rules to `'start'`; otherwise they fail on the first recheck and end every
masquerade.

Because those rules only run at `'start'`, losing the second sign-in step, or signing out of your
own account, leaves a running masquerade going until it expires or is stopped. If either should
end it, check it in `recheck`, for example against `masquerader.sessions`. And if the mark
travels in a request cookie or header, as in the example below, the return to your own account
won't see it, so it sends you to sign in again.

```ts
canMasquerade: ({ user, target, phase }) => {
  // Account rules: both phases.
  if (user.role !== 'admin' || target?.role === 'admin') return false
  // Session-bound: only the signed-in session carries it, so only at start.
  return phase === 'recheck' || user.secondStepDone === true
},
```

## Options

| Option | Default | |
|---|---|---|
| `canMasquerade` | (required) | `({ payload, user, target?, phase }) => boolean`. No default: nobody can masquerade until you decide. `phase` is `'start'` or `'recheck'`; see above. |
| `collection` | `'users'` | Auth collection. |
| `duration` | `3600` | Seconds the borrowed session lasts. |
| `readOnly` | `true` | Refuse create, update and delete while masquerading. |
| `requireReason` | `false` | Ask for a reason; passed to `onStart`. |
| `labelField` | `'email'` | Name shown in the search and banner. |
| `searchFields` | `['email']` | Fields the search matches. |
| `startPath` | admin route | Where to go after starting. |
| `adminBanner` | `true` | Banner in the admin header. |
| `adminView` | `true` | Masquerade area and nav link. |
| `listColumn` | `true` | Masquerade column in the users list (added to `defaultColumns`). |
| `allowNoTransactions` | `false` | Start on a database that can't run transactions. Unsafe when requests overlap: see the limits above. |
| `bannerColors` | none | Hex colors for the banner and Return button, as `{ light, dark }`. Checked against WCAG 2.2 AA at start-up; a set that fails stops Payload from starting. Without it the banner is white on dark red. See "Banner colors". |
| `bannerSlot` | none | `() => ReactNode`. Your own node, shown inside the banner beside the Return button while a masquerade is live. It is called with no arguments, so it is told nothing about either account. Shown only to the masquerader on the borrowed session's own token: never to the person viewed, outside a masquerade, after the hour is up, or in the notice that a masquerade is over. It sits in a clipped box, so it can't cover the Return button. If it throws, rejects or takes over a second, the banner shows without it, and the log says only timeout or error. A function that blocks the thread with a busy loop can't be cut short. Anything but a function stops Payload from starting. |
| `notice` | none | A note shown above the user search on the Masquerade view, in your own words. Plain text (no HTML), or one string per language code such as `{ en: '…', fr: '…' }`, picked by the admin's language. |
| `loggedHint` | `'This session is logged.'` | The line on the Masquerade view, and at the end of the hint under the account-page button, that says the session is logged. Shown by default only when you set `onStart`, because Masq writes no log itself and `onStop` doesn't run on a timeout, a fail-closed stop or a throw. Give your own wording (a string, or one per language code) to show it either way, or `false` to hide it. |
| `recheck` | | `({ payload, req, masquerader, target }) => boolean`, asked on every request a borrowed session makes, after `canMasquerade` with `phase: 'recheck'`. Only exactly `true` keeps the session; anything else, or a throw, ends it. Use it for checks `canMasquerade` doesn't make, such as a deny list. `req.user` isn't set yet. |
| `onStart`, `onStop` | | Audit hooks. `onStop` gets `revoked: true` when the per-request check ended the session. |
| `enabled` | `true` | |

## Banner colors

The banner and its Return button use one set of four colors. Out of the box that set is fixed:

| Part | Color |
|---|---|
| Banner background | `#7c2d12` |
| Banner text | `#ffffff` |
| Button background | `#ffffff` |
| Button text | `#7c2d12` |

**To use your brand colors, pass them in `bannerColors`.** Masq checks them at start-up:

```ts
masqPlugin({
  canMasquerade,
  bannerColors: {
    light: { background: '#1e3a5f', text: '#ffffff', buttonBackground: '#ffffff', buttonText: '#1e3a5f' },
    dark: { background: '#f1e4d3', text: '#2b1a0e', buttonBackground: '#2b1a0e', buttonText: '#f1e4d3' },
  },
})
```

`light` is used in both modes unless you give `dark`, which applies under `data-theme="dark"`, the attribute Payload and Color Theory both set. With only `dark`, light mode keeps the fixed colors. At start-up Masq computes the contrast ratios and refuses to start if any set fails: 4.5:1 for the banner text and for the button text, and 3:1 for the button against the banner (WCAG 2.2 AA, success criteria 1.4.3 and 1.4.11). The error names the pair and its ratio. Masq never falls back to the fixed colors for a failing set, so a bad color shows up when you deploy. Values must be `#rgb` or `#rrggbb`. Masq reads each value once at start-up and keeps its own copy, so the colors on the page are the ones it checked. The same check is exported as `bannerColorProblems(set)` and `contrastRatio(a, b)`, for a design tool or a test of your own.

**The banner reads no CSS variables**, so it doesn't pick up Color Theory's `--palette-*` tokens and has no `--masq-*` variables to set. CSS falls back one variable at a time. A site that defined `--palette-primary` without `--palette-on-primary`, or gave one variable a value the browser rejects, would get a banner color from one place and a text color from another, and Masq can't read your CSS to check that pair. A whole set, checked before Payload starts, can't end up mixed. On a Color Theory site, copy the hex values of the colors you want into `bannerColors`.

A checked set is written into the page as literal hex values with `!important`, which is how it replaces the fixed colors in both modes. Your own stylesheet can still override the banner with stronger rules, and Masq doesn't check those.

The fixed colors pass the same check, and a test keeps them that way. Not seen in a real browser yet.

## Notice and logged hint

The Masquerade view can carry a note from you, and a line saying the session is logged:

```ts
masqPlugin({
  canMasquerade,
  onStart,
  notice: 'Masquerade only for a support ticket. Note the ticket number as the reason.',
  // loggedHint: 'Every masquerade is recorded.', // your wording
  // loggedHint: false,                           // hide it
})
```

Both show above the search, only to people who may masquerade. The notice is a labeled note
(`role="note"`) and the hint is a paragraph, and the search box points at both with
`aria-describedby`, so a screen reader reads them when focus lands in the box. They use the admin
theme's text color on its own background, so they follow light and dark mode. Everything is
rendered as text, so HTML in a string shows as typed.

The same line goes at the end of the short hint under the **Masquerade as this user** button on
each account page, under the same rule, and the button points at that hint with
`aria-describedby`. The button in each row of the users list has no hint.

Masq doesn't log anything itself. The hint appears by default only when you set `onStart`, so it never promises a log that your site doesn't keep. If you pass `loggedHint` yourself,
it shows whatever you have set. Both options must be a non-empty string or an object with at least one language code and a non-empty string for each (and `loggedHint` may be `false`). Start-up refuses an empty string, an array or an empty object, so an empty `loggedHint` can't hide the hint by accident.

## `masqStateOf` reads the cookie only

`masqStateOf(payload, headers)` and `masqueraderOf(req)` read Masq's signed state cookie and
nothing else. A request that carries a borrowed session token without that cookie (a script or
another client that was handed the token, for example) isn't seen by them: they answer no state
and `null`. The token itself is still checked on every request, and read-only mode still applies
to it, so it can't write. What it means for your site: don't use `masqueraderOf` alone to decide
who made a change over an API. In an audit trail, also record the signed-in user, and use
`assertNotMasquerading(payload, headers)` (which does look at the token) for your own server
actions.

## Endpoints

On the auth collection (`/api/users/…`): `POST /:id/masq` (start, body `{ reason? }`),
`POST /masq/stop` (return) and `GET /masq/search?q=` (admin search). All need a signed-in
user that `canMasquerade` allows. See **How start answers a refusal**
above.

## Acknowledgements

[payload-plugin-masquerade](https://github.com/manutepowa/payload-plugin-masquerade) came first
and is worth a look. We built this one because our direction differed in ways too large to
merge: a short borrowed session that ends on return, restore only for a still-valid masquerader,
an access-checked admin-only search, a banner on the site as well as the admin, and audit hooks.

## License

MIT
