/** Cached view state and bridge operations for the Desktop remote-service panel. */
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type {
  DesktopLanServiceBridge,
  DesktopLanServiceError,
  DesktopLanServiceResult,
  DesktopLanServiceStatus,
} from '../types.ts'

/** View state retained while the remote-service panel is unmounted. */
export interface LanServiceViewState {
  /** Last observed status; undefined until the first successful read. */
  readonly status: DesktopLanServiceStatus | undefined
  /** Last classified failure; cleared by a successful read or toggle. */
  readonly failure: DesktopLanServiceError | undefined
  /** Whether a remote-mode toggle is in flight. */
  readonly busy: boolean
}

/**
 * Whether the observed listener and firewall state has not yet reached the
 * desired remote mode.
 * @param status - Last observed remote-service status.
 * @returns true while the main process is still applying the desired state.
 */
export function isLanServiceApplying(status: DesktopLanServiceStatus): boolean {
  const firewall = status.firewall
  const firewallRequired = firewall.kind === 'managed' && !firewall.enabled
  return status.remoteMode
    ? !status.listening || firewallRequired
    : status.listening || (firewall.kind === 'managed' && firewall.exists)
}

/**
 * Owns the remote-service panel snapshot and serializes bridge operations.
 * One instance per plugin activation keeps the last status available when the
 * panel remounts after a tab switch, then refreshes it in place.
 */
export class LanServiceController {
  readonly store: SnapshotStore<LanServiceViewState>
  private disposed = false
  private serial: Promise<unknown> = Promise.resolve()

  /** @param bridge - Desktop preload bridge injected into this document. */
  constructor(private readonly bridge: DesktopLanServiceBridge) {
    this.store = createSnapshotStore<LanServiceViewState>({ status: undefined, failure: undefined, busy: false })
  }

  /** @returns the current panel snapshot. */
  getSnapshot = (): LanServiceViewState => this.store.getSnapshot()

  /**
   * Read the observed status and publish it. A failed read clears the previous
   * status so the panel reports the failure alone.
   * @returns after the snapshot contains the result.
   */
  refresh(): Promise<void> {
    return this.enqueue(async () => {
      let result: DesktopLanServiceResult<DesktopLanServiceStatus>
      try {
        result = await this.bridge.status()
      } catch (_transportFailure) {
        result = { ok: false, error: { code: 'invalid-response' } }
      }
      if (result.ok) this.publish({ status: result.value, failure: undefined })
      else this.publish({ status: undefined, failure: result.error })
    })
  }

  /**
   * Persist and apply the desired remote mode through the bridge.
   * @param enabled - Desired remote mode.
   * @returns after the snapshot reflects the operation.
   */
  setRemoteMode(enabled: boolean): Promise<void> {
    return this.enqueue(async () => {
      this.publish({ busy: true })
      try {
        let result: DesktopLanServiceResult<DesktopLanServiceStatus>
        try {
          result = await this.bridge.setRemoteMode(enabled)
        } catch (_transportFailure) {
          result = { ok: false, error: { code: 'invalid-response' } }
        }
        if (result.ok) this.publish({ status: result.value, failure: undefined })
        else this.publish({ failure: result.error })
      } finally {
        this.publish({ busy: false })
      }
    })
  }

  /**
   * Copy the current login link through the bridge and publish any failure.
   * @returns whether the bridge copied the link.
   */
  copyLoginLink(): Promise<boolean> {
    return this.enqueue(async () => {
      let result: DesktopLanServiceResult<null>
      try {
        result = await this.bridge.copyLoginLink()
      } catch (_transportFailure) {
        result = { ok: false, error: { code: 'invalid-response' } }
      }
      this.publish({ failure: result.ok ? undefined : result.error })
      return result.ok
    })
  }

  /** Stop publishing bridge results after the plugin unloads. */
  dispose(): void {
    this.disposed = true
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.serial.then(task, task)
    this.serial = run.then(() => {}, () => {})
    return run
  }

  private publish(update: Partial<LanServiceViewState>): void {
    if (this.disposed) return
    this.store.set({ ...this.store.getSnapshot(), ...update })
  }
}
