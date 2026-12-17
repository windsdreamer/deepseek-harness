/** Desktop-owned LAN DSH service: status, hidden firewall helper, and child lifecycle. */
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import type { Readable } from 'node:stream'
import type {
  DesktopLanServiceError,
  DesktopLanServiceFirewallState,
  DesktopLanServiceResult,
  DesktopLanServiceStatus,
} from '@deepseek-ai/dsh-client-ui-desktop-tabs/types'

const DEFAULT_PORT = 3080
const FIREWALL_RULE = 'DSH Web LAN'
const FIREWALL_CHECK_INTERVAL = 15000
const READY_TIMEOUT = 60000
const LOGIN_URL = /https?:\/\/[^\s]+token=[A-Za-z0-9_-]+/u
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

/** Paths and fixed policy for one Desktop installation. */
export interface DesktopLanServiceOptions {
  /** Electron executable; the child runs it in Node mode. */
  readonly nodeExecutable: string
  /** Bundled dsh-desktop-host CLI entry used to start the isolated Web profile. */
  readonly cliEntry: string
  /** JSON file storing only the desired on/off state. */
  readonly stateFile: string
  readonly platform?: NodeJS.Platform
  readonly port?: number
  readonly powershellPath?: string
  readonly workingDirectory?: string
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
      const address = socket.address()
      finish(address.address)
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

function isListening(address: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    const socket = connect({ host: address, port: port })
    const finish = (value: boolean): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(700, () => { finish(false) })
    socket.once('connect', () => { finish(true) })
    socket.once('error', () => { finish(false) })
  })
}

