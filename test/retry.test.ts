import type { Payload } from 'payload'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { addSession, revoke } from '../src/revoke.js'

/**
 * How Masq retries a change to a target's sessions, against a stand-in database whose commit fails a set number
 * of times. The numbers here are written out on purpose, so a change to them shows up as a failing test.
 */

type Call = { op: string; transactionID?: number | string }

function fakePayload(commitFailures: number) {
  const calls: Call[] = []
  let next = 0
  let failuresLeft = commitFailures
  let sessions = [{ id: 'borrowed', expiresAt: new Date(Date.now() + 3_600_000) }]
  const pending = new Map<number | string | undefined, typeof sessions>()
  const tx = (req?: { transactionID?: number | string }) => req?.transactionID
  const payload = {
    config: { custom: { masq: { allowNoTransactions: false } } },
    logger: { error: vi.fn() },
    db: {
      beginTransaction: vi.fn(async () => {
        const id = `tx-${++next}`
        calls.push({ op: 'begin', transactionID: id })
        return id
      }),
      findOne: vi.fn(async ({ req }: { req?: { transactionID?: string } }) => {
        calls.push({ op: 'read', transactionID: tx(req) })
        return { id: 'target', sessions }
      }),
      // A write lands only when its transaction commits.
      updateOne: vi.fn(async ({ req, data }: { req?: { transactionID?: string }; data: { sessions: typeof sessions } }) => {
        calls.push({ op: 'write', transactionID: tx(req) })
        pending.set(tx(req), data.sessions)
      }),
      commitTransaction: vi.fn(async (id: string) => {
        calls.push({ op: 'commit', transactionID: id })
        if (failuresLeft-- > 0) throw new Error('write conflict')
        if (pending.has(id)) sessions = pending.get(id)!
      }),
      rollbackTransaction: vi.fn(async (id: string) => {
        calls.push({ op: 'rollback', transactionID: id })
      }),
    },
  }
  return { payload: payload as unknown as Payload, calls, begins: () => payload.db.beginTransaction.mock.calls.length }
}

/** The delays of the waits Masq asked for between tries. */
function waits() {
  const spy = vi.spyOn(globalThis, 'setTimeout')
  return () => spy.mock.calls.map((c) => c[1] as number)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('retrying a change to the sessions', () => {
  it('waits before each retry, longer as the tries go on, and never before the first try', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999)
    const delays = waits()
    const { payload, begins } = fakePayload(4)
    await expect(revoke(payload, 'users', 'target', 'borrowed')).resolves.toBe(true)
    expect(begins()).toBe(5)
    const got = delays()
    // One wait per retry: four retries after four failed commits.
    expect(got).toHaveLength(4)
    for (const d of got) expect(d).toBeGreaterThan(0)
    for (let i = 1; i < got.length; i++) expect(got[i]!).toBeGreaterThan(got[i - 1]!)
    // From about 20 ms on the first retry, doubling.
    expect(got[0]!).toBeGreaterThan(15)
    expect(got[3]!).toBeGreaterThan(got[0]! * 4)
  })

  it('caps a single wait at 250 ms', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999)
    const delays = waits()
    const { payload } = fakePayload(7)
    await expect(revoke(payload, 'users', 'target', 'borrowed')).resolves.toBe(true)
    for (const d of delays()) expect(d).toBeLessThanOrEqual(250)
    expect(Math.max(...delays())).toBeGreaterThan(200)
  }, 10_000)

  it('begins a new transaction for every try, and rolls back the one that failed', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { payload, calls } = fakePayload(2)
    await expect(revoke(payload, 'users', 'target', 'borrowed')).resolves.toBe(true)
    const begun = calls.filter((c) => c.op === 'begin').map((c) => c.transactionID)
    expect(begun).toEqual(['tx-1', 'tx-2', 'tx-3'])
    // Each try reads and writes in its own transaction, never in one a failed try left behind.
    expect(calls.filter((c) => c.op === 'read').map((c) => c.transactionID)).toEqual(begun)
    expect(calls.filter((c) => c.op === 'write').map((c) => c.transactionID)).toEqual(begun)
    expect(calls.filter((c) => c.op === 'rollback').map((c) => c.transactionID)).toEqual(['tx-1', 'tx-2'])
    expect(calls.filter((c) => c.op === 'commit').map((c) => c.transactionID)).toEqual(begun)
  })

  it('succeeds on the twelfth try', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { payload, begins } = fakePayload(11)
    await expect(revoke(payload, 'users', 'target', 'borrowed')).resolves.toBe(true)
    expect(begins()).toBe(12)
  })

  it('gives up after twelve tries and throws', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { payload, begins } = fakePayload(Number.POSITIVE_INFINITY)
    await expect(revoke(payload, 'users', 'target', 'borrowed')).rejects.toThrow('write conflict')
    expect(begins()).toBe(12)
  })

  it('start adds its session under the same rules: twelve tries, a new transaction each', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { payload, calls, begins } = fakePayload(11)
    const sid = await addSession(payload, 'users', 'target', 3600)
    expect(sid).toEqual(expect.any(String))
    expect(begins()).toBe(12)
    expect(new Set(calls.filter((c) => c.op === 'read').map((c) => c.transactionID)).size).toBe(12)
    expect(calls.filter((c) => c.op === 'read').every((c) => c.transactionID)).toBe(true)
  })
})
