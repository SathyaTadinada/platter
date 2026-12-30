// Handles /api/*. Everything else is served from static assets.
// The Worker never talks to Discogs: it signs requests (including the sign-in steps) that the
// browser then sends itself, so Discogs sees the user's IP. Discogs turns away requests from
// Cloudflare's shared addresses. The one exception is confirming whose Discogs login a browser holds,
// which goes through a Browser Run browser (see confirm.ts).

import { ADMIN, ENTRY, PUBLIC, SIGNED_IN } from './actions'
import { requireAdmin } from './admin'
import { browserRun, confirm, notNow, parseLogin } from './confirm'
import { sha256 } from './crypto'
import { deviceAccount, parseDeviceKind, parseDeviceName } from './devices'
import { lastfmSig, validLastfmParams } from './lastfm'
import { header, signParams } from './oauth'
import { relyingParty } from './passkeys'
import { SyncError, type DB } from './shared'

type RateLimiter = { limit(opts: { key: string }): Promise<{ success: boolean }> }
type Fetcher = { fetch(req: Request): Promise<Response> }

interface Env {
  DISCOGS_CONSUMER_KEY: string
  DISCOGS_CONSUMER_SECRET: string
  SIGN_LIMITER: RateLimiter
  AUTH_LIMITER: RateLimiter
  SYNC_LIMITER: RateLimiter
  LOGIN_LIMITER: RateLimiter
  CONFIRM_LIMITER: RateLimiter
  ASSETS: Fetcher
  BROWSER?: unknown
  DB?: DB
  SYNC_KEY?: string
  SITE?: string
  LASTFM_KEY?: string // the app's Last.fm API key (public); scrobbling is off without it
  LASTFM_SECRET?: string
}

async function allowed(limiter: RateLimiter | undefined, key: string): Promise<boolean> {
  if (!limiter) return true // not bound in local dev
  const { success } = await limiter.limit({ key })
  return success
}

const ipKey = (req: Request) => `ip:${req.headers.get('CF-Connecting-IP') ?? 'unknown'}`

// Limit per signed-in user rather than per IP, so people sharing a network
// don't slow each other down. The token is hashed so it isn't used as-is.
const userKey = async (token: string) => `user:${(await sha256(token)).slice(0, 32)}`

const NO_STORE = { 'Cache-Control': 'no-store' }
const tooMany = () => new Response('Too many requests', { status: 429, headers: { 'Retry-After': '60' } })

// What was sent, or undefined when it isn't a JSON object
async function readBody(req: Request): Promise<Record<string, unknown> | undefined> {
  const body: unknown = await req.json().catch(() => undefined)
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined
}

const API = 'https://api.discogs.com'
// The app's own pages, wherever this Worker serves them (its domain, a preview link), and the dev server
const LOCAL = ['http://localhost:5173', 'http://127.0.0.1:5173']
export const allowedOrigin = (req: Request) => {
  const origin = req.headers.get('Origin')
  return origin !== null && (origin === new URL(req.url).origin || LOCAL.includes(origin))
}
const MAX_BATCH = 60

type SignRequest = {
  token?: string
  tokenSecret?: string
  requests: { method: string; url: string; oauth?: Record<string, string> }[]
}

// Sign-in steps the browser does itself, so Discogs sees the user's IP
// rather than Cloudflare's shared one.
const REQUEST_TOKEN = `${API}/oauth/request_token`
const ACCESS_TOKEN = `${API}/oauth/access_token`
const EXTRA_OAUTH = new Set(['oauth_callback', 'oauth_verifier'])

function validRequest(r: SignRequest['requests'][number], signedIn: boolean): boolean {
  if (typeof r?.url !== 'string' || typeof r.method !== 'string' || !r.url.startsWith(API + '/')) return false
  const extra = Object.keys(r.oauth ?? {})
  if (!extra.every((k) => EXTRA_OAUTH.has(k) && typeof r.oauth![k] === 'string')) return false
  // without a token the only thing worth signing is the first sign-in step
  if (!signedIn) return r.url === REQUEST_TOKEN && r.method === 'GET' && extra.every((k) => k === 'oauth_callback')
  if (extra.includes('oauth_callback')) return false
  if (extra.includes('oauth_verifier')) return r.url === ACCESS_TOKEN && r.method === 'POST'
  return true
}