function quotePowerShell(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** Owns the desired mode, the isolated DSH child, and effective LAN exposure. */
export class DesktopLanServiceBridge {
  private readonly port: number
  private readonly platform: NodeJS.Platform
  private readonly powershell: string
  private readonly workingDirectory: string
  private desiredEnabled = false
  private address: string | undefined
  private firewall: DesktopLanServiceFirewallState = { exists: false, enabled: false }
  private lastFirewallCheck = 0
  private child: PipedChild | undefined
  private loginUrl: string | undefined
  private restartTimer: NodeJS.Timeout | undefined
  private disposing = false
  private serial: Promise<unknown> = Promise.resolve()

  /** @param options - Executables and state owned by the Desktop installation. */
  constructor(private readonly options: DesktopLanServiceOptions) {
    this.port = options.port ?? DEFAULT_PORT
    this.platform = options.platform ?? process.platform
    this.workingDirectory = options.workingDirectory ?? process.env.USERPROFILE ?? process.cwd()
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

  /**
   * Restore a previously enabled mode at application startup. A missing
   * firewall allowance never raises an unsolicited UAC prompt here.
   * @returns after the owned child has been started or the stale desire cleared.
   */
  async initialize(): Promise<void> {
    if (!this.desiredEnabled) return
    if (this.platform !== 'win32') {
      this.desiredEnabled = false
      await this.persist()
      return
    }
    try {
      await this.enqueue(async () => {
        await this.refreshFirewall(true)
        if (!this.firewall.enabled) throw new Error('The firewall allowance is not prepared.')
        await this.startChild()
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
    const bindIp = await this.addressForStatus()
    const listening = bindIp === undefined ? false : await isListening(bindIp, this.port)
    await this.refreshFirewall(false)
    const firewall = this.desiredEnabled ? this.firewall : { exists: false, enabled: false }
    return {
      ok: true,
      value: {
        remoteMode: this.desiredEnabled,
        listening,
        bindIp: bindIp ?? '',
        port: this.port,
        firewall,
        serviceRunning: this.child !== undefined && this.child.exitCode === null,
      },
    }
  }

  /**
   * Current one-time LAN login link while the owned child is running. The
   * bridge keeps it out of status objects and persistent state.
   * @returns The link, or undefined while remote mode has no running child.
   */
  loginLink(): string | undefined {
    return this.child !== undefined && this.child.exitCode === null ? this.loginUrl : undefined
  }

  /**
   * Persist the desired mode and start or stop the child DSH Web directly.
   * No external administration process participates in this operation.
   * @param enabled - Desired LAN access mode.
   * @returns The status after the operation, or a classified failure.
   */
  async setRemoteMode(enabled: boolean): Promise<DesktopLanServiceResult<DesktopLanServiceStatus>> {
    return this.enqueue(async () => {
      if (!enabled) {
        this.desiredEnabled = false
        await this.persist()
        try {
          await this.stopChild()
        } catch (error) {
          return failure('rejected', failureText(error))
        }
        return await this.status()
      }
      if (this.platform !== 'win32') return failure('rejected', 'The remote service is supported on Windows only.')
      try {
        await this.refreshFirewall(true)
        if (!this.firewall.enabled) {
          await this.ensureFirewall()
          await this.refreshFirewall(true)
        }
        if (!this.firewall.enabled) throw new Error('The Windows firewall allowance was not applied.')
        await this.startChild()
        this.desiredEnabled = true
        await this.persist()
        return await this.status()
      } catch (error) {
        this.desiredEnabled = false
        await this.stopChild().catch(() => {})
        await this.persist()
        return failure('rejected', failureText(error))
      }
    })
  }

  /** Stop the owned child when the Desktop application quits; the saved choice survives. */
  async dispose(): Promise<void> {
    this.disposing = true
    if (this.restartTimer !== undefined) clearTimeout(this.restartTimer)
    await this.stopChild()
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.serial.then(task, task)
    this.serial = run.then(() => {}, () => {})
    return run
  }

  private async addressForStatus(): Promise<string | undefined> {
    if (this.address !== undefined) return this.address
    this.address = await findLanAddress()
    return this.address
  }

  private async refreshFirewall(force: boolean): Promise<void> {
    if (this.platform !== 'win32') return
    if (!force && Date.now() - this.lastFirewallCheck < FIREWALL_CHECK_INTERVAL) return
    const result = await runHidden(this.powershell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', FIREWALL_STATUS_SCRIPT], 10000)
    this.lastFirewallCheck = Date.now()
    if (result.code !== 0) return
    const line = result.stdout.trim().split(/\r?\n/gu).at(-1)
    if (line === undefined) return
    try {
      const parsed: unknown = JSON.parse(line)
      if (isRecord(parsed) && typeof parsed.exists === 'boolean' && typeof parsed.enabled === 'boolean') {
        this.firewall = { exists: parsed.exists, enabled: parsed.enabled }
      }
    } catch (_invalidFirewallReport) {
      // Status keeps the last known firewall state when the helper report is malformed.
    }
  }

  private async ensureFirewall(): Promise<void> {
    const encoded = Buffer.from(FIREWALL_ENSURE_SCRIPT, 'utf16le').toString('base64')
    const file = quotePowerShell(this.powershell)
    const outer = [
      `$process = Start-Process -FilePath ${file} -Verb RunAs -WindowStyle Hidden -Wait -PassThru`,
      `-ArgumentList @('-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${encoded}')`,
      'exit $process.ExitCode',
    ].join(' ')
    const result = await runHidden(this.powershell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', outer], 180000)
    this.lastFirewallCheck = 0
    if (result.code !== 0) throw new Error('Windows firewall approval was cancelled or failed.')
  }

  private async startChild(): Promise<void> {
    if (this.child !== undefined && this.child.exitCode === null) return
    const address = await this.addressForStatus()
    if (address === undefined) throw new Error('No LAN IPv4 address is available.')
    if (await isListening(address, this.port)) throw new Error(`Port ${this.port} is already in use on ${address}.`)
    const child = spawn(this.options.nodeExecutable, [
      '--expose-internals', this.options.cliEntry,
      '--profile', 'web', '--no-open', '--host', address, '--port', String(this.port),
    ], {
      cwd: this.workingDirectory,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    this.child = child
    try {
      await new Promise<void>((resolve, reject) => {
        let buffer = ''
        let settled = false
        const deadline: { timer?: NodeJS.Timeout } = {}
        const fail = (message: string): void => {
          if (settled) return
          settled = true
          if (deadline.timer !== undefined) clearTimeout(deadline.timer)
          reject(new Error(message))
        }
        child.stdout.setEncoding('utf8')
        child.stderr.setEncoding('utf8')
        child.stdout.on('data', (chunk: string) => {
          buffer = (buffer + chunk).slice(-16384)
          const match = buffer.match(LOGIN_URL)
          if (match?.[0] !== undefined && !settled) {
            this.loginUrl = match[0]
            settled = true
            if (deadline.timer !== undefined) clearTimeout(deadline.timer)
            resolve()
          }
        })
        child.stderr.on('data', (_chunk: string) => { /* Diagnostics stay out of status and logs. */ })
        child.once('error', (error) => { fail(`DSH Web failed to start: ${error.message}`) })
        child.once('exit', (code) => {
          if (!settled) fail(`DSH Web exited before it was ready${code === null ? '' : ` (${code})`}.`)
        })
        deadline.timer = setTimeout(() => { fail('DSH Web did not become ready in time.') }, READY_TIMEOUT)
        deadline.timer.unref()
      })
    } catch (error) {
      await this.stopChild()
      throw error
    }
    child.once('exit', () => { this.onChildExit(child) })
  }

  private onChildExit(child: PipedChild): void {
    if (this.child !== child) return
    this.child = undefined
    this.loginUrl = undefined
    this.scheduleRestart(1500)
  }

  private scheduleRestart(delayMs: number): void {
    if (!this.desiredEnabled || this.disposing || this.restartTimer !== undefined) return
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined
      if (!this.desiredEnabled || this.disposing) return
      void this.enqueue(async () => { await this.startChild() }).catch(() => {
        if (this.desiredEnabled && !this.disposing) this.scheduleRestart(5000)
      })
    }, delayMs)
    this.restartTimer.unref()
  }

  private async stopChild(): Promise<void> {
    if (this.restartTimer !== undefined) {
      clearTimeout(this.restartTimer)
      this.restartTimer = undefined
    }
    const child = this.child
    this.child = undefined
    this.loginUrl = undefined
    if (child === undefined || child.exitCode !== null) return
    if (child.pid !== undefined) {
      if (this.platform === 'win32') {
        await runHidden(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
          ['/PID', String(child.pid), '/T', '/F'], 10000)
      } else {
        try { child.kill('SIGTERM') } catch (_alreadyExited) { /* The process ended while cleanup ran. */ }
      }
    }
    for (let attempt = 0; attempt < 15; attempt += 1) {
      if (this.address !== undefined && !(await isListening(this.address, this.port))) return
      await delay(200)
    }
    throw new Error('The remote DSH process did not stop.')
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
