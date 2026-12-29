// If the app's script or styles fail to load, the page is usually stale from before an update, or
// the update is still on its way to this part of the world. Reload to fix it.
var WAITS = [0, 2, 5, 10, 20] // seconds before each try

// `tries` is how many in a row, each within a minute of the last, so this can never turn into a loop
function reload(tries) {
  try {
    var last = JSON.parse(sessionStorage.getItem('platter.reloads') || '{}')
    var n = Date.now() - (last.at || 0) < 60000 ? last.n : 0
    if (n >= tries) return
    var wait = WAITS[n] * 1000
    sessionStorage.setItem('platter.reloads', JSON.stringify({ n: n + 1, at: Date.now() + wait }))
  } catch (_) {
    return
  }
  setTimeout(function () {
    location.reload()
  }, wait)
}

var waiting = false
window.addEventListener(
  'error',
  function (e) {
    var t = e.target
    // only our own files; scripts Cloudflare injects (and the CSP blocks) fire errors too
    var url = t && (t.tagName === 'SCRIPT' ? t.src : t.tagName === 'LINK' && t.rel === 'stylesheet' ? t.href : '')
    if (waiting || !url || url.indexOf(location.origin + '/assets/') !== 0) return
    waiting = true // the script and the styles can both fail
    reload(WAITS.length)
  },
  true,
)

// A part of the app loaded later (Vite fires this when an import fails). Someone may be using the
// page by then, so only once.
window.addEventListener('vite:preloadError', function () {
  if (!waiting) reload(1)
})
