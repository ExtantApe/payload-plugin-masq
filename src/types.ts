import type { Payload, PayloadRequest } from 'payload'
import type React from 'react'

import type { MasqBannerColors } from './contrast.js'
import type { MasqText } from './text.js'

/** A user document of the masquerade collection (any auth collection). */
export type MasqUser = { id: number | string; email?: string | null } & Record<string, unknown>

/**
 * Why `canMasquerade` is being asked. Set by the plugin, never read from the request.
 *
 * - `'start'`: starting a masquerade, the search, the buttons and menu, and the return to your own account.
 *   `user` is the user signed in on this request, as your auth strategies built it.
 * - `'recheck'`: a borrowed session is still running (the per-request recheck, and the banner). `user` is the
 *   masquerader read fresh from the database, so anything your auth strategy only puts on `req.user` for a
 *   signed-in session (a second sign-in step, a switched session) is not there.
 */
export type MasqPhase = 'start' | 'recheck'

export type MasqPermissionArgs = {
  payload: Payload
  /** The user who wants to masquerade, or is masquerading. See `phase` for where it comes from. */
  user: MasqUser
  /** The account to masquerade as; absent when asking whether `user` may use masquerade at all (search, menu). */
  target?: MasqUser
  /**
   * `'start'` or `'recheck'`; see `MasqPhase`. Apply account rules (role, deny lists) in both phases. Only a rule
   * that depends on the signed-in session may be limited to `'start'`.
   */
  phase: MasqPhase
}

export type MasqStartArgs = { req: PayloadRequest; masquerader: MasqUser; target: MasqUser; reason: string | null }
export type MasqStopArgs = {
  req: PayloadRequest
  masqueraderId: string
  targetId: string
  /**
   * The borrowed session had already ended before this stop: its hour ran out, or it was signed out or revoked.
   * `false` when this stop ended it, and also when a state cookie from 0.1.7 or earlier did not match the session
   * in use and nothing was ended. Such a cookie names no session, so for one of those this is `true` only once its
   * hour has run out.
   */
  expired: boolean
  /** The masquerader's own session was restored. */
  restored: boolean
  /**
   * The plugin ended the borrowed session itself, because a recheck said no: `canMasquerade`
   * (or `recheck`) no longer answered exactly `true`, or either account is gone.
   */
  revoked?: boolean
}

export type MasqRecheckArgs = { payload: Payload; req?: PayloadRequest; masquerader: MasqUser; target: MasqUser }

export type MasqPluginOptions = {
  /** Auth collection to masquerade in. Default `users`. */
  collection?: string
  /**
   * Who may masquerade, and as whom. Required: there is no default, so nobody
   * can masquerade until you decide. Masquerading as oneself and nesting are
   * always refused.
   */
  canMasquerade: (args: MasqPermissionArgs) => boolean | Promise<boolean>
  /** Length of the borrowed session in seconds. Default 3600 (one hour). */
  duration?: number
  /**
   * Look, don't touch: refuse create, update and delete while masquerading, everywhere
   * Payload runs (REST, GraphQL, admin, Local API with the request). Payload's own
   * bookkeeping (preferences, document locks) still works so the admin behaves normally.
   * Default true. For your own server actions, call `assertNotMasquerading(payload, headers)`.
   */
  readOnly?: boolean
  /** Ask for a reason before starting; it is passed to `onStart`. Default false. */
  requireReason?: boolean
  /** Field shown as each user's name in the search. Default `email`. */
  labelField?: string
  /** Fields the admin search matches (`like`). Default `['email']`. */
  searchFields?: string[]
  /** Where to go after starting. Default: the admin dashboard. */
  startPath?: string
  /** Add the banner to the admin header. Default true. */
  adminBanner?: boolean
  /**
   * Hex colors for the banner and its Return button, for light and dark. Checked at start-up against WCAG 2.2 AA:
   * 4.5:1 for the banner text and the button text, 3:1 for the button against the banner. A set that fails, or isn't
   * hex, stops Payload from starting. The values are read once at start-up and the banner uses those copies. Default:
   * none, and the banner is white on a fixed dark red. The banner reads no CSS variables, so this option is the way to
   * give it a site's brand colors.
   */
  bannerColors?: MasqBannerColors
  /** Show a Masquerade column (button per row) in the users list by default. Default true. */
  listColumn?: boolean
  /** Add the "Masquerade" view (admin-only user search) and its nav link. Default true. */
  adminView?: boolean
  /**
   * A notice shown above the user search on the Masquerade view, for your own words about when to use it. Plain text
   * only (no HTML), or one string per language code, picked by the admin's language. Default: none.
   */
  notice?: MasqText
  /**
   * The line on the Masquerade view that says the session is logged. Plain text, or one string per language code.
   * Default: "This session is logged.", shown only when you set `onStart` or `onStop`, because Masq logs nothing
   * itself. Set your own wording to show it regardless, or `false` to hide it.
   */
  loggedHint?: MasqText | false
  /**
   * A React node of your own shown inside the banner, beside the Return button, while someone is masquerading. It
   * is called with no arguments, so it is told nothing about either account or the session. It is shown only in
   * the banner of a live masquerade, never to the person being viewed, outside a masquerade, or in the notice that
   * a masquerade is over. If it throws, rejects or takes longer than one second, the banner shows without it; the
   * banner and its Return button never depend on it. Default: none.
   */
  bannerSlot?: () => React.ReactNode | Promise<React.ReactNode>
  /**
   * An extra check run after `canMasquerade` (asked with `phase: 'recheck'`) on every request a borrowed session makes. Only an
   * answer of exactly `true` keeps the session; anything else, a thrown error included, ends it.
   * Use it for rules that don't belong in `canMasquerade`, such as a deny list. Keep it cheap:
   * it runs once per request while masquerading.
   */
  recheck?: (args: MasqRecheckArgs) => unknown
  /**
   * Run on a database that has no transactions. Unsafe when requests overlap: a start or a stop can then undo
   * another one's change to the same user's sessions, so an ended borrowed session can come back and a sign-in
   * can be lost. Without it, Masq refuses to start when a transaction can't be run, and refuses to start or
   * end a borrowed session without one. Default false.
   */
  allowNoTransactions?: boolean
  onStart?: (args: MasqStartArgs) => void | Promise<void>
  onStop?: (args: MasqStopArgs) => void | Promise<void>
  enabled?: boolean
}

export type ResolvedMasqOptions = Required<Omit<MasqPluginOptions, 'onStart' | 'onStop' | 'startPath' | 'recheck' | 'notice' | 'loggedHint' | 'bannerColors' | 'bannerSlot'>> &
  Pick<MasqPluginOptions, 'onStart' | 'onStop' | 'recheck' | 'notice' | 'loggedHint' | 'bannerColors' | 'bannerSlot'> & {
    startPath: string
    apiRoute: string
    adminRoute: string
    /** Set when Payload starts: true once read-only masquerade is confirmed on everything Payload built. Start needs it. */
    guarded?: boolean
  }

/** The signed state of an active masquerade (in an httpOnly cookie). */
export type MasqState = {
  /** Masquerader id. */
  by: string
  /** Target id. */
  as: string
  /** Started (ISO). */
  at: string
  /** Borrowed session ends (ISO). */
  until: string
  /**
   * Id of the borrowed session, so stop ends exactly the session this state was issued with. Missing on a cookie
   * issued by an older version.
   */
  sid?: string
}