async function sign(req: Request, env: Env): Promise<Response> {
  const input = await readBody(req)
  if (!input) return new Response('Bad JSON', { status: 400 })
  const { token, tokenSecret, requests } = input as SignRequest
  const signedIn = typeof token === 'string' && token.length > 0
  if ((token !== undefined && typeof token !== 'string') || (tokenSecret !== undefined && typeof tokenSecret !== 'string')) {
    return new Response('Bad request', { status: 400 })
  }
  if (!Array.isArray(requests) || !requests.length || requests.length > MAX_BATCH) return new Response('Bad request', { status: 400 })
  // only ever sign requests to the Discogs API
  if (!requests.every((r) => validRequest(r, signedIn))) return new Response('Bad request', { status: 400 })

  const limiter = signedIn ? env.SIGN_LIMITER : env.AUTH_LIMITER
  if (!(await allowed(limiter, signedIn ? await userKey(token!) : ipKey(req)))) return tooMany()

  const params = await Promise.all(
    requests.map((r) =>
      signParams({
        method: r.method,
        url: r.url,
        consumerKey: env.DISCOGS_CONSUMER_KEY,
        consumerSecret: env.DISCOGS_CONSUMER_SECRET,
        token,
        tokenSecret,
        oauth: r.oauth,
      }),
    ),
  )
  // headers for normal API calls; params for the sign-in steps, which have
  // to go in the query string (Discogs fails the CORS preflight on those)
  return Response.json({ headers: params.map(header), params }, { headers: NO_STORE })
}

// Signs a Last.fm call: the app's key goes in, and the signature comes back with it
async function signLastfm(req: Request, env: Env): Promise<Response> {
  if (!env.LASTFM_KEY || !env.LASTFM_SECRET) return new Response('Last.fm is off', { status: 503 })
  const params = (await readBody(req))?.params
  if (!validLastfmParams(params)) return new Response('Bad request', { status: 400 })
  // scrobbles per person, the sign-in step per network, like Discogs sign-ins
  const ok = params.sk ? await allowed(env.SIGN_LIMITER, await userKey(params.sk)) : await allowed(env.AUTH_LIMITER, ipKey(req))
  if (!ok) return tooMany()
  const signed = { ...params, api_key: env.LASTFM_KEY }
  return Response.json({ api_key: env.LASTFM_KEY, api_sig: lastfmSig(signed, env.LASTFM_SECRET) }, { headers: NO_STORE })
}

// ---- the Platter account ----

async function sync(req: Request, env: Env, action: string): Promise<Response> {
  if (!env.DB) return Response.json({ error: "Sync isn't set up" }, { status: 503 })
  try {
    return Response.json((await act(req, env, env.DB, action)) ?? { ok: true }, { headers: NO_STORE })
  } catch (e) {
    if (!(e instanceof SyncError)) throw e
    const headers = e.status === 429 ? { ...NO_STORE, 'Retry-After': '60' } : NO_STORE
    return Response.json({ error: e.message }, { status: e.status, headers })
  }
}

