import { mongooseAdapter } from '@payloadcms/db-mongodb'
import type { MongoMemoryReplSet } from 'mongodb-memory-server'
import { buildConfig, createLocalReq, getPayload, handleEndpoints, type Payload, type PayloadRequest, type SanitizedConfig } from 'payload'
import React, { type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { masqPlugin, STATE_COOKIE, type MasqPermissionArgs } from '../src/index.js'
import { encodeState } from '../src/state.js'
import { SlotBoundary } from '../src/client/SlotBoundary.js'
import { AdminMasqueradeBanner, MasqueradeBanner, MasqueradeCell, MasqueradeField, MasqueradeNavLink, MasqueradeView } from '../src/rsc/index.js'
import { startMongo } from './mongo.js'

// A minimal render harness for the Server Components: Next's request APIs are
// mocked, Payload is real (in-memory MongoDB), and each component is awaited
// like an RSC and its element rendered to HTML with react-dom/server.
// Mocked: `next/headers` (the request's cookies), `next/navigation`, the admin's
// DefaultTemplate (a pass-through) and `@payloadcms/ui`'s Button (a plain button that keeps `extraButtonProps`, as the real one does).

const next = vi.hoisted(() => {
  const state = { headers: new Headers(), navigations: [] as string[] }
  const headersModule = () => ({
    headers: async () => state.headers,
    cookies: async () => {
      const all = (state.headers.get('cookie') ?? '')
        .split(/;\s*/)
        .filter(Boolean)
        .map((c) => ({ name: c.split('=')[0]!, value: c.split('=').slice(1).join('=') }))
      return { get: (name: string) => all.find((c) => c.name === name), getAll: () => all, has: (name: string) => all.some((c) => c.name === name) }
    },
  })
  return Object.assign(state, { headersModule })
})
vi.mock('next/headers.js', () => next.headersModule())
vi.mock('next/headers', () => next.headersModule())
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    next.navigations.push(`redirect ${url}`)
    throw new Error(`redirect ${url}`)
  },
  notFound: () => {
    next.navigations.push('notFound')
    throw new Error('notFound')
  },
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}))
vi.mock('@payloadcms/next/templates', () => ({ DefaultTemplate: ({ children }: { children: unknown }) => children }))
vi.mock('@payloadcms/ui', async () => {
  const React = await import('react')
  return {
    Button: ({ children, extraButtonProps }: { children: unknown; extraButtonProps?: Record<string, unknown> }) =>
      React.createElement('button', { type: 'button', ...extraButtonProps }, children as never),
  }
})

type U = { id: string; email: string; role: string; name: string }
type Jar = Record<string, string>
const PW = 'correct-horse-battery'
let config: Promise<SanitizedConfig>
let payload: Payload
let mongo: MongoMemoryReplSet
let admin: U
let admin2: U
let member: U
/** Everyone's names and emails: none may show up where a component refuses. */
let identities: string[]

const allowAdmins = ({ user }: MasqPermissionArgs) => user.role === 'admin'
const opts = () => payload.config.custom!.masq as { canMasquerade: (a: unknown) => boolean }
const cookieHeader = (jar: Jar) =>
  Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
const jarOf = (res: Response) =>
  Object.fromEntries(res.headers.getSetCookie().map((c) => c.split(';')[0]!.split('=')).map(([k, ...v]) => [k!, v.join('=')]))

