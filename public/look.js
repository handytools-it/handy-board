// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/* Sets the kept colours before the first paint, so a dark interface does not start with a white flash. The rest is in src/client/look.ts. */
try { var k = JSON.parse(localStorage.getItem('kb-look') || 'null'); if (k && k.id !== 'classic') for (var n in k.css) document.documentElement.style.setProperty('--' + n, k.css[n]); } catch (e) { /* private mode */ }
/* A free tunnel to somebody's computer refuses some requests when many guests come at once. A page left without a piece of the program would stay empty, so it is asked for again: four times, each time a little later. */
(function () {
  var K = 'kb-again', n = 0, set = false; try { n = +sessionStorage.getItem(K) || 0; } catch (e) { return; /* nothing to count with: the page could go round for ever */ }
  addEventListener('error', function (e) {
    var t = e.target; if (set || n >= 4 || !t || !(t.tagName === 'SCRIPT' || (t.tagName === 'LINK' && t.rel === 'stylesheet'))) return; var r = document.getElementById('root'); if (t.tagName === 'SCRIPT' && r && r.childElementCount) return;
    set = true; try { sessionStorage.setItem(K, String(n + 1)); } catch (x) { return; } setTimeout(function () { location.reload(); }, 1000 + 1500 * n + Math.random() * 1500);
  }, true);
  addEventListener('load', function () { setTimeout(function () { var r = document.getElementById('root'); if (!set && r && r.childElementCount) try { sessionStorage.removeItem(K); } catch (e) { /* private mode */ } }, 5000); });
})();
