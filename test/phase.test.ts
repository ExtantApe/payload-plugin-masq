import { mongooseAdapter } from '@payloadcms/db-mongodb'
import type { MongoMemoryReplSet } from 'mongodb-memory-server'
import { buildConfig, getPayload, handleEndpoints, JWTAuthentication, type AuthStrategy, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { masqPlugin, STATE_COOKIE, type MasqPermissionArgs, type MasqStopArgs } from '../src/index.js'
import { startMongo } from './mongo.js'

// `canMasquerade` gets `phase`: 'recheck' only from the per-request recheck of a borrowed session, where the
// masquerader is a fresh database read, and 'start' everywhere the user is the one signed in on the request.
// The host here has its own auth strategy that marks the signed-in user with session-bound state
// (`secondStep`), as a second sign-in step would. A fresh database read never carries it.

const USERS = 'users'
type U = { id: string; email: string; role: string }
type Call = { phase: string; user: string; target: string | null }
const PW = 'correct-horse-battery'
const STEP = 'x-test-second-step'
let config: Promise<SanitizedConfig>
let payload: Payload
let mongo: MongoMemoryReplSet
let n = 0
const calls: Call[] = []
const stops: MasqStopArgs[] = []

/** Account rule: admins may masquerade as anyone but another admin. */
const accountRule = ({ user, target }: MasqPermissionArgs) => user.role === 'admin' && target?.role !== 'admin'
let rule: (a: MasqPermissionArgs) => boolean = accountRule

/** The host's own strategy: a signed-in session that passed the second step carries `secondStep` on `req.user`. */
const secondStep: AuthStrategy = {
  name: 'host-second-step',
  authenticate: async (args) => {
    if (args.headers.get(STEP) !== 'done') return { user: null }
    const out = await JWTAuthentication(args)
    if (out.user) (out.user as { secondStep?: boolean }).secondStep = true
    return out
  },
}

type Jar = Record<string, string>
const jarOf = (res: Response) =>
  Object.fromEntries(res.headers.getSetCookie().map((c) => c.split(';')[0]!.split('=')).map(([k, ...v]) => [k!, v.join('=')]))
const cookies = (jar: Jar) => ({ cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') })
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
const stepped = { [STEP]: 'done' }

function rest(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const h = new Headers(headers)
  if (body !== undefined) h.set('Content-Type', 'application/json')
  return handleEndpoints({ config, request: new Request(`http://localhost:3000/api${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }) })
}

const make = (role: string) =>
  payload.create({ collection: 'users', data: { email: `phase-${role}-${++n}@example.com`, password: PW, role } as never }) as unknown as Promise<U>
const signIn = async (u: U): Promise<Jar> => ({ 'payload-token': jarOf(await rest('POST', `/${USERS}/login`, {}, { email: u.email, password: PW }))['payload-token']! })
const start = (own: Jar, as: U, extra: Record<string, string> = {}, body: unknown = {}, query = '') => rest('POST', `/${USERS}/${as.id}/masq${query}`, { ...cookies(own), ...extra }, body)
const borrowed = (res: Response): Jar => {
  const set = jarOf(res)
  return { 'payload-token': set['payload-token']!, [STATE_COOKIE]: set[STATE_COOKIE]! }
}
const me = async (headers: Record<string, string>) => ((await (await rest('GET', `/${USERS}/me`, headers)).json()) as { user: { id: string } | null }).user
const setRole = (u: U, role: string) => payload.update({ collection: 'users', id: u.id, data: { role } as never, context: { masqInternal: true } })
const phases = () => [...new Set(calls.map((c) => c.phase))]
const take = () => calls.splice(0, calls.length)

beforeAll(async () => {
  mongo = await startMongo()
  config = buildConfig({
    secret: 'phase-test-secret-not-for-production',
    logger: { options: { level: 'silent' } },
    telemetry: false,
    typescript: { autoGenerate: false },
    db: mongooseAdapter({ url: mongo.getUri('masq-phase'), ensureIndexes: true }),
    collections: [
      {
        slug: 'users',
        auth: { useSessions: true, strategies: [secondStep] },
        access: { read: () => true },
        fields: [{ name: 'role', type: 'select', options: ['admin', 'member'], defaultValue: 'member' }],
      },
    ],
    plugins: [
      masqPlugin({
        canMasquerade: (a) => {
          calls.push({ phase: a.phase, user: String(a.user.id), target: a.target ? String(a.target.id) : null })
          return rule(a)
        },
        onStop: (a) => void stops.push(a),
      }),
    ],
  })
  payload = await getPayload({ config })
}, 120_000)

afterAll(async () => {
  await payload?.destroy()
  await mongo?.stop()
})

beforeEach(() => {
  rule = accountRule
  calls.length = 0
  stops.length = 0
})

describe('each call site passes its phase', () => {
  it("search, start, a refused start and stop ask with 'start'; only the borrowed-session recheck asks with 'recheck'", async () => {
    const [admin, admin2, member] = [await make('admin'), await make('admin'), await make('member')]
    const own = await signIn(admin)

    expect((await rest('GET', `/${USERS}/masq/search?q=phase`, cookies(own))).status).toBe(200)
    expect(calls.length).toBeGreaterThan(1)
    expect(calls).toContainEqual({ phase: 'start', user: admin.id, target: null })
    expect(phases()).toEqual(['start'])
    take()

    // Refused: asked about the target, then without one to choose 403 or 404.
    expect((await start(own, admin2)).status).toBe(403)
    expect(take()).toEqual([
      { phase: 'start', user: admin.id, target: admin2.id },
      { phase: 'start', user: admin.id, target: null },
    ])

    const res = await start(own, member)
    expect(res.status).toBe(200)
    expect(take()).toEqual([{ phase: 'start', user: admin.id, target: member.id }])

    const jar = borrowed(res)
    expect((await me(bearer(jar['payload-token']!)))?.id).toBe(member.id)
    expect((await me(cookies(jar)))?.id).toBe(member.id)
    expect(take()).toEqual([
      { phase: 'recheck', user: admin.id, target: member.id },
      { phase: 'recheck', user: admin.id, target: member.id },
    ])

    const back = await rest('POST', `/${USERS}/masq/stop`, cookies({ ...jar, ...jarOf(res) }))
    expect(await back.json()).toMatchObject({ restored: true })
    expect(take()).toEqual([{ phase: 'start', user: admin.id, target: null }])
  })

  it("a phase sent in the request is ignored: start still asks with 'start'", async () => {
    const [admin, member] = [await make('admin'), await make('member')]
    const res = await start(await signIn(admin), member, { phase: 'recheck', 'x-masq-phase': 'recheck' }, { phase: 'recheck' }, '?phase=recheck')
    expect(res.status).toBe(200)
    expect(take()).toEqual([{ phase: 'start', user: admin.id, target: member.id }])
  })

  it('people who are not masquerading are never asked with recheck', async () => {
    const member = await make('member')
    expect((await me(cookies(await signIn(member))))?.id).toBe(member.id)
    expect(calls).toEqual([])
  })
})

describe('a session-bound rule limited to start', () => {
  /** The host's rule: the account rule always, and the second step only where `user` is the signed-in session. */
  const hostRule = (a: MasqPermissionArgs) => accountRule(a) && (a.phase === 'recheck' || a.user.secondStep === true)

  it('refuses to start without the second step, and starts with it', async () => {
    rule = hostRule
    const [admin, member] = [await make('admin'), await make('member')]
    const own = await signIn(admin)
    expect((await start(own, member)).status).toBe(403)
    expect((await start(own, member, stepped)).status).toBe(200)
  })

  it('keeps the masquerade alive across rechecks, and ends it once the account rule stops holding', async () => {
    rule = hostRule
    const [admin, member] = [await make('admin'), await make('member')]
    const res = await start(await signIn(admin), member, stepped)
    expect(res.status).toBe(200)
    const jar = borrowed(res)
    for (let i = 0; i < 3; i++) {
      expect((await me(bearer(jar['payload-token']!)))?.id).toBe(member.id)
      expect((await me(cookies(jar)))?.id).toBe(member.id)
    }
    expect(stops).toEqual([])

    await setRole(admin, 'member')
    expect(await me(bearer(jar['payload-token']!))).toBeNull()
    expect(await me(cookies(jar))).toBeNull()
    expect(stops).toEqual([expect.objectContaining({ masqueraderId: admin.id, targetId: member.id, revoked: true })])
  })

  it('ends it when the target changes so the account rule says no', async () => {
    rule = hostRule
    const [admin, member] = [await make('admin'), await make('member')]
    const jar = borrowed(await start(await signIn(admin), member, stepped))
    expect((await me(cookies(jar)))?.id).toBe(member.id)
    await setRole(member, 'admin')
    expect(await me(cookies(jar))).toBeNull()
    expect(stops).toEqual([expect.objectContaining({ targetId: member.id, revoked: true })])
  })

  it('(control) the same session-bound condition applied in both phases ends the masquerade on its first recheck', async () => {
    rule = (a) => accountRule(a) && a.user.secondStep === true
    const [admin, member] = [await make('admin'), await make('member')]
    const res = await start(await signIn(admin), member, stepped)
    expect(res.status).toBe(200)
    expect(await me(cookies(borrowed(res)))).toBeNull()
    expect(stops).toEqual([expect.objectContaining({ revoked: true })])
  })
})
