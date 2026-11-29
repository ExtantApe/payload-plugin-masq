import { mongooseAdapter } from '@payloadcms/db-mongodb'
import type { MongoMemoryReplSet } from 'mongodb-memory-server'
import { type AuthStrategy, type AuthStrategyFunctionArgs, BasePayload, buildConfig, type Config, getPayload, handleEndpoints, type Payload, type Plugin, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { masqPlugin, STATE_COOKIE, type ResolvedMasqOptions } from '../src/index.js'
import { READ_ONLY_MESSAGE } from '../src/plugin.js'
import { startMongo } from './mongo.js'

// Masq beside plugins that wrap every auth strategy in their own onInit, before Masq's start-up check, the way
// role and second-step plugins do. Real Payload on in-memory MongoDB, through its REST router.

type U = { id: string; email: string; role: string }
type Jar = Record<string, string>
type Wrap = (strategy: AuthStrategy) => AuthStrategy['authenticate']
const PW = 'correct-horse-battery'
const AUTH = 'users'
let config: Promise<SanitizedConfig>
let payload: Payload
let mongo: MongoMemoryReplSet
let admin: U
let member: U
let n = 0
/** What the strategy on the earlier auth collection saw: whether the request's token was in its headers. */
const peeked: boolean[] = []

const cookieHeader = (jar: Jar) =>
  Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
const jarOf = (res: Response) =>
  Object.fromEntries(res.headers.getSetCookie().map((c) => c.split(';')[0]!.split('=')).map(([k, ...v]) => [k!, v.join('=')]))

function rest(method: string, path: string, jar: Jar, body?: unknown) {
  const headers = new Headers({ cookie: cookieHeader(jar) })
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  return handleEndpoints({ config, request: new Request(`http://localhost:3000/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }) })
}

async function signIn(u: U): Promise<Jar> {
  const res = await rest('POST', `/${AUTH}/login`, {}, { email: u.email, password: PW })
  expect(res.status).toBe(200)
  return { 'payload-token': jarOf(res)['payload-token']! }
}

async function masquerade(as: U, by: U = admin): Promise<Jar> {
  const res = await rest('POST', `/${AUTH}/${as.id}/masq`, await signIn(by), {})
  expect(res.status).toBe(200)
  const set = jarOf(res)
  return { 'payload-token': set['payload-token']!, [STATE_COOKIE]: set[STATE_COOKIE]! }
}

const me = async (jar: Jar) => ((await (await rest('GET', `/${AUTH}/me`, jar)).json()) as { user: U | null }).user
const sessionsOf = async (u: U) => (((await payload.findByID({ collection: 'users', id: u.id, showHiddenFields: true })) as { sessions?: unknown[] }).sessions ?? []).length
const make = (role: string) =>
  payload.create({ collection: 'users', data: { email: `wrapped-${role}-${++n}@example.com`, password: PW, role } as never }) as unknown as Promise<U>

/** Wraps every strategy in onInit after the earlier onInit has run, as role and second-step plugins do. */
const wrapsInOnInit =
  (wrap: Wrap): Plugin =>
  (c: Config): Config => {
    const onInit = c.onInit
    return {
      ...c,
      onInit: async (p) => {
        await onInit?.(p)
        p.authStrategies = p.authStrategies.map((strategy) => ({ ...strategy, authenticate: wrap(strategy) }))
      },
    }
  }

/** Like a role plugin: a signed-in user of the collection comes back as a narrowed copy. */
const narrows: Wrap = (strategy) => async (args) => {
  const result = await strategy.authenticate(args)
  const user = result.user
  if (!user || user.collection !== AUTH) return result
  return { ...result, user: { ...user, narrowed: true } }
}

/** Like a second-step plugin: a signed-in user of the collection may be signed out, otherwise passed on as is. */
const mayRefuse: Wrap = (strategy) => async (args) => {
  const result = await strategy.authenticate(args)
  const user = result.user as (U & { collection?: string }) | null
  if (!user || user.collection !== AUTH) return result
  return user.role === 'locked' ? { ...result, user: null } : result
}

/** Only the recheck entry gets the given wrapper; the others are passed through by reference. */
const onlyRecheck =
  (wrap: Wrap): Wrap =>
  (strategy) =>
    strategy.name === 'masq-recheck' ? wrap(strategy) : strategy.authenticate

/** A strategy on an auth collection listed before Masq's, recording whether it was handed the request's token. */
const peek: AuthStrategy = {
  name: 'peek',
  authenticate: ({ headers }: AuthStrategyFunctionArgs) => {
    peeked.push(/payload-token=/.test(headers.get('Cookie') ?? ''))
    return { user: null }
  },
}

const baseConfig = (url: string, plugins: Plugin[]) =>
  buildConfig({
    secret: 'wrapped-test-secret-not-for-production',
    logger: { options: { level: 'silent' } },
    telemetry: false,
    typescript: { autoGenerate: false },
    db: mongooseAdapter({ url, ensureIndexes: true }),
    collections: [
      { slug: 'staff', auth: { strategies: [peek] }, fields: [] },
      { slug: 'users', auth: true, access: { read: () => true }, fields: [{ name: 'role', type: 'text' }] },
      { slug: 'notes', access: { create: () => true, read: () => true }, fields: [{ name: 'text', type: 'text' }] },
    ],
    plugins,
  })

/** Masq listed last, after the plugins that wrap the strategies, as a host that wants its guards on everything has it. */
const masqLast = (wrappers: Plugin[]) => [...wrappers, masqPlugin({ canMasquerade: ({ user }) => user.role === 'admin' })]

async function startRefused(name: string, wrappers: Plugin[], pattern: RegExp) {
  const other = new BasePayload()
  try {
    await expect(other.init({ config: await baseConfig(mongo.getUri(name), masqLast(wrappers)) })).rejects.toThrow(pattern)
  } finally {
    await other.destroy()
  }
}

/** Runs `body` with the strategies Payload holds replaced by `replace`, then puts them back. */
async function withStrategies(replace: (list: AuthStrategy[]) => AuthStrategy[], body: () => Promise<void>) {
  const saved = payload.authStrategies
  payload.authStrategies = replace(saved)
  try {
    await body()
  } finally {
    payload.authStrategies = saved
  }
}

beforeAll(async () => {
  mongo = await startMongo()
  config = baseConfig(mongo.getUri('masq-wrapped'), masqLast([wrapsInOnInit(narrows), wrapsInOnInit(mayRefuse)]))
  payload = await getPayload({ config })
  admin = await make('admin')
  member = await make('member')
}, 120_000)

afterAll(async () => {
  await payload?.destroy()
  await mongo?.stop()
})

describe('beside plugins that wrap every auth strategy before Masq checks', () => {
  it('starts, with read-only masquerade recorded as in place', () => {
    expect((payload.config.custom.masq as ResolvedMasqOptions).guarded).toBe(true)
  })

  it('signs a masquerade in as the target, through the other plugins, and keeps it read-only', async () => {
    const jar = await masquerade(member)
    const user = await me(jar)
    expect(user?.id).toBe(member.id)
    const res = await rest('POST', '/notes', jar, { text: 'x' })
    expect(res.status).toBe(403)
    expect(((await res.json()) as { errors: { message: string }[] }).errors[0]!.message).toBe(READ_ONLY_MESSAGE)
  })

  it('rechecks a masquerade on the next request: a demoted masquerader ends it', async () => {
    const by = await make('admin')
    const target = await make('member')
    const jar = await masquerade(target, by)
    expect((await me(jar))?.id).toBe(target.id)
    const before = await sessionsOf(target)
    await payload.update({ collection: 'users', id: by.id, data: { role: 'member' } as never })
    expect(await me(jar)).toBeNull()
    expect(await sessionsOf(target)).toBe(before - 1)
  })

  it('still lets the other plugins sign out a target they refuse', async () => {
    const target = await make('member')
    const jar = await masquerade(target)
    await payload.update({ collection: 'users', id: target.id, data: { role: 'locked' } as never, context: { masqInternal: true } })
    expect(await me(jar)).toBeNull()
  })

  it('hands a strategy listed before the recheck the headers without the borrowed token, and your own token as sent', async () => {
    const jar = await masquerade(member)
    peeked.length = 0
    expect((await me(jar))?.id).toBe(member.id)
    expect(peeked).toEqual([false])
    const own = await signIn(member)
    peeked.length = 0
    expect((await me(own))?.id).toBe(member.id)
    expect(peeked).toEqual([true])
  })

  it('confirms a wrapper another plugin adds after start-up and keeps rechecking through it', async () => {
    const by = await make('admin')
    const target = await make('member')
    const jar = await masquerade(target, by)
    await withStrategies(
      (list) => list.map((s) => ({ ...s, authenticate: narrows(s) })),
      async () => {
        expect((await me(jar))?.id).toBe(target.id)
        expect((await rest('POST', `/${AUTH}/${member.id}/masq`, await signIn(admin), {})).status).toBe(200)
        await payload.update({ collection: 'users', id: by.id, data: { role: 'member' } as never })
        expect(await me(jar)).toBeNull()
      },
    )
  })

  it('signs a masquerade in as nobody when the recheck stops being reached after start-up, and start answers 503', async () => {
    const jar = await masquerade(member)
    const own = await signIn(admin)
    await withStrategies(
      (list) => list.map((s) => (s.name === 'masq-recheck' ? { ...s, authenticate: async () => ({ user: null }) } : s)),
      async () => {
        expect(await me(jar)).toBeNull()
        expect((await me(own))?.id).toBe(admin.id)
        expect((await rest('POST', `/${AUTH}/${member.id}/masq`, own, {})).status).toBe(503)
      },
    )
    expect((await me(jar))?.id).toBe(member.id)
  })

  it('signs a masquerade in as nobody when the strategies are called with a copy of the arguments after start-up', async () => {
    const jar = await masquerade(member)
    const own = await signIn(admin)
    await withStrategies(
      (list) => list.map((s) => ({ ...s, authenticate: (args: AuthStrategyFunctionArgs) => s.authenticate({ ...args }) })),
      async () => {
        expect(await me(jar)).toBeNull()
        expect((await me(own))?.id).toBe(admin.id)
        expect((await rest('POST', `/${AUTH}/${member.id}/masq`, own, {})).status).toBe(503)
      },
    )
    expect((await me(jar))?.id).toBe(member.id)
  })

  /** Runs `body` with the first read by ID failing, so the recheck can't finish on that request. */
  async function withFirstReadFailing(body: () => Promise<void>) {
    const findByID = payload.findByID
    let failed = false
    payload.findByID = ((...a: Parameters<typeof findByID>) => {
      if (failed) return findByID.apply(payload, a)
      failed = true
      return Promise.reject(new Error('test read failure'))
    }) as typeof findByID
    try {
      await body()
    } finally {
      payload.findByID = findByID
    }
  }

  /** Sets the request's headers back after the recheck entry returns, on requests that carry a token. */
  const putsHeadersBack =
    (how: 'replace' | 'in place'): Wrap =>
    (s) =>
    async (args) => {
      const sent = args.headers
      const cookie = sent.get('Cookie')
      const result = await s.authenticate(args)
      if (!cookie?.includes('payload-token=')) return result
      if (how === 'replace') args.headers = sent
      else args.headers.set('Cookie', cookie)
      return result
    }

  for (const how of ['replace', 'in place'] as const) {
    it(`runs a masquerade signed out when the recheck can't finish and the headers it left are changed afterwards (${how})`, async () => {
      const jar = await masquerade(member)
      const own = await signIn(admin)
      await withStrategies(
        (list) => list.map((s) => (s.name === 'masq-recheck' ? { ...s, authenticate: putsHeadersBack(how)(s) } : s)),
        async () => {
          expect((await me(jar))?.id).toBe(member.id)
          await withFirstReadFailing(async () => expect(await me(jar)).toBeNull())
          expect((await me(own))?.id).toBe(admin.id)
        },
      )
      expect((await me(jar))?.id).toBe(member.id)
    })
  }
})

