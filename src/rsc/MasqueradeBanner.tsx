import { headers } from 'next/headers.js'
import type { Payload } from 'payload'
import React from 'react'

import { mayMasquerade } from '../access.js'
import { bannerColorsCss, DEFAULT_BANNER_COLORS, type MasqBannerColors } from '../contrast.js'
import { ReturnButton } from '../client/ReturnButton.js'
import { borrowedClaim, masqOptions, masqStateOf } from '../state.js'
import type { MasqUser } from '../types.js'
import { bannerSlotNode } from './BannerSlot.js'
import { currentUser } from './currentUser.js'

/**
 * "You're masquerading as …" with a button back to your own account. Renders
 * nothing unless the request carries a valid masquerade. It names the target only
 * while the borrowed session is live and the masquerader may still masquerade as
 * them; otherwise it says the masquerade is over, names nobody, and offers the way
 * back. Added to the admin header by the plugin; put it in your site layout too:
 * `<MasqueradeBanner payload={payload} />`.
 */
export async function MasqueradeBanner({ payload, className }: { payload: Payload; className?: string }) {
  const requestHeaders = await headers()
  const state = masqStateOf(payload, requestHeaders)
  if (!state) return null
  const opts = masqOptions(payload)
  const stopPath = `${opts.apiRoute}/${opts.collection}/masq/stop`
  const viewer = (await currentUser(payload)) as (MasqUser & { collection?: string }) | null
  const live = Boolean(viewer && viewer.collection === opts.collection && String(viewer.id) === state.as)
  const masquerader = live
    ? ((await payload.findByID({ collection: opts.collection as never, id: state.by, depth: 0, overrideAccess: true, disableErrors: true })) as MasqUser | null)
    : null
  // The same question the recheck asks: the masquerader is a fresh database read, not the signed-in session.
  const allowed = Boolean(live && masquerader && (await mayMasquerade(opts, 'recheck', { payload, user: masquerader, target: viewer! })))
  if (!allowed)
    return (
      <Bar className={className} stopPath={stopPath} colors={opts.bannerColors}>
        {live ? 'You may no longer masquerade as this user.' : 'Your masquerade has ended.'}
      </Bar>
    )
  const target = viewer!
  const name = String(target[opts.labelField] ?? target.email ?? state.as)
  const email = target.email && target.email !== name ? ` (${String(target.email)})` : ''
  const minutes = Math.max(0, Math.round((Date.parse(state.until) - Date.now()) / 60000))
  // The host's node is for the masquerader only. Being signed in as the target is not enough (the target can hold a
  // leftover state cookie on a shared computer): the request must carry the borrowed session's own token, made for
  // this masquerader and this target, and the hour must not be up.
  const claim = borrowedClaim(payload, requestHeaders, { userId: String(viewer!.id), sid: (viewer as { _sid?: string })._sid })
  const theirs = Boolean(claim && claim.by === state.by && claim.id === state.as && Date.parse(state.until) > Date.now())
  return (
    <Bar className={className} stopPath={stopPath} colors={opts.bannerColors} slot={theirs ? await bannerSlotNode(payload) : null}>
      You’re masquerading as <strong>{name}</strong>
      {email}
      {opts.readOnly ? ', read-only' : ''}. {minutes > 0 ? `Ends in ${minutes} min.` : 'The session has ended.'}
    </Bar>
  )
}

function Bar({ className, stopPath, children, colors, slot }: { className?: string; stopPath: string; children: React.ReactNode; colors?: MasqBannerColors; slot?: React.ReactNode }) {
  const css = bannerColorsCss(colors)
  return (
    <>
      {css ? <style>{css}</style> : null}
    <div
      role="status"
      data-masq-banner=""
      className={className ?? 'masq-banner'}
      style={{
        position: 'fixed',
        insetInline: 0,
        bottom: 0,
        zIndex: 1000,
        display: 'flex',
        flexWrap: 'wrap',
        gap: '0.75rem',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0.6rem 1rem',
        background: DEFAULT_BANNER_COLORS.background,
        color: DEFAULT_BANNER_COLORS.text,
        fontSize: '0.9rem',
        boxShadow: '0 -2px 8px rgba(0,0,0,0.25)',
      }}
    >
      <span>{children}</span>
      {slot}
      <ReturnButton stopPath={stopPath} />
    </div>
    </>
  )
}

/** Admin header slot (registered by the plugin). */
export async function AdminMasqueradeBanner({ payload }: { payload: Payload }) {
  return <MasqueradeBanner payload={payload} />
}
