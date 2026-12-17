/** Desktop coordinator for the current DSH Host's optional LAN listener. */
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import type { Readable } from 'node:stream'
import type { DesktopHostLanAccessSnapshot } from '@deepseek-ai/dsh-desktop-host/types'
import type {
  DesktopLanServiceError,
  DesktopLanServiceFirewallState,
  DesktopLanServiceResult,
  DesktopLanServiceStatus,
} from '@deepseek-ai/dsh-client-ui-desktop-tabs/types'

const DEFAULT_PORT = 3080
const FIREWALL_RULE = 'DSH Web LAN'
const FIREWALL_CHECK_INTERVAL = 15000
const MACOS_FIREWALL = '/usr/libexec/ApplicationFirewall/socketfilterfw'
type PipedChild = ChildProcessByStdio<null, Readable, Readable>

const FIREWALL_STATUS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  `$rule = Get-NetFirewallRule -DisplayName '${FIREWALL_RULE}' -ErrorAction SilentlyContinue | Select-Object -First 1`,
  'if (-not $rule) { @{ exists = $false; enabled = $false } | ConvertTo-Json -Compress; exit 0 }',
  '$port = [string]($rule | Get-NetFirewallPortFilter | Select-Object -First 1 -ExpandProperty LocalPort)',
  `$enabled = ([string]$rule.Enabled -eq 'True') -and ([string]$rule.Direction -eq 'Inbound') -and ([string]$rule.Action -eq 'Allow') -and ($port -eq '${DEFAULT_PORT}')`,
  '@{ exists = $true; enabled = $enabled } | ConvertTo-Json -Compress',
].join('; ')

const FIREWALL_ENSURE_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  `$name = '${FIREWALL_RULE}'`,
  '$rule = Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Select-Object -First 1',
  'if ($rule) {',
  '  $port = [string]($rule | Get-NetFirewallPortFilter | Select-Object -First 1 -ExpandProperty LocalPort)',
  "  $ready = ([string]$rule.Enabled -eq 'True') -and ([string]$rule.Direction -eq 'Inbound') -and ([string]$rule.Action -eq 'Allow') -and ($port -eq '3080')",
  '  if (-not $ready) { Remove-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue }',
  '} else { $ready = $false }',
  'if (-not $ready) {',
  `  New-NetFirewallRule -DisplayName $name -Description 'DeepSeek Harness Desktop LAN access' -Direction Inbound -Protocol TCP -LocalPort '${DEFAULT_PORT}' -Action Allow -Profile Domain,Private | Out-Null`,
  '}',
].join(' ')

/** Host controls consumed by the Desktop main process over its private IPC channel. */
export interface DesktopLanServiceHost {
  lanAccessStatus(): Promise<DesktopHostLanAccessSnapshot>
  enableLanAccess(bindIp: string, port: number): Promise<DesktopHostLanAccessSnapshot>
  disableLanAccess(): Promise<DesktopHostLanAccessSnapshot>
}

/** State and fixed policy for one Desktop installation. */
export interface DesktopLanServiceOptions {
  /** JSON file storing only the desired on/off state. */
  readonly stateFile: string
  readonly platform?: NodeJS.Platform
  readonly port?: number
  readonly powershellPath?: string
  /** Address discovery override for tests and constrained hosts. */
  readonly findAddress?: () => Promise<string | undefined>
  /** Firewall inspection/preparation override; defaults to the platform helper. */
  readonly firewall?: {
    read(): Promise<DesktopLanServiceFirewallState>
    ensure(): Promise<void>
  }
}

interface HiddenResult {
  readonly code: number | null
  readonly stdout: string
  readonly stderr: string
}

