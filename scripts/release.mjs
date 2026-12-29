// Puts a build live without a gap. Cloudflare's locations change over at different times, so for a
// minute a new page can ask for a file from one that still has the old version, and get a 404. So
// the new files go up first, with the old page, and the page changes once they're everywhere.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const md5 = (data) => createHash('md5').update(data).digest('hex')
const named = (path) => /^(assets\/|workbox-)/.test(path) // these have a hash in the name, so they never change

// A new connection each time, and past any cache, so it isn't the same server answering from memory
function get(url) {
  const { get } = url.startsWith('https:') ? https : http
  return new Promise((resolve, reject) => {
    const req = get(`${url}?at=${Date.now()}${Math.random()}`, { agent: false, timeout: 10_000 }, (res) => {
      const parts = []
      res.on('data', (d) => parts.push(d))
      res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts) }))
    })
    req.on('timeout', () => req.destroy(new Error(`No answer from ${url}`)))
    req.on('error', reject)
  })
}

async function file(url) {
  const { status, body } = await get(url)
  if (status !== 200) throw new Error(`${url} answered ${status}`)
  return body
}

// The version that's live, file by file, from the list its service worker keeps
async function liveFiles(site) {
  const sw = await file(`${site}sw.js`)
  const text = sw.toString()
  const list = new Map([...text.matchAll(/\{url:"([^"]+)",revision:(?:"(\w+)"|null)\}/g)].map((m) => [m[1], m[2]]))
  const workbox = text.match(/"\.\/(workbox-\w+)"/)?.[1]
  if (!list.has('index.html') || !workbox) throw new Error("Couldn't read the live version's list of files")

  const files = new Map([['sw.js', sw]])
  // Cloudflare adds scripts to the page on its way out. Ours all come from the site itself, and the
  // list says what the page was before that.
  const page = (await file(site)).toString().replace(/<script(?![^>]*src="\/)[^>]*>[^<]*<\/script>\n?/g, '')
  if (md5(page) !== list.get('index.html')) throw new Error("The live page isn't the one in its list")
  files.set('index.html', page)
  const rest = [...list.keys(), `${workbox}.js`].filter((path) => path !== 'index.html')
  await Promise.all(rest.map(async (path) => files.set(path, await file(site + path))))
  return files
}

function write(dir, files) {
  for (const [path, body] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
}

// Waits until every file has been there for a while without a miss
async function everywhere(site, paths, { steady, limit, every }) {
  const end = Date.now() + limit
  let since = Date.now()
  while (Date.now() - since < steady) {
    if (Date.now() > end) throw new Error('The new files never settled. The site still has the old version, so it’s safe to try again.')
    await sleep(every)
    const there = await Promise.all(
      paths.map((path) =>
        get(site + path).then(
          (r) => r.status === 200,
          () => false,
        ),
      ),
    )
    if (there.includes(false)) since = Date.now()
  }
}

async function again(ask, every) {
  for (let tries = 1; ; tries++) {
    try {
      return await ask()
    } catch (e) {
      if (tries === 3) throw e
      await sleep(every)
    }
  }
}

// `deploy(name, folder)` puts a folder live
export async function release(site, dist, deploy, wait = { steady: 60_000, limit: 5 * 60_000, every: 5000 }) {
  const live = await again(() => liveFiles(site), wait.every)
  const temp = mkdtempSync(join(tmpdir(), 'platter-'))
  try {
    const added = readdirSync(dist, { recursive: true }).filter((path) => named(path) && /\.\w+$/.test(path) && !live.has(path))
    if (added.length) {
      const first = join(temp, 'first')
      cpSync(dist, first, { recursive: true })
      write(first, live)
      await deploy('new files', first)
      const start = Date.now()
      await everywhere(site, added, wait)
      console.log(`✓ ${added.length} new files everywhere ${((Date.now() - start) / 1000).toFixed(1)}s`)
    }

    // the last version's files stay for one more, for pages already open
    const second = join(temp, 'second')
    cpSync(dist, second, { recursive: true })
    write(
      second,
      [...live].filter(([path]) => named(path) && !existsSync(join(dist, path))),
    )
    return await deploy('deploy', second)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
