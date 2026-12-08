import * as vscode from "vscode"
import {
  authorizeUrl,
  exchangeCode,
  goodSessions,
  newPkce,
  newState,
  SignInError,
} from "../../api/auth"
import { getBackplanes } from "../../api/platformClient"

export const AUTH_PROVIDER_ID = "aurelion"
const STORE_KEY = "aurelion.sessions"
const SIGN_IN_TIMEOUT_MS = 5 * 60_000

/** The scope a session is asked for with: the name of the backplane it opens. */
export function backplaneScope(name: string): string {
  return `backplane:${name}`
}

interface StoredSession {
  id: string
  accessToken: string
  expiresAt: number
  username: string
  backplane: string
  issuer: string
}

interface PendingSignIn {
  state: string
  resolve: (code: string) => void
  reject: (e: Error) => void
}

/**
 * Signs a person in to a backplane through its issuer (Glyph) in the
 * browser and keeps one session per backplane in VS Code's secret storage.
 * VS Code lists the sessions under Accounts. A session ends when its token
 * expires, when the settings name another issuer for its backplane, or when
 * the person signs out.
 */
export class AurelionAuthProvider
  implements vscode.AuthenticationProvider, vscode.UriHandler, vscode.Disposable
{
  private readonly changed =
    new vscode.EventEmitter<vscode.AuthenticationProviderAuthenticationSessionsChangeEvent>()
  readonly onDidChangeSessions = this.changed.event
  private pending: PendingSignIn | undefined
  private readonly registrations: vscode.Disposable[]

  constructor(private readonly secrets: vscode.SecretStorage) {
    this.registrations = [
      vscode.authentication.registerAuthenticationProvider(AUTH_PROVIDER_ID, "Aurelion", this, {
        supportsMultipleAccounts: false,
      }),
      vscode.window.registerUriHandler(this),
    ]
  }

  async getSessions(scopes?: readonly string[]): Promise<vscode.AuthenticationSession[]> {
    const live = await this.load()
    return live
      .filter((s) => !scopes?.length || scopes.includes(backplaneScope(s.backplane)))
      .map(toSession)
  }

  async createSession(scopes: readonly string[]): Promise<vscode.AuthenticationSession> {
    const name = scopes.find((s) => s.startsWith("backplane:"))?.slice("backplane:".length)
    const backplane = getBackplanes().all.find((b) => b.name === name)
    if (!backplane?.issuer) {
      throw new SignInError(`The backplane '${name}' has no issuer to sign in at.`)
    }
    const pkce = newPkce()
    const state = newState()
    const code = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Signing in to ${backplane.name} in the browser…`,
        cancellable: true,
      },
      (_progress, cancel) => {
        const waiting = this.waitForCode(state, cancel)
        void vscode.env.openExternal(
          vscode.Uri.parse(authorizeUrl(backplane.issuer as string, pkce, state)),
        )
        return waiting
      },
    )
    const tokens = await exchangeCode(backplane.issuer, code, pkce)
    const session: StoredSession = {
      id: `${backplane.name}:${tokens.username}`,
      accessToken: tokens.accessToken,
      expiresAt: tokens.expiresAt,
      username: tokens.username,
      backplane: backplane.name,
      issuer: backplane.issuer,
    }
    const others = (await this.load()).filter((s) => s.backplane !== backplane.name)
    await this.save([...others, session])
    this.changed.fire({ added: [toSession(session)], removed: [], changed: [] })
    return toSession(session)
  }

  async removeSession(sessionId: string): Promise<void> {
    const all = await this.load()
    const gone = all.filter((s) => s.id === sessionId)
    await this.save(all.filter((s) => s.id !== sessionId))
    if (gone.length) this.changed.fire({ added: [], removed: gone.map(toSession), changed: [] })
  }

  /** The browser comes back here: vscode://aurelion.aurelion-engineering-studio/auth?code=…&state=… */
  handleUri(uri: vscode.Uri): void {
    if (uri.path !== "/auth" || !this.pending) return
    const q = new URLSearchParams(uri.query)
    const pending = this.pending
    if (q.get("state") !== pending.state) return
    this.pending = undefined
    const code = q.get("code")
    if (code) pending.resolve(code)
    else
      pending.reject(
        new SignInError(`The sign-in was refused: ${q.get("error") ?? "no code came back"}.`),
      )
  }

  private waitForCode(state: string, cancel: vscode.CancellationToken): Promise<string> {
    this.pending?.reject(new SignInError("A newer sign-in took over."))
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => fail(new SignInError("The sign-in timed out.")),
        SIGN_IN_TIMEOUT_MS,
      )
      const cancelled = cancel.onCancellationRequested(() =>
        fail(new SignInError("The sign-in was cancelled.")),
      )
      const done = () => {
        clearTimeout(timer)
        cancelled.dispose()
      }
      const fail = (e: Error) => {
        if (this.pending?.state === state) this.pending = undefined
        done()
        reject(e)
      }
      this.pending = {
        state,
        resolve: (code) => {
          done()
          resolve(code)
        },
        reject: fail,
      }
    })
  }

  /** The stored sessions whose token is still good; expired ones are dropped. */
  private async load(): Promise<StoredSession[]> {
    let all: StoredSession[] = []
    try {
      all = JSON.parse((await this.secrets.get(STORE_KEY)) ?? "[]") as StoredSession[]
    } catch {
      all = []
    }
    const live = goodSessions(all, issuerOf, Date.now())
    if (live.length !== all.length) {
      await this.save(live)
      const gone = all.filter((s) => !live.includes(s))
      this.changed.fire({ added: [], removed: gone.map(toSession), changed: [] })
    }
    return live
  }

  private async save(sessions: StoredSession[]): Promise<void> {
    await this.secrets.store(STORE_KEY, JSON.stringify(sessions))
  }

  dispose(): void {
    this.pending?.reject(new SignInError("Studio is shutting down."))
    for (const r of this.registrations) r.dispose()
    this.changed.dispose()
  }
}

/** The issuer the settings name for a backplane now; undefined when unreadable or absent. */
function issuerOf(name: string): string | undefined {
  try {
    return getBackplanes().all.find((b) => b.name === name)?.issuer
  } catch {
    return undefined
  }
}

function toSession(s: StoredSession): vscode.AuthenticationSession {
  return {
    id: s.id,
    accessToken: s.accessToken,
    account: { id: s.username, label: `${s.username} @ ${s.backplane}` },
    scopes: [backplaneScope(s.backplane)],
  }
}