describe('Payload refuses to start', () => {
  it('when the recheck entry is wrapped by one that never calls it, even with its name and fields copied', async () => {
    const never: Wrap = () => async () => ({ user: null })
    await startRefused('masq-wrapped-never', [wrapsInOnInit(narrows), wrapsInOnInit(onlyRecheck(never))], /did not reach it/)
  })

  it('when the recheck is called with a copy of the arguments, so what it takes out of the request is not seen', async () => {
    const copies: Wrap = (s) => async (args) => s.authenticate({ ...args })
    await startRefused('masq-wrapped-copy', [wrapsInOnInit(onlyRecheck(copies))], /did not reach it/)
  })

  it('when the recheck is called with headers of its own', async () => {
    const rebuilds: Wrap = (s) => async (args) => s.authenticate({ ...args, headers: new Headers(args.headers) })
    await startRefused('masq-wrapped-headers', [wrapsInOnInit(onlyRecheck(rebuilds))], /did not reach it/)
  })

  it('when the recheck entry answers with a signed-in user', async () => {
    const answers: Wrap = (s) => async (args) => {
      await s.authenticate(args)
      return { user: { id: 'someone', collection: AUTH } as never }
    }
    await startRefused('masq-wrapped-user', [wrapsInOnInit(onlyRecheck(answers))], /did not reach it/)
  })

  it('when the recheck entry throws', async () => {
    const throws: Wrap = (s) => async (args) => {
      await s.authenticate(args)
      throw new Error('test wrapper failure')
    }
    await startRefused('masq-wrapped-throws', [wrapsInOnInit(onlyRecheck(throws))], /did not reach it/)
  })

  it('when the recheck strategy is missing from the strategies Payload holds', async () => {
    const drops: Plugin = (c) => {
      const onInit = c.onInit
      return { ...c, onInit: async (p) => (await onInit?.(p), void (p.authStrategies = p.authStrategies.filter((s) => s.name !== 'masq-recheck'))) }
    }
    await startRefused('masq-wrapped-missing', [wrapsInOnInit(narrows), drops], /the masquerade sign-in check/)
  })

  it('when another strategy has the recheck strategy name', async () => {
    const twin: Plugin = (c) => {
      const onInit = c.onInit
      return { ...c, onInit: async (p) => (await onInit?.(p), void (p.authStrategies = [{ name: 'masq-recheck', authenticate: () => ({ user: null }) }, ...p.authStrategies])) }
    }
    await startRefused('masq-wrapped-twin', [twin], /more than one strategy has its name/)
  })

  it("when the recheck comes after Payload's own sign-in", async () => {
    const moves: Plugin = (c) => {
      const onInit = c.onInit
      return {
        ...c,
        onInit: async (p) => {
          await onInit?.(p)
          p.authStrategies = [...p.authStrategies.filter((s) => s.name !== 'masq-recheck'), ...p.authStrategies.filter((s) => s.name === 'masq-recheck')]
        },
      }
    }
    await startRefused('masq-wrapped-order', [moves], /must come before/)
  })
})
