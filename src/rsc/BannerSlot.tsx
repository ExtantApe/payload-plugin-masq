import type { Payload } from 'payload'
import React, { Suspense } from 'react'

import { SlotBoundary } from '../client/SlotBoundary.js'
import { masqOptions } from '../state.js'

/** The host's node gets this long to answer. A slow one is left out; the banner never waits longer. */
export const SLOT_TIMEOUT_MS = 1000
const TIMED_OUT = Symbol('masq slot timed out')

/**
 * The slot's box. It clips and contains whatever the host draws, including fixed or very tall nodes, so the node
 * can't cover or push away the Return button.
 */
const BOX: React.CSSProperties = { contain: 'layout paint', position: 'relative', isolation: 'isolate', overflow: 'hidden', maxHeight: '3rem', maxWidth: '100%', minWidth: 0 }

/**
 * The host's bannerSlot node, or null. Called with no arguments, so it learns nothing about either account. A
 * throw, a rejection or a slow answer leaves the slot out and logs only that it happened, never the host's message.
 */
export async function bannerSlotNode(payload: Payload): Promise<React.ReactNode> {
  const slot = masqOptions(payload).bannerSlot
  if (!slot) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const node = await Promise.race([
      Promise.resolve().then(() => slot()),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(TIMED_OUT), SLOT_TIMEOUT_MS)
      }),
    ])
    if (node === null || node === undefined || typeof node === 'boolean') return null
    return (
      <span data-masq-slot="" style={BOX}>
        <SlotBoundary>
          <Suspense fallback={null}>{node}</Suspense>
        </SlotBoundary>
      </span>
    )
  } catch (error) {
    // Only a fixed word is logged: the host's error name is free text and may hold anything. The log call itself
    // can never be allowed to take the banner down, so a failure here is swallowed too.
    try {
      payload.logger.error({ reason: error === TIMED_OUT ? 'timeout' : 'error', msg: 'masq: bannerSlot failed, so the banner is shown without it' })
    } catch {
      /* the banner matters more than the log line */
    }
    return null
  } finally {
    clearTimeout(timer)
  }
}