function rest(method: string, path: string, jar: Jar, body?: unknown) {
  const request = new Request(`http://localhost:3000/api${path}`, {
    method,
    headers: { cookie: cookieHeader(jar), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return handleEndpoints({ config, request })
}

async function signIn(u: U): Promise<Jar> {
  const res = await rest('POST', '/users/login', {}, { email: u.email, password: PW })
  return { 'payload-token': jarOf(res)['payload-token']! }
}

/** An admin's browser cookies after starting a masquerade over REST. */
async function masquerade(as: U, by = admin): Promise<Jar> {
  const res = await rest('POST', `/users/${as.id}/masq`, await signIn(by), {})
  expect(res.status).toBe(200)
  const set = jarOf(res)
  return { 'payload-token': set['payload-token']!, [STATE_COOKIE]: set[STATE_COOKIE]! }
}

/** Awaits a Server Component's result, unwrapping a top-level async component as RSC would, then renders it to HTML. */
async function html(node: ReactElement | null | Promise<ReactElement | null>): Promise<string> {
  let el = await node
  while (el && typeof el.type === 'function' && el.type.constructor.name === 'AsyncFunction')
    el = await (el.type as (props: unknown) => Promise<ReactElement | null>)(el.props)
  return el ? renderToStaticMarkup(el) : ''
}

/** Renders every Server Component for a browser carrying `jar`, as Payload's admin would call them. */
async function render(jar: Jar, target: U = member, extra: Record<string, string> = {}) {
  next.headers = new Headers({ cookie: cookieHeader(jar), ...extra })
  const { user } = await payload.auth({ headers: next.headers })
  const req = (await createLocalReq({ user: (user ?? undefined) as never }, payload)) as PayloadRequest
  if (!user) req.user = null
  ;(req as { headers: Headers }).headers = next.headers
  const doc = (await payload.findByID({ collection: 'users', id: target.id, depth: 0 })) as unknown as Record<string, unknown>
  return {
    banner: await html(MasqueradeBanner({ payload })),
    adminBanner: await html(AdminMasqueradeBanner({ payload })),
    field: await html(MasqueradeField({ payload, req, id: target.id, data: doc })),
    cell: await html(MasqueradeCell({ payload, rowData: doc })),
    navLink: await html(MasqueradeNavLink({ payload, user: user ?? undefined })),
    view: await html(MasqueradeView({ initPageResult: { req, permissions: {}, visibleEntities: {}, locale: undefined }, params: {}, searchParams: {} } as never)),
  }
}

/** Nothing but the refusal: no buttons, no search, and nobody's name or email. */
function expectRefused(out: Awaited<ReturnType<typeof render>>, { banner = '' }: { banner?: string } = {}) {
  expect(out.field).toBe('')
  expect(out.cell).toBe('')
  expect(out.navLink).toBe('')
  expect(out.view).not.toContain('Find a user')
  expect(out.view).not.toContain('<input')
  if (banner) expect(out.banner).toContain(banner)
  else expect(out.banner).toBe('')
  expect(out.adminBanner).toBe(out.banner)
  for (const part of Object.values(out)) for (const who of identities) expect(part).not.toContain(who)
}

beforeAll(async () => {
  mongo = await startMongo()
  config = buildConfig({
    secret: 'rsc-test-secret-not-for-production',
    telemetry: false,
    typescript: { autoGenerate: false },
    db: mongooseAdapter({ url: mongo.getUri('masq-rsc'), ensureIndexes: true }),
    collections: [{ slug: 'users', auth: true, fields: [{ name: 'role', type: 'select', options: ['admin', 'member'], defaultValue: 'member' }, { name: 'name', type: 'text' }] }],
    plugins: [masqPlugin({ canMasquerade: allowAdmins, labelField: 'name' })],
  })
  payload = await getPayload({ config })
  const make = (email: string, role: string, name: string) =>
    payload.create({ collection: 'users', data: { email, password: PW, role, name } as never }) as unknown as Promise<U>
  admin = await make('rsc-admin@example.com', 'admin', 'Ada Admin')
  admin2 = await make('rsc-admin2@example.com', 'admin', 'Bea Admin')
  member = await make('rsc-member@example.com', 'member', 'Cy Member')
  identities = [admin, admin2, member].flatMap((u) => [u.name, u.email])
}, 120_000)

beforeEach(() => {
  opts().canMasquerade = allowAdmins as never
  next.navigations.length = 0
})

afterAll(async () => {
  await payload?.destroy()
  await mongo?.stop()
})

describe('Server Components refuse', () => {
  it('signed-out people', async () => {
    const out = await render({})
    expectRefused(out)
    expect(out.view).toContain('You don’t have permission to masquerade.')
  })

  it('signed-out people holding a leftover state cookie: the banner offers the way back but names nobody', async () => {
    const jar = await masquerade(member)
    const out = await render({ [STATE_COOKIE]: jar[STATE_COOKIE]! })
    expectRefused(out, { banner: 'Your masquerade has ended.' })
    expect(out.banner).toContain('Return to my account')
  })

  it('people who may not masquerade', async () => {
    const out = await render(await signIn(member), admin)
    expectRefused(out)
    expect(out.view).toContain('You don’t have permission to masquerade.')
  })

  it('an admin whose permission was removed', async () => {
    const jar = await signIn(admin)
    expect((await render(jar)).field).toContain('Masquerade as this user')
    opts().canMasquerade = (() => false) as never
    expectRefused(await render(jar))
  })

  it('a masquerader whose permission was removed mid-session: the borrowed session ends and the banner stops naming the target', async () => {
    const jar = await masquerade(member)
    expect((await render(jar)).banner).toContain('Cy Member')
    opts().canMasquerade = (() => false) as never
    const out = await render(jar)
    // The recheck strategy ends the borrowed session on this request, so the banner says it has ended.
    expectRefused(out, { banner: 'Your masquerade has ended.' })
    expect(out.banner).toContain('Return to my account')
  })

  it('a masquerade whose borrowed session is over, or that someone else is signed in under', async () => {
    const jar = await masquerade(member)
    // The borrowed session has ended (the token is gone) but the state cookie remains.
    expectRefused(await render({ [STATE_COOKIE]: jar[STATE_COOKIE]! }), { banner: 'Your masquerade has ended.' })
    // A different, real account signed in alongside a state cookie meant for the target.
    expectRefused(await render({ ...(await signIn(admin2)), [STATE_COOKIE]: jar[STATE_COOKIE]! }), { banner: 'Your masquerade has ended.' })
  })

  it('a tampered state cookie', async () => {
    const real = (await masquerade(member))[STATE_COOKIE]!
    const [, sig] = real.split('.')
    const state = { by: admin.id, as: admin2.id, at: new Date().toISOString(), until: new Date(Date.now() + 3600_000).toISOString() }
    const forgedBody = `${Buffer.from(JSON.stringify(state)).toString('base64url')}.${sig}`
    const otherSecret = encodeState('not-the-secret', state)
    for (const bad of [forgedBody, otherSecret, 'garbage', `${real}x`]) {
      expectRefused(await render({ [STATE_COOKIE]: bad }))
      expectRefused(await render({ ...(await signIn(member)), [STATE_COOKIE]: bad }), {})
    }
    // A tampered cookie neither grants nor hides anything for a real admin: it is ignored.
    const out = await render({ ...(await signIn(admin)), [STATE_COOKIE]: forgedBody })
    expect(out.banner).toBe('')
    expect(out.field).toContain('Masquerade as this user')
  })
})

describe('Server Components need an exact true', () => {
  it('a truthy answer that is not true, or a throw, renders nothing instead of an error', async () => {
    for (const rule of [() => 'yes', () => { throw new Error('rule failed') }]) {
      const own = await signIn(admin)
      const jar = await masquerade(member)
      opts().canMasquerade = rule as never
      expectRefused(await render(own))
      expectRefused(await render(jar), { banner: 'Your masquerade has ended.' })
      opts().canMasquerade = allowAdmins as never
    }
  })
})

describe('Server Components render for an allowed admin', () => {
  it('the account-page button, list cell, nav link and search view, but no banner', async () => {
    const out = await render(await signIn(admin))
    expect(out.banner).toBe('')
    expect(out.field).toContain('Masquerade as this user')
    expect(out.field).toContain('for 60 minutes, read-only')
    expect(out.cell).toContain('Masquerade')
    expect(out.navLink).toContain('href="/admin/masquerade"')
    expect(out.view).toContain('Find a user')
    expect(out.view).not.toContain('You don’t have permission')
    expect(next.navigations).toEqual([])
  })

  it('no button on their own account', async () => {
    const out = await render(await signIn(admin), admin)
    expect(out.field).toBe('')
    expect(out.cell).toBe('')
  })

  it('the banner names the target when the start request spelled its id in upper case', async () => {
    const jar = await masquerade({ ...admin2, id: admin2.id.toUpperCase() })
    const out = await render(jar, member)
    expect(out.banner).toContain('You’re masquerading as <strong>Bea Admin</strong>')
    expect(out.banner).not.toContain('ended')
  })

  it('the banner uses the fixed colors with no CSS variables, and writes host colors only as a checked set of hex values', async () => {
    const jar = await masquerade(member)
    const plain = (await render(jar, member)).banner
    expect(plain).toContain('data-masq-banner=""')
    expect(plain).toContain('background:#7c2d12;color:#ffffff')
    expect(plain).toContain('background:#ffffff;color:#7c2d12')
    // No variable is read, so a site's palette tokens or its own variables can't replace one color of a pair.
    expect(plain).not.toContain('var(')
    expect(plain).not.toContain('<style>')
    const m = opts() as unknown as { bannerColors?: unknown }
    try {
      m.bannerColors = { light: { background: '#1e3a5f', text: '#ffffff', buttonBackground: '#ffffff', buttonText: '#1e3a5f' } }
      const themed = (await render(jar, member)).banner
      expect(themed).toContain('<style>[data-masq-banner]{background:#1e3a5f!important;color:#ffffff!important}')
      expect(themed).toContain('[data-masq-banner] [data-masq-return]{background:#ffffff!important;color:#1e3a5f!important;border-color:#ffffff!important}')
      expect(themed).toContain('data-masq-return=""')
      expect(themed).not.toContain('var(')
      m.bannerColors = { light: { background: '#1e3a5f', text: '#8a9bb0', buttonBackground: '#ffffff', buttonText: '#1e3a5f' } }
      const failed = (await render(jar, member)).banner
      expect(failed).not.toContain('<style>')
      expect(failed).toBe(plain)
    } finally {
      delete m.bannerColors
    }
  })

  it('while masquerading: a banner naming the target, and no way to nest', async () => {
    const jar = await masquerade(admin2)
    const out = await render(jar, member)
    expect(out.banner).toContain('You’re masquerading as <strong>Bea Admin</strong> (rsc-admin2@example.com), read-only.')
    expect(out.banner).toMatch(/Ends in (59|60) min\./)
    expect(out.banner).toContain('Return to my account')
    expect(out.adminBanner).toBe(out.banner)
    expect(out.banner).not.toContain('Ada Admin')
    expect(out.field).toBe('')
    expect(out.cell).toBe('')
    expect(out.navLink).toBe('')
    expect(out.view).toContain('Return to your own account before you masquerade as someone else.')
    expect(out.view).not.toContain('Find a user')
    // Dropping the state cookie hides the banner, but still allows no nesting.
    const dropped = await render({ 'payload-token': jar['payload-token']! }, member)
    expect(dropped.banner).toBe('')
    expect(dropped.field).toBe('')
    expect(dropped.cell).toBe('')
    expect(dropped.navLink).toBe('')
    expect(dropped.view).not.toContain('Find a user')
  })
})

describe('Server Components ask with the right phase', () => {
  const record = (calls: string[], rule: (a: MasqPermissionArgs) => boolean) => (a: MasqPermissionArgs) => (calls.push(a.phase), rule(a))

  it("the button, cell, nav link and view ask with 'start'", async () => {
    const calls: string[] = []
    const jar = await signIn(admin)
    opts().canMasquerade = record(calls, allowAdmins) as never
    const out = await render(jar)
    expect(out.field).toContain('Masquerade as this user')
    expect(calls.length).toBeGreaterThanOrEqual(4)
    expect([...new Set(calls)]).toEqual(['start'])
  })

  it("while masquerading, the banner asks with 'recheck', like the per-request recheck", async () => {
    const calls: string[] = []
    const jar = await masquerade(admin2)
    opts().canMasquerade = record(calls, allowAdmins) as never
    expect((await render(jar, member)).banner).toContain('You’re masquerading as <strong>Bea Admin</strong>')
    expect(calls.length).toBeGreaterThanOrEqual(3)
    expect([...new Set(calls)]).toEqual(['recheck'])
  })

  it('a session-bound rule limited to start keeps the banner naming the target', async () => {
    const jar = await masquerade(admin2)
    // The masquerader is read fresh from the database here, so `secondStep` is never on it.
    opts().canMasquerade = ((a: MasqPermissionArgs) => allowAdmins(a) && (a.phase === 'recheck' || a.user.secondStep === true)) as never
    const out = await render(jar, member)
    expect(out.banner).toContain('You’re masquerading as <strong>Bea Admin</strong>')
    expect(out.banner).not.toContain('no longer')
  })
})

describe('Masquerade view notice and logged hint', () => {
  type Mut = { notice?: unknown; loggedHint?: unknown; onStart?: unknown; onStop?: unknown }
  const m = () => payload.config.custom!.masq as Mut
  const saved = {} as Mut
  beforeEach(() => Object.assign(saved, { notice: m().notice, loggedHint: m().loggedHint, onStart: m().onStart, onStop: m().onStop }))
  afterEach(() => Object.assign(m(), saved))
  const view = async (jar?: Jar) => (await render(jar ?? (await signIn(admin)))).view

  it('shows no notice and no hint by default, with nothing logging', async () => {
    const out = await view()
    expect(out).not.toContain('masq-notice')
    expect(out).not.toContain('masq-hint')
    expect(out).not.toContain('aria-describedby')
    expect(out).toContain('Find a user')
  })

  it('shows the host notice as a labeled note above the search, as plain text', async () => {
    m().notice = 'Use this for support tickets only. <script>x</script>'
    const out = await view()
    expect(out).toContain('id="masq-notice"')
    expect(out).toContain('role="note"')
    expect(out).toContain('Use this for support tickets only. &lt;script&gt;x&lt;/script&gt;')
    expect(out).not.toContain('<script>')
    expect(out.indexOf('masq-notice')).toBeLessThan(out.indexOf('id="masq-quick"'))
    expect(out).toContain('aria-describedby="masq-notice"')
  })

  it('picks the notice by language, and shows nothing for a blank or unusable one', async () => {
    m().notice = { fr: 'Bonjour', en: 'Hello there' }
    expect(await view()).toContain('Hello there')
    for (const v of ['', '  ', {}, 5]) {
      m().notice = v
      expect(await view()).not.toContain('masq-notice')
    }
  })

  it('shows the default logged hint when onStart is set', async () => {
    m().onStart = () => undefined
    const out = await view()
    expect(out).toContain('id="masq-hint"')
    expect(out).toContain('This session is logged.')
    expect(out).toContain('aria-describedby="masq-hint"')
  })

  it('does not show the default logged hint when only onStop is set', async () => {
    m().onStart = undefined
    m().onStop = () => undefined
    const out = await view()
    expect(out).not.toContain('masq-hint')
    expect(out).not.toContain('This session is logged.')
    m().loggedHint = 'Stops are recorded.'
    expect(await view()).toContain('Stops are recorded.')
  })

  it('lets the host reword the hint, show it without hooks, or hide it', async () => {
    m().loggedHint = 'Every masquerade is recorded.'
    expect(await view()).toContain('Every masquerade is recorded.')
    m().onStart = () => undefined
    m().loggedHint = false
    expect(await view()).not.toContain('masq-hint')
  })

  it('shows both, described together, and shows neither to someone refused', async () => {
    m().notice = 'Be careful.'
    m().loggedHint = 'Logged.'
    expect(await view()).toContain('aria-describedby="masq-notice masq-hint"')
    const refused = await view(await signIn(member))
    expect(refused).not.toContain('Be careful.')
    expect(refused).not.toContain('Logged.')
  })
})

describe('Account-page button says it is logged only when it is', () => {
  type Mut = { loggedHint?: unknown; onStart?: unknown; onStop?: unknown }
  const m = () => payload.config.custom!.masq as Mut
  const saved = {} as Mut
  beforeEach(() => Object.assign(saved, { loggedHint: m().loggedHint, onStart: m().onStart, onStop: m().onStop }))
  afterEach(() => Object.assign(m(), saved))
  const field = async (jar?: Jar) => (await render(jar ?? (await signIn(admin)))).field
  /** The hint paragraph's id, and the id the button points at. */
  const ids = (out: string) => ({ hint: out.match(/<p id="([^"]+)"/)?.[1], describedBy: out.match(/aria-describedby="([^"]+)"/)?.[1] })

  it('says read-only but not logged by default, with nothing logging', async () => {
    const out = await field()
    expect(out).toContain('for 60 minutes, read-only. A banner takes you back.</p>')
    expect(out).not.toContain('logged')
  })

  it('adds the logged line when onStart is set, and the button points at the hint', async () => {
    m().onStart = () => undefined
    const out = await field()
    expect(out).toContain('read-only. A banner takes you back. This session is logged.</p>')
    const { hint, describedBy } = ids(out)
    expect(hint).toBeTruthy()
    expect(describedBy).toBe(hint)
  })

  it('does not add it when only onStop is set, or when the host hides it', async () => {
    m().onStop = () => undefined
    expect(await field()).not.toContain('logged')
    m().onStart = () => undefined
    m().loggedHint = false
    expect(await field()).not.toContain('logged')
  })

  it("uses the host's wording, picked by language, with or without hooks", async () => {
    m().loggedHint = { fr: 'Session enregistrée.', en: 'Every masquerade is recorded.' }
    expect(await field()).toContain('A banner takes you back. Every masquerade is recorded.</p>')
  })

  it('shows nothing at all to someone refused, or while masquerading, whatever the hint says', async () => {
    m().onStart = () => undefined
    m().loggedHint = 'Every masquerade is recorded.'
    expect(await field(await signIn(member))).toBe('')
    opts().canMasquerade = (() => false) as never
    expect(await field()).toBe('')
    opts().canMasquerade = allowAdmins as never
    expect((await render(await masquerade(admin2), member)).field).toBe('')
  })

  it('keeps the list cell without a hint', async () => {
    m().onStart = () => undefined
    const out = (await render(await signIn(admin))).cell
    expect(out).toContain('Masquerade')
    expect(out).not.toContain('logged')
    expect(out).not.toContain('aria-describedby')
  })
})

describe('Banner slot', () => {
  const setSlot = (fn: unknown) => ((opts() as Record<string, unknown>).bannerSlot = fn)
  afterEach(() => setSlot(undefined))
  const mark = () => React.createElement('span', { 'data-host-note': '' }, 'Case 42')

  it('shows the host node inside the banner while masquerading, beside the return button, in the admin and on the site', async () => {
    const calls: unknown[][] = []
    setSlot((...args: unknown[]) => (calls.push(args), mark()))
    const out = await render(await masquerade(admin2), member)
    for (const banner of [out.banner, out.adminBanner]) {
      expect(banner).toContain('<span data-host-note="">Case 42</span>')
      expect(banner).toContain('Return to my account')
      expect(banner.indexOf('data-host-note')).toBeGreaterThan(banner.indexOf('data-masq-banner'))
    }
    // Nothing about the target, the masquerader or the session is passed to it.
    expect(calls.length).toBeGreaterThan(0)
    for (const args of calls) expect(args).toEqual([])
  })

  it('never shows it outside a masquerade: not to the signed-out, to an admin who is not masquerading, or on the other pages', async () => {
    const calls: number[] = []
    setSlot(() => (calls.push(1), mark()))
    for (const jar of [{}, await signIn(admin)]) {
      const out = await render(jar, member)
      for (const part of Object.values(out)) expect(part).not.toContain('data-host-note')
    }
    expect(calls).toEqual([])
    const jar = await masquerade(admin2)
    const out = await render(jar, member)
    expect(out.field + out.cell + out.navLink + out.view).not.toContain('data-host-note')
  })

  it('does not show it in the notice that the masquerade is over, or that the permission was removed', async () => {
    setSlot(mark)
    const jar = await masquerade(admin2)
    opts().canMasquerade = (() => false) as never
    const gone = await render(jar, member)
    expect(gone.banner).toContain('Return to my account')
    expect(gone.banner).not.toContain('data-host-note')
    opts().canMasquerade = allowAdmins as never
    const ended = await render({ 'payload-token': (await signIn(member))['payload-token']!, [STATE_COOKIE]: jar[STATE_COOKIE]! }, member)
    expect(ended.banner).not.toContain('data-host-note')
  })

  it('never shows it to the person being viewed, who signs in normally with the masquerader leftover state cookie', async () => {
    const calls: number[] = []
    setSlot(() => (calls.push(1), mark()))
    const jar = await masquerade(admin2)
    // admin2 is the one viewed: their own ordinary session, plus the state cookie left in the browser.
    const viewed = { 'payload-token': (await signIn(admin2))['payload-token']!, [STATE_COOKIE]: jar[STATE_COOKIE]! }
    const out = await render(viewed, member)
    expect(out.banner).not.toContain('data-host-note')
    expect(out.adminBanner).not.toContain('data-host-note')
    expect(out.banner).toContain('Return to my account')
    expect(calls).toEqual([])
  })

  it('never shows it to the person viewed who also sends a genuine borrowed token beside their own session', async () => {
    const calls: number[] = []
    setSlot(() => (calls.push(1), mark()))
    const jar = await masquerade(admin2)
    const own = (await signIn(admin2))['payload-token']!
    // Their own session signs them in (Payload reads the last payload-token cookie); a genuine borrowed token for
    // them rides along first.
    const cookie = `payload-token=${jar['payload-token']!}; payload-token=${own}; ${STATE_COOKIE}=${jar[STATE_COOKIE]!}`
    const out = await render({}, member, { cookie })
    expect(out.banner).not.toContain('data-host-note')
    expect(calls).toEqual([])
    // And the same request without the extra token, on the borrowed session itself, still shows it.
    expect((await render(jar, member)).banner).toContain('data-host-note')
  })

  it('never shows it once the hour in the state is up, even on the borrowed token', async () => {
    const calls: number[] = []
    setSlot(() => (calls.push(1), mark()))
    const jar = await masquerade(admin2)
    const secret = payload.secret
    const state = JSON.parse(Buffer.from(jar[STATE_COOKIE]!.split('.')[0]!, 'base64url').toString())
    const expired = encodeState(secret, { ...state, until: new Date(Date.now() - 3_600_000).toISOString() })
    const out = await render({ ...jar, [STATE_COOKIE]: expired }, member)
    expect(out.banner).not.toContain('data-host-note')
    expect(calls).toEqual([])
  })

  it('keeps the banner when the thrown value is hostile, and logs only a fixed word', async () => {
    const errors = vi.spyOn(payload.logger, 'error').mockImplementation((() => {}) as never)
    const jar = await masquerade(admin2)
    try {
      const hostile = () => {
        throw Object.defineProperty({}, 'name', {
          get() {
            throw new Error('user@example.com')
          },
        })
      }
      setSlot(hostile)
      const out = await render(jar, member)
      expect(out.banner).toContain('Return to my account')
      setSlot(() => {
        throw Object.assign(new Error('x'), { name: 'someone@example.com' })
      })
      await render(jar, member)
      expect(JSON.stringify(errors.mock.calls)).not.toContain('example.com')
      expect(errors.mock.calls.every(([arg]) => ['timeout', 'error'].includes((arg as { reason: string }).reason))).toBe(true)
      // Even a logger that throws cannot take the banner down.
      errors.mockImplementation((() => {
        throw new Error('logger down')
      }) as never)
      expect((await render(jar, member)).banner).toContain('Return to my account')
    } finally {
      errors.mockRestore()
    }
  })

  it('puts the node in a clipped, contained box so it cannot cover or push away the return button', async () => {
    setSlot(mark)
    const banner = (await render(await masquerade(admin2), member)).banner
    const box = banner.match(/<span data-masq-slot="" style="([^"]*)"/)?.[1] ?? ''
    for (const part of ['contain:layout paint', 'overflow:hidden', 'max-height', 'isolation:isolate']) expect(box).toContain(part)
  })

  it('keeps the banner and the way back when the host function throws, rejects or hangs', async () => {
    const errors = vi.spyOn(payload.logger, 'error').mockImplementation((() => {}) as never)
    const jar = await masquerade(admin2)
    try {
      for (const slot of [
        () => {
          throw new Error('host secret detail')
        },
        () => Promise.reject(new Error('host secret detail')),
        () => new Promise(() => {}),
      ]) {
        setSlot(slot)
        const out = await render(jar, member)
        expect(out.banner).toContain('You’re masquerading as <strong>Bea Admin</strong>')
        expect(out.banner).toContain('Return to my account')
        expect(out.banner).toMatch(/Ends in (59|60) min\./)
      }
      // The failure is logged by kind, never with the host's own message.
      expect(JSON.stringify(errors.mock.calls)).not.toContain('host secret detail')
      // Three failing slots, each rendered in two banners (the site's and the admin's).
      expect(errors.mock.calls.length).toBe(6)
    } finally {
      errors.mockRestore()
    }
  }, 20_000)

  it('shows nothing for a slot that answers null, false or nothing', async () => {
    const jar = await masquerade(admin2)
    for (const slot of [() => null, () => false, () => undefined]) {
      setSlot(slot)
      const out = await render(jar, member)
      expect(out.banner).toContain('Return to my account')
      expect(out.banner).not.toContain('data-masq-slot')
    }
  })

  it('wraps the node in a boundary that renders nothing once it has failed, and the return button sits outside it', async () => {
    expect(SlotBoundary.getDerivedStateFromError()).toEqual({ failed: true })
    const boundary = new SlotBoundary({ children: mark() })
    expect(boundary.render()).not.toBeNull()
    boundary.state = { failed: true }
    expect(boundary.render()).toBeNull()
    setSlot(mark)
    const out = (await render(await masquerade(admin2), member)).banner
    expect(out.indexOf('Return to my account')).toBeGreaterThan(out.indexOf('data-host-note'))
    expect(out.slice(out.indexOf('<button'))).not.toContain('data-host-note')
  })
})
