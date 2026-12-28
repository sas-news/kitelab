import { Component, type ReactNode } from 'react'

/** For what the world can do without: should it fail, everything else goes on. */
export class Spare extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override componentDidCatch(error: unknown) { console.error('KiteLab: left out', error) }
  override render() { return this.state.failed ? null : this.props.children }
}
