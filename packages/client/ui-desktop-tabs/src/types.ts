/** Contract between the Desktop preload and the Desktop-owned remote-service panel. */

/** Effective firewall exposure for the Desktop-owned LAN listener. */
export type DesktopLanServiceFirewallState =
  | {
    /** The Desktop main process manages an inbound allowance for the LAN port. */
    readonly kind: 'managed'
    readonly exists: boolean
    readonly enabled: boolean
  }
  | {
    /** The OS manages incoming access per application; `enabled` is the system firewall's global state. */
    readonly kind: 'system'
    readonly enabled: boolean
  }

/** Safe status projection of the Desktop-owned LAN DSH service. */
export interface DesktopLanServiceStatus {
  /** Stored desired state, independent from the observed listener. */
  readonly remoteMode: boolean
  readonly listening: boolean
  readonly bindIp: string
  readonly port: number
  readonly firewall: DesktopLanServiceFirewallState
  readonly serviceRunning: boolean
}

/** Classified failures from the Desktop-owned remote-service bridge. */
export type DesktopLanServiceErrorCode = 'unavailable' | 'timeout' | 'invalid-response' | 'rejected' | 'unsupported'

/** Failure returned without exposing arbitrary response fields or credentials. */
export interface DesktopLanServiceError {
  readonly code: DesktopLanServiceErrorCode
  /** Short diagnostic; optional, and never contains a credential. */
  readonly message?: string
}

/** Result returned by each bridge operation. */
export type DesktopLanServiceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: DesktopLanServiceError }

/** Main-process operations available to the dedicated remote-service tab. */
export interface DesktopLanServiceBridge {
  /** Read the desired remote mode and observed service state. */
  status(): Promise<DesktopLanServiceResult<DesktopLanServiceStatus>>
  /** Persist the desired remote mode and start or stop the current Host's LAN listener. */
  setRemoteMode(enabled: boolean): Promise<DesktopLanServiceResult<DesktopLanServiceStatus>>
  /** Copy the current LAN login link to the system clipboard without returning its token. */
  copyLoginLink(): Promise<DesktopLanServiceResult<null>>
}
