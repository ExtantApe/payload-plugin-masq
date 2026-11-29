import type { AuthStrategy, AuthStrategyFunctionArgs, AuthStrategyResult, Payload } from 'payload'

import { type BorrowedClaim, borrowedClaims } from './state.js'

/** The name of Masq's recheck strategy. */
export const RECHECK = 'masq-recheck'

/** Payload's own sign-in strategy, which Payload puts last. */
const LOCAL_JWT = 'local-jwt'

/** How long the start-up confirmation waits for the recheck to answer. */
const PROBE_MS = 5_000

/**
 * The same headers without the given borrowed tokens, so a strategy reading them finds no token to sign in with.
 * The request's own headers are left as they are.
 */
export function withoutTokens(payload: Payload, headers: Headers, claims: BorrowedClaim[]): Headers {
  const out = new Headers(headers)
  const name = `${payload.config?.cookiePrefix ?? 'payload'}-token`
  for (const c of claims) {
    if (c.from === 'header') out.delete('Authorization')
    else {
      const kept = (out.get('Cookie') ?? '')
        .split(';')
        .filter((part) => part.split('=')[0]!.trim() !== name)
        .join(';')
      if (kept.trim()) out.set('Cookie', kept)
      else out.delete('Cookie')
    }
  }
  return out
}

/**
 * Strategy calls the recheck finished on, with the headers it left for the strategies after it. Payload hands one
 * arguments object to each strategy in turn, so the strategies after the recheck can tell that it finished on this
 * very request and that the headers they are handed are still the ones it left, tokens included.
 */
const rechecked = new WeakMap<object, { headers: Headers; auth: string | null; cookie: string | null }>()

/** Records that the recheck finished on this call, and the headers it left. Called by the recheck as it returns. */
export const markRechecked = (args: AuthStrategyFunctionArgs) => {
  const headers = args.headers
  rechecked.set(args, { headers, auth: headers?.get('Authorization') ?? null, cookie: headers?.get('Cookie') ?? null })
}

/** Whether the recheck finished on this call and the headers are still the ones it left, with the same tokens. */
const stillRechecked = (args: AuthStrategyFunctionArgs) => {
  const left = rechecked.get(args)
  const headers = args.headers
  return !!left && left.headers === headers && left.auth === (headers?.get('Authorization') ?? null) && left.cookie === (headers?.get('Cookie') ?? null)
}

/** The start-up confirmation calls, by their headers object, and whether the recheck saw them. */
const probes = new WeakMap<Headers, { ran: boolean }>()

/**
 * When this call is Masq's own confirmation that the recheck is reached, records that it ran and answers it the way
 * the recheck refuses a borrowed token: the headers later strategies read are replaced. Answers whether it was one.
 */
export function answerProbe(args: AuthStrategyFunctionArgs): boolean {
  const probe = args.headers ? probes.get(args.headers) : undefined
  if (!probe) return false
  probe.ran = true
  args.headers = new Headers()
  markRechecked(args)
  return true
}

/** Masq's wrappers around the strategies Payload holds, and the recheck entries confirmed to reach the recheck. */
const gates = new WeakSet<object>()
const proven = new WeakSet<object>()
/** Calls on which the recheck entry answered with a signed-in user. */
const answeredWithUser = new WeakSet<object>()

const logError = (payload: Payload, msg: string, err?: unknown) => payload.logger?.error(err === undefined ? { msg } : { err, msg })

/**
 * Wraps one strategy. Around the recheck, it passes no signed-in user on: the recheck never signs anyone in. Around
 * every other strategy, it hands over the headers without borrowed tokens unless the recheck has already finished
 * on this request and left the headers as they are, so a borrowed token only signs in after its recheck.
 */