async function act(req: Request, env: Env, db: DB, action: string): Promise<unknown> {
  const input = await readBody(req)
  if (!input) throw new SyncError(400, 'Bad JSON')
  const limit = async (limiter: RateLimiter, key: string) => {
    if (!(await allowed(limiter, key))) throw new SyncError(429, 'Too many requests')
  }
  const syncEnv = { DB: db, SYNC_KEY: env.SYNC_KEY }
  const rp = () => relyingParty(req.headers.get('Origin'), env.SITE)

  if (Object.hasOwn(PUBLIC, action)) {
    await limit(env.SYNC_LIMITER, ipKey(req))
    // signed in, the viewer is known: enough for a Followers profile, and for blocks
    const viewer = typeof input.device === 'string' ? await deviceAccount(db, input.device).catch(() => null) : null
    return PUBLIC[action]({ db, input, viewer, limitWrites: () => limit(env.AUTH_LIMITER, `visitor:${ipKey(req)}`) })
  }

  if (Object.hasOwn(ENTRY, action)) {
    await limit(env.AUTH_LIMITER, ipKey(req))
    return ENTRY[action]({
      db,
      env: syncEnv,
      input,
      label: { name: parseDeviceName(input.deviceName), kind: parseDeviceKind(input.deviceKind) },
      rp,
      // Asks Discogs, through Browser Run, whose login this is. Browser time is scarce on the free plan,
      // so each address gets only a few a minute.
      confirmed: async (login) => {
        const parsed = parseLogin(login)
        if (!env.BROWSER) throw notNow()
        await limit(env.CONFIRM_LIMITER, ipKey(req))
        return confirm(parsed, browserRun(env.BROWSER), env.DISCOGS_CONSUMER_KEY, env.DISCOGS_CONSUMER_SECRET)
      },
      limitTries: (who) => limit(env.LOGIN_LIMITER, who),
    })
  }

  // everything else is from a device that's already in
  const { device } = input
  if (typeof device !== 'string') throw new SyncError(401, 'Not signed in to sync')
  await limit(env.SYNC_LIMITER, `device:${(await sha256(device)).slice(0, 32)}`)
  const account = await deviceAccount(db, device)
  if (Object.hasOwn(ADMIN, action)) {
    await requireAdmin(db, account)
    return ADMIN[action]({ db, input })
  }
  return SIGNED_IN[action]({ db, env: syncEnv, input, rp, account, device })
}

// ---- pages ----

// Anything that isn't a file comes here (see wrangler.jsonc): app routes get the app's page, and a
// missing file, such as an old build's chunk, a plain 404 rather than the page. Files themselves are
// served without running the Worker, so they don't count against its daily requests.
async function page(req: Request, env: Env, pathname: string): Promise<Response> {
  // (a Discogs username can have a dot in it, so /u/ never counts as a file)
  const file = pathname.startsWith('/assets/') || (!pathname.startsWith('/u/') && /\.[a-z0-9]+$/i.test(pathname))
  if (file || (req.method !== 'GET' && req.method !== 'HEAD')) {
    return new Response('Not found', { status: 404, headers: NO_STORE })
  }
  const res = await env.ASSETS.fetch(new Request(new URL('/', req.url), req))
  // profiles are there for anyone with the link, not for search engines
  if (!pathname.startsWith('/u/')) return res
  const out = new Response(res.body, res)
  out.headers.set('X-Robots-Tag', 'noindex')
  return out
}

function handlerFor(pathname: string): ((req: Request, env: Env) => Promise<Response>) | undefined {
  if (pathname === '/api/sign') return sign
  if (pathname === '/api/lastfm-sign') return signLastfm
  const action = /^\/api\/sync\/([a-z-]+)$/.exec(pathname)?.[1]
  if (action && [PUBLIC, ENTRY, SIGNED_IN, ADMIN].some((actions) => Object.hasOwn(actions, action))) {
    return (req, env) => sync(req, env, action)
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url)
    if (!pathname.startsWith('/api/')) return page(req, env, pathname)
    if (pathname === '/api/health') {
      return Response.json({
        ok: true,
        consumerKey: Boolean(env.DISCOGS_CONSUMER_KEY),
        consumerSecret: Boolean(env.DISCOGS_CONSUMER_SECRET),
        lastfm: Boolean(env.LASTFM_KEY && env.LASTFM_SECRET),
      })
    }
    const answer = handlerFor(pathname)
    if (!answer) return new Response('Not found', { status: 404 })
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
    if (!allowedOrigin(req)) return new Response('Forbidden', { status: 403 })
    return answer(req, env)
  },
}
