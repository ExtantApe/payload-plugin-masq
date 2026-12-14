'use client'

import React from 'react'

/**
 * Holds the host's banner node. If it throws while it renders in the browser, this renders nothing, so the banner
 * around it and its Return button carry on. It logs nothing and shows no message.
 */
export class SlotBoundary extends React.Component<{ children?: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