function gate(payload: Payload, strategy: AuthStrategy): AuthStrategy {
  const authenticate = async (args: AuthStrategyFunctionArgs): Promise<AuthStrategyResult> => {
    if (strategy.name === RECHECK) {
      const result = await strategy.authenticate(args)
      if (!result?.user) return result
      answeredWithUser.add(args)
      logError(payload, 'payload-plugin-masq: the masquerade recheck strategy answered with a signed-in user; it is ignored')
      return { ...result, user: null }
    }
    if (stillRechecked(args)) return strategy.authenticate(args)
    let hidden: Headers | null = null
    try {
      const claims = borrowedClaims(payload, args.headers)
      if (claims.length) hidden = withoutTokens(payload, args.headers, claims)
    } catch (err) {
      logError(payload, 'payload-plugin-masq: could not read the request for a borrowed session; this strategy is skipped', err)
      return { user: null }
    }
    if (!hidden) return strategy.authenticate(args)
    if (strategy.name === LOCAL_JWT) logError(payload, 'payload-plugin-masq: a borrowed session reached sign-in before its recheck; this request runs signed out')
    const original = args.headers
    args.headers = hidden
    try {
      return await strategy.authenticate(args)
    } finally {
      if (args.headers === hidden) args.headers = original
    }
  }
  gates.add(authenticate)
  return { ...strategy, authenticate }
}

/** Wraps every strategy Payload holds that isn't wrapped yet, including ones other plugins wrapped or added since. */
export function gateStrategies(payload: Payload) {
  const list = payload.authStrategies
  if (!Array.isArray(list) || list.every((s) => gates.has(s?.authenticate))) return
  payload.authStrategies = list.map((s) => (gates.has(s?.authenticate) ? s : gate(payload, s)))
}

const recheckEntries = (payload: Payload) => (payload.authStrategies ?? []).filter((s) => s?.name === RECHECK)

/**
 * Confirms that calling the recheck entry Payload holds reaches Masq's recheck, with the same arguments object, and
 * that the recheck's answer comes back unchanged: no signed-in user, and the replaced headers seen by the caller.
 * Remembered per entry, so it runs again only when the strategies change.
 */
export async function proveRecheck(payload: Payload): Promise<void> {
  const entries = recheckEntries(payload)
  if (entries.length !== 1) return
  const entry = entries[0]!
  if (proven.has(entry.authenticate)) return
  const headers = new Headers()
  const probe = { ran: false }
  probes.set(headers, probe)
  const args: AuthStrategyFunctionArgs = { headers, payload, strategyName: entry.name, isGraphQL: false, canSetHeaders: false }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('the masquerade recheck did not answer in time')), PROBE_MS)
    })
    const result = await Promise.race([Promise.resolve(entry.authenticate(args)), timeout])
    if (probe.ran && stillRechecked(args) && args.headers !== headers && !result?.user && !answeredWithUser.has(args)) proven.add(entry.authenticate)
  } catch (err) {
    logError(payload, 'payload-plugin-masq: could not confirm the masquerade recheck', err)
  } finally {
    clearTimeout(timer)
    probes.delete(headers)
  }
}

/** What is missing from the recheck's place among the strategies Payload holds; empty when it is confirmed. */
export function missingRecheck(payload: Payload): string[] {
  const list = payload.authStrategies ?? []
  const entries = recheckEntries(payload)
  if (entries.length !== 1) return [entries.length ? 'the masquerade sign-in check (more than one strategy has its name)' : 'the masquerade sign-in check']
  const missing: string[] = []
  const at = list.indexOf(entries[0]!)
  const jwt = list.findIndex((s) => s?.name === LOCAL_JWT)
  if (jwt !== -1 && jwt < at) missing.push("the masquerade sign-in check (it must come before Payload's own sign-in)")
  if (!list.every((s) => gates.has(s?.authenticate))) missing.push('the masquerade sign-in check on every auth strategy')
  if (!proven.has(entries[0]!.authenticate)) missing.push('the masquerade sign-in check (calling its strategy did not reach it)')
  return missing
}
