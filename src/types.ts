import type { Payload, PayloadRequest } from 'payload'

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
  /** The borrowed session had already ended (expired or signed out). */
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
  /** Show a Masquerade column (button per row) in the users list by default. Default true. */
  listColumn?: boolean
  /** Add the "Masquerade" view (admin-only user search) and its nav link. Default true. */
  adminView?: boolean
  /**
   * An extra check run after `canMasquerade` (asked with `phase: 'recheck'`) on every request a borrowed session makes. Only an
   * answer of exactly `true` keeps the session; anything else, a thrown error included, ends it.
   * Use it for rules that don't belong in `canMasquerade`, such as a deny list. Keep it cheap:
   * it runs once per request while masquerading.
   */
  recheck?: (args: MasqRecheckArgs) => unknown
  onStart?: (args: MasqStartArgs) => void | Promise<void>
  onStop?: (args: MasqStopArgs) => void | Promise<void>
  enabled?: boolean
}

export type ResolvedMasqOptions = Required<Omit<MasqPluginOptions, 'onStart' | 'onStop' | 'startPath' | 'recheck'>> &
  Pick<MasqPluginOptions, 'onStart' | 'onStop' | 'recheck'> & {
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
}