function runHidden(file: string, args: readonly string[], timeoutMs: number): Promise<HiddenResult> {
  return new Promise((resolve) => {
    let child: PipedChild
    try {
      child = spawn(file, [...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      resolve({ code: null, stdout: '', stderr: String(error) })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const deadline: { timer?: NodeJS.Timeout } = {}
    const finish = (code: number | null): void => {
      if (settled) return
      settled = true
      if (deadline.timer !== undefined) clearTimeout(deadline.timer)
      resolve({ code, stdout, stderr })
    }
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => { stdout += chunk })
    child.stderr.on('data', (chunk: string) => { stderr += chunk })
    child.once('error', (error) => { stderr += error.message; finish(null) })
    child.once('close', (code) => { finish(code) })
    deadline.timer = setTimeout(() => {
      try { child.kill() } catch (_alreadyExited) { /* The child may have finished as the timer fired. */ }
      finish(null)
    }, timeoutMs)
    deadline.timer.unref()
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function failure(code: DesktopLanServiceError['code'], message?: string): DesktopLanServiceResult<never> {
  return { ok: false, error: message === undefined ? { code } : { code, message } }
}

function failureText(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 400)
  return String(error).slice(0, 400)
}

function isPrivateIPv4(address: string): boolean {
  const parts = address.split('.').map(Number)
  const second = parts[1]
  return parts.length === 4 && parts.every(part => Number.isInteger(part) && part >= 0 && part <= 255)
    && (parts[0] === 10 || (parts[0] === 192 && second === 168)
      || (parts[0] === 172 && second !== undefined && second >= 16 && second <= 31))
}

function supportsLanService(platform: NodeJS.Platform): boolean {
  return platform === 'win32' || platform === 'darwin'
}

function initialFirewallState(platform: NodeJS.Platform): DesktopLanServiceFirewallState {
  return platform === 'darwin'
    ? { kind: 'system', enabled: false }
    : { kind: 'managed', exists: false, enabled: false }
}

function defaultRouteAddress(): Promise<string | undefined> {
  return new Promise((resolve) => {
    let done = false
    const socket = createSocket('udp4')
    const finish = (address?: string): void => {
      if (done) return
      done = true
      try { socket.close() } catch (_alreadyClosed) { /* The socket closed itself after an error. */ }
      resolve(address === undefined || address === '0.0.0.0' ? undefined : address)
    }
    socket.once('error', () => { finish() })
    socket.connect(9, '8.8.8.8', () => {
      finish(socket.address().address)
    })
    setTimeout(() => { finish() }, 1500).unref()
  })
}

async function findLanAddress(): Promise<string | undefined> {
  const candidates = Object.values(networkInterfaces()).flat()
    .flatMap(value => value !== undefined && value.family === 'IPv4' && !value.internal ? [value.address] : [])
  if (candidates.length === 0) return undefined
  const routed = await defaultRouteAddress()
  if (routed !== undefined && candidates.includes(routed)) return routed
  return candidates.find(isPrivateIPv4) ?? candidates[0]
}

function quotePowerShell(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

/**
 * Owns the desired LAN mode and any platform firewall preparation. The Host
 * owns the socket; this bridge never starts a second DSH process.
 */
export class DesktopLanServiceBridge {
  private readonly port: number
  private readonly platform: NodeJS.Platform
  private readonly powershell: string
  private readonly findAddress: () => Promise<string | undefined>
  private readonly firewallOps: NonNullable<DesktopLanServiceOptions['firewall']>
  private desiredEnabled = false
  private firewall: DesktopLanServiceFirewallState
  private lastFirewallCheck = 0
  private host: DesktopLanServiceHost | undefined
  private serial: Promise<unknown> = Promise.resolve()

  /** @param options - State and firewall plumbing owned by this Desktop installation. */
  constructor(private readonly options: DesktopLanServiceOptions) {
    this.port = options.port ?? DEFAULT_PORT
    this.platform = options.platform ?? process.platform
    this.firewall = initialFirewallState(this.platform)
    this.findAddress = options.findAddress ?? findLanAddress
    this.firewallOps = options.firewall ?? {
      read: () => this.readSystemFirewall(),
      ensure: () => this.ensureSystemFirewall(),
    }
    const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'
    this.powershell = options.powershellPath
      ?? join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    try {
      const saved: unknown = JSON.parse(readFileSync(options.stateFile, 'utf8'))
      this.desiredEnabled = isRecord(saved) && saved.version === 1 && saved.remoteMode === true
    } catch (_missingOrInvalidState) {
      this.desiredEnabled = false
    }
  }

  /** Point this bridge at the current Host after its readiness exchange. */
  attachHost(host: DesktopLanServiceHost): void {
    this.host = host
  }

  /** Forget a Host whose process has stopped. Its listener died with the process. */
  detachHost(host: DesktopLanServiceHost): void {
    if (this.host === host) this.host = undefined
  }

  /**
   * Restore a previously enabled mode after a Host becomes ready. A missing
   * firewall allowance never raises an unsolicited elevation prompt here.
   * @returns after the Host listener is restored or an unusable saved desire is cleared.
   */
  async restoreHost(): Promise<void> {
    if (!this.desiredEnabled || this.host === undefined) return
    if (!supportsLanService(this.platform)) {
      this.desiredEnabled = false
      await this.persist()
      return
    }
    try {
      await this.enqueue(async () => {
        await this.refreshFirewall(true)
        if (this.firewall.kind === 'managed' && !this.firewall.enabled) {
          throw new Error('The firewall allowance is not prepared.')
        }
        const address = await this.findAddress()
        if (address === undefined) throw new Error('No LAN IPv4 address is available.')
        await this.host?.enableLanAccess(address, this.port)
      })
    } catch (_startupFailure) {
      this.desiredEnabled = false
      await this.persist()
    }
  }

  /**
   * Read desired mode and observed listener, service, and effective firewall state.
   * @returns A credential-free status projection.
   */
  async status(): Promise<DesktopLanServiceResult<DesktopLanServiceStatus>> {
    const observedTask = this.host === undefined
      ? Promise.resolve(undefined)
      : this.host.lanAccessStatus().catch(() => undefined)
    const [bindIp, , observed] = await Promise.all([
      this.findAddress(),
      this.refreshFirewall(false),
      observedTask,
    ])
    const listening = observed?.listening === true
    return {
      ok: true,
      value: {
        remoteMode: this.desiredEnabled,
        listening,
        bindIp: observed?.bindIp ?? bindIp ?? '',
        port: observed?.port ?? this.port,
        firewall: this.observedFirewall(),
        serviceRunning: listening,
      },
    }
  }

  /**
   * The current LAN login link while this Host has a live LAN listener. The
   * link stays out of status objects and persistent state.
   * @returns The link, or undefined while remote mode has no live listener.
   */
  async loginLink(): Promise<string | undefined> {
    if (this.host === undefined) return undefined
    try {
      const observed = await this.host.lanAccessStatus()
      return observed.listening ? observed.loginUrl ?? undefined : undefined
    } catch (_hostUnavailable) {
      return undefined
    }
  }

  /**
   * Persist the desired mode and ask the current Host to open or close its LAN
   * listener. No external administration process or second DSH Host runs here.
   * @param enabled - Desired LAN access mode.
   * @returns The status after the operation, or a classified failure.
   */
  async setRemoteMode(enabled: boolean): Promise<DesktopLanServiceResult<DesktopLanServiceStatus>> {
    return this.enqueue(async () => {
      if (!enabled) {
        this.desiredEnabled = false
        await this.persist()
        if (this.host !== undefined) {
          try { await this.host.disableLanAccess() }
          catch (error) { return failure('rejected', failureText(error)) }
        }
        return await this.status()
      }
      if (!supportsLanService(this.platform)) return failure('unsupported')
      if (this.host === undefined) return failure('unavailable')
      const host = this.host
      try {
        await this.refreshFirewall(true)
        if (this.firewall.kind === 'managed' && !this.firewall.enabled) {
          await this.ensureFirewall()
          await this.refreshFirewall(true)
        }
        if (this.firewall.kind === 'managed' && !this.firewall.enabled) {
          throw new Error('The Windows firewall allowance was not applied.')
        }
        const address = await this.findAddress()
        if (address === undefined) throw new Error('No LAN IPv4 address is available.')
        await host.enableLanAccess(address, this.port)
        this.desiredEnabled = true
        await this.persist()
        return await this.status()
      } catch (error) {
        this.desiredEnabled = false
        await host.disableLanAccess().catch(() => {})
        await this.persist()
        return failure('rejected', failureText(error))
      }
    })
  }

  /** Forget the Host during application quit; its listener closes with the Host. The saved choice survives. */
  dispose(): Promise<void> {
    this.host = undefined
    return Promise.resolve()
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.serial.then(task, task)
    this.serial = run.then(() => {}, () => {})
    return run
  }

  private async refreshFirewall(force: boolean): Promise<void> {
    if (!force && Date.now() - this.lastFirewallCheck < FIREWALL_CHECK_INTERVAL) return
    this.firewall = await this.firewallOps.read()
    this.lastFirewallCheck = Date.now()
  }

  private observedFirewall(): DesktopLanServiceFirewallState {
    if (this.firewall.kind === 'system') return this.firewall
    return this.desiredEnabled ? this.firewall : { kind: 'managed', exists: false, enabled: false }
  }

  private async readSystemFirewall(): Promise<DesktopLanServiceFirewallState> {
    if (this.platform === 'darwin') return await this.readMacosFirewall()
    if (this.platform !== 'win32') return { kind: 'managed', exists: false, enabled: false }
    const result = await runHidden(this.powershell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', FIREWALL_STATUS_SCRIPT], 10000)
    if (result.code !== 0) return this.firewall
    const line = result.stdout.trim().split(/\r?\n/gu).at(-1)
    if (line === undefined) return this.firewall
    try {
      const parsed: unknown = JSON.parse(line)
      if (isRecord(parsed) && typeof parsed.exists === 'boolean' && typeof parsed.enabled === 'boolean') {
        return { kind: 'managed', exists: parsed.exists, enabled: parsed.enabled }
      }
    } catch (_invalidFirewallReport) {
      // Status keeps the last known firewall state when the helper report is malformed.
    }
    return this.firewall
  }

  private async readMacosFirewall(): Promise<DesktopLanServiceFirewallState> {
    const result = await runHidden(MACOS_FIREWALL, ['--getglobalstate'], 5000)
    if (result.code !== 0) return this.firewall
    const state = /\(State = ([01])\)/u.exec(result.stdout.trim())
    if (state === null) return this.firewall
    return { kind: 'system', enabled: state[1] === '1' }
  }

  private async ensureFirewall(): Promise<void> {
    await this.firewallOps.ensure()
    this.lastFirewallCheck = 0
  }

  private async ensureSystemFirewall(): Promise<void> {
    if (this.platform !== 'win32') return
    const encoded = Buffer.from(FIREWALL_ENSURE_SCRIPT, 'utf16le').toString('base64')
    const file = quotePowerShell(this.powershell)
    const outer = [
      `$process = Start-Process -FilePath ${file} -Verb RunAs -WindowStyle Hidden -Wait -PassThru`,
      `-ArgumentList @('-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${encoded}')`,
      'exit $process.ExitCode',
    ].join(' ')
    const result = await runHidden(this.powershell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', outer], 180000)
    if (result.code !== 0) throw new Error('Windows firewall approval was cancelled or failed.')
  }

  private async persist(): Promise<void> {
    try {
      await mkdir(dirname(this.options.stateFile), { recursive: true })
      const temporary = `${this.options.stateFile}.${process.pid}.tmp`
      await writeFile(temporary, JSON.stringify({ version: 1, remoteMode: this.desiredEnabled }) + '\n', 'utf8')
      await rename(temporary, this.options.stateFile)
    } catch (_stateWriteFailure) {
      // The current process still preserves its in-memory mode when the user-data file cannot be written.
    }
  }
}
