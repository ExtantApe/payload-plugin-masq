import type { Payload } from 'payload'
import React, { Suspense } from 'react'

import { SlotBoundary } from '../client/SlotBoundary.js'
import { masqOptions } from '../state.js'

/** The host's node gets this long to answer. A slow one is left out; the banner never waits longer. */
export const SLOT_TIMEOUT_MS = 1000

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
        timer = setTimeout(() => reject(new Error('timeout')), SLOT_TIMEOUT_MS)
      }),
    ])
    if (node === null || node === undefined || typeof node === 'boolean') return null
    return (
      <span data-masq-slot="">
        <SlotBoundary>
          <Suspense fallback={null}>{node}</Suspense>
        </SlotBoundary>
      </span>
    )
  } catch (error) {
    payload.logger.error({ err: { name: (error as Error)?.name }, msg: 'masq: bannerSlot failed, so the banner is shown without it' })
    return null
  } finally {
    clearTimeout(timer)
  }
}
