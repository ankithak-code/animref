/* ==========================================================================
   AnimRef – website logic (app.js)
   --------------------------------------------------------------------------
   Sections:
     1. Setup & shared state
     2. Talking to the backend (Apps Script) – or demo data
     3. Small helpers (text cleaning, tags, links)
     4. Video helpers (platform detection, thumbnails, embed players)
     5. Router – decides which page to draw from the address (#/browse etc.)
     6. Pages: Newest, Browse, Category, Tag, Links, Search, Submit
     7. Clip pop-up player + broken-link report
     8. Admin pages
     9. Start-up
   Nothing in this file needs editing to connect your Sheet – that's config.js.
   ========================================================================== */


/* ========== 1. SETUP & SHARED STATE ========== */
const CFG = window.ANIMREF_CONFIG;
const DEMO = !CFG.SCRIPT_URL;                 // true = no Sheet connected yet
const $app = document.getElementById('app');

// Everything the site has loaded lives here.
const state = {
  clips: [],          // approved clips
  tags: [],           // [{tag:'kick', group:'Action'}]
  admin: null,        // admin data once logged in
  token: readSession('animref_token')   // admin login token (kept for this browser tab only)
};


/* ========== 2. TALKING TO THE BACKEND ========== */
// Loads the public clip list (or the demo file in demo mode).
async function loadData() {
  const url = DEMO ? CFG.DEMO_DATA_FILE : CFG.SCRIPT_URL + '?action=list';
  const res = await fetch(url);
  const data = await res.json();
  if (data.ok === false) throw new Error(data.error);
  state.clips = (data.clips || []).filter(c => String(c.status).toLowerCase() === 'approved');
  state.tags = data.tags || [];
  fillTagSuggestions();
}

// Sends an action to the Apps Script (submit, report, admin edits…).
// The body is sent as plain text on purpose: it avoids a browser security check (CORS
// "preflight") that Apps Script can't answer.
async function post(action, payload = {}) {
  if (DEMO) throw new Error('Demo mode – connect your Google Sheet first (see the setup guide, step 4).');
  const res = await fetch(CFG.SCRIPT_URL, {
    method: 'POST',
    body: JSON.stringify(Object.assign({ action, token: state.token }, payload))
  });
  const data = await res.json();
  if (!data.ok) {
    if (/log in again/i.test(data.error || '')) { state.token = null; writeSession('animref_token', null); }
    throw new Error(data.error || 'Something went wrong');
  }
  return data;
}

// Browser storage can be blocked in some settings, so these never crash the site.
function readSession(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
function writeSession(k, v) { try { v ? sessionStorage.setItem(k, v) : sessionStorage.removeItem(k); } catch (e) {} }


/* ========== 3. SMALL HELPERS ========== */
// Makes text safe to put into the page (stops someone's submission injecting code).
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
// Lower-case + trimmed: used everywhere we compare text, so capitals never matter.
const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
// "Kick, Slow motion" -> ['kick','slow motion']
const splitTags = s => String(s ?? '').split(',').map(norm).filter(Boolean);
const tagsOf = clip => splitTags(clip.tags);
const groupOf = tag => (state.tags.find(t => t.tag === norm(tag)) || {}).group || 'Other';
const findClip = id => state.clips.find(c => c.id === id) || (state.admin && state.admin.clips.find(c => c.id === id));
const sortNewest = list => list.slice().sort((a, b) => String(b.date_added).localeCompare(String(a.date_added)) || String(b.id).localeCompare(String(a.id)));

// ---- Clip codes ----
// Every clip's code is its "id" from the Sheet (c0001, c0042 …). People can type it loosely:
// "42", "#42", "c42", "C0042" all mean c0042. Returns the proper code, or null if the text
// isn't a code. The 4 below = how many digits codes have (change if you pass 9,999 clips).
function codeFromText(text) {
  const m = String(text || '').trim().match(/^#?c?0*(\d{1,6})$/i);
  return m ? 'c' + m[1].padStart(4, '0') : null;
}
// Turns "c0001, 45, #120" into a list of codes (ignores anything that isn't a code).
const codesFromText = text => String(text || '').split(/[\s,]+/).map(codeFromText).filter(Boolean);

// Reads "?a=1&b=2" from the end of the address into {a:'1', b:'2'}
function hashQuery() {
  const q = location.hash.split('?')[1] || '';
  return Object.fromEntries(new URLSearchParams(q));
}
// Fills the shared <datalist> so tag boxes suggest existing tags as you type.
function fillTagSuggestions() {
  const all = new Set(state.tags.map(t => t.tag));
  state.clips.forEach(c => tagsOf(c).forEach(t => all.add(t)));
  document.getElementById('tag-list').innerHTML = [...all].sort().map(t => `<option value="${esc(t)}">`).join('');
}
// Counts how many clips use each tag -> {kick: 4, ...}
function tagCounts(clips) {
  const counts = {};
  clips.forEach(c => tagsOf(c).forEach(t => counts[t] = (counts[t] || 0) + 1));
  return counts;
}
function tagChip(t, extra = '') {
  return `<a class="chip g-${esc(groupOf(t).toLowerCase())}" href="#/tag/${encodeURIComponent(t)}">${esc(t)}${extra}</a>`;
}
// Sorts a clip's tags so Action and Feeling words come first (used on cards and in the player).
const GROUP_ORDER = ['Action', 'Feeling', 'Subject', 'Style', 'Other'];
const byGroup = tags => tags.slice().sort((a, b) => GROUP_ORDER.indexOf(groupOf(a)) - GROUP_ORDER.indexOf(groupOf(b)));

// Draws one row of filter buttons per tag group (Action / Feeling / Subject / Style).
//   counts  = {tag: how many clips}       makeLink(tag) = address the button goes to
//   active  = tags currently switched on   perRow = max buttons in each row
function groupedFilterRows(counts, makeLink, active = [], perRow = 14) {
  return CFG.TAG_GROUPS.filter(g => g !== 'Other').map(g => {
    const tags = Object.keys(counts).filter(t => groupOf(t) === g)
      .sort((a, b) => counts[b] - counts[a] || a.localeCompare(b)).slice(0, perRow);
    if (!tags.length) return '';
    return `<div class="filter-row"><span class="filter-label">${esc(g)}</span>
      <div class="chips filter">${tags.map(t => `<a class="chip g-${esc(g.toLowerCase())} ${active.includes(t) ? 'on' : ''}" href="${makeLink(t)}">${esc(t)} <small>${counts[t]}</small></a>`).join('')}</div></div>`;
  }).join('');
}
function flash(el, msg, isError) {
  el.innerHTML = `<p class="${isError ? 'msg-error' : 'msg-ok'}">${esc(msg)}</p>`;
}


/* ========== 4. VIDEO HELPERS ========== */
// Works out platform + video id from a link. Same rules as parseUrl() in Code.gs.
function parseUrl(url) {
  url = String(url || ''); let m;
  if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/))) return { platform: 'youtube', id: m[1] };
  if ((m = url.match(/vimeo\.com\/(?:video\/|channels\/[\w-]+\/)?(\d+)/))) return { platform: 'vimeo', id: m[1] };
  if ((m = url.match(/tiktok\.com\/@[^\/]+\/video\/(\d+)/))) return { platform: 'tiktok', id: m[1] };
  if ((m = url.match(/instagram\.com\/(p|reel|reels|tv)\/([\w-]+)/))) return { platform: 'instagram', id: m[2], kind: m[1] === 'p' ? 'p' : 'reel' };
  return { platform: 'other', id: '' };
}

// Can this clip play on our site? (No = it goes on the Links page.)
function isPlayable(c) {
  const p = parseUrl(c.url);
  return p.platform !== 'other' && norm(c.embeddable) !== 'no' && !/youtube\.com\/playlist/.test(c.url);
}

// The player address for each platform. HARDCODED LINKS: these are the official
// embed addresses of YouTube (privacy-enhanced), Vimeo, TikTok and Instagram.
function embedUrl(c) {
  const p = parseUrl(c.url);
  const start = parseInt(c.start_sec, 10), end = parseInt(c.end_sec, 10);
  if (p.platform === 'youtube') {
    const q = new URLSearchParams({ rel: '0', playsinline: '1' });
    if (start > 0) q.set('start', start);
    if (end > 0) q.set('end', end);
    return `https://www.youtube-nocookie.com/embed/${p.id}?${q}`;
  }
  if (p.platform === 'vimeo') return `https://player.vimeo.com/video/${p.id}${start > 0 ? '#t=' + start + 's' : ''}`;
  if (p.platform === 'tiktok') return `https://www.tiktok.com/player/v1/${p.id}`;
  if (p.platform === 'instagram') return `https://www.instagram.com/${p.kind}/${p.id}/embed`;
  return '';
}

// Picture shown on the grid card. YouTube thumbnails can be built from the id; other
// platforms use thumbnail_url from the Sheet (filled by the script) or a plain placeholder.
function thumbUrl(c) {
  if (c.thumbnail_url) return c.thumbnail_url;
  const p = parseUrl(c.url);
  return p.platform === 'youtube' ? `https://i.ytimg.com/vi/${p.id}/hqdefault.jpg` : '';
}
const platformName = c => ({ youtube: 'YouTube', vimeo: 'Vimeo', tiktok: 'TikTok', instagram: 'Instagram' }[parseUrl(c.url).platform] || (() => { try { return new URL(c.url).hostname.replace(/^www\./, ''); } catch (e) { return 'Link'; } })());
const fmtTime = s => { s = parseInt(s, 10); return isNaN(s) ? '' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };


/* ========== 5. ROUTER ========== */
// Reads the address after "#/" and draws the matching page.
// To add a page: add a line here and a function in section 6.
function route() {
  const path = decodeURIComponent(location.hash.replace(/^#\/?/, '').split('?')[0]);
  const [page, ...rest] = path.split('/');
  const arg = rest.join('/');
  closeModal();
  moreLists = {};   // new page: forget the previous page's "Load more" lists
  document.querySelectorAll('[data-route]').forEach(a => a.classList.toggle('active', a.dataset.route === page));
  document.getElementById('menu').classList.remove('open');
  window.scrollTo(0, 0);

  const pages = {
    '': pageNewest, browse: pageBrowse, category: () => pageCategory(arg), tag: () => pageTag(arg),
    links: pageLinks, search: pageSearch, submit: pageSubmit, admin: pageAdmin,
    clip: () => { pageNewest(); openClip(arg); }
  };
  (pages[page] || pageNotFound)();
}


/* ========== 6. PAGES ========== */
// --- A grid of clip cards (used by most pages) ---
// Long lists only draw PAGE_SIZE cards at first (set in config.js), with a "Load more"
// button underneath. This keeps pages quick even when a category has hundreds of clips.
let moreLists = {};   // the not-yet-shown part of each long list, keyed by the grid's id
function grid(clips, emptyMsg = 'No clips here yet.') {
  if (!clips.length) return `<p class="empty">${esc(emptyMsg)}</p>`;
  const size = CFG.PAGE_SIZE || 48;
  if (clips.length <= size) return `<div class="grid">${clips.map(card).join('')}</div>`;
  const key = 'grid-' + Object.keys(moreLists).length;   // a unique id for this grid on the page
  moreLists[key] = clips.slice(size);                     // remember the rest for later
  return `<div class="grid" id="${key}">${clips.slice(0, size).map(card).join('')}</div>
    <p class="more"><button class="btn" data-more="${key}">Load more (${clips.length - size} left)</button></p>`;
}
// Runs when "Load more" is clicked: adds the next PAGE_SIZE cards to the same grid.
function loadMore(btn) {
  const key = btn.dataset.more, size = CFG.PAGE_SIZE || 48;
  const rest = moreLists[key] || [];
  document.getElementById(key).insertAdjacentHTML('beforeend', rest.slice(0, size).map(card).join(''));
  moreLists[key] = rest.slice(size);
  if (moreLists[key].length) btn.textContent = `Load more (${moreLists[key].length} left)`;
  else btn.parentElement.remove();                        // nothing left: hide the button
}
function card(c) {
  const t = thumbUrl(c);
  const portrait = norm(c.orientation) === 'portrait';
  const badge = c.link_status === 'reported' || c.link_status === 'broken' ? '<span class="badge warn">link reported</span>' : '';
  const time = c.start_sec ? `<span class="badge">from ${fmtTime(c.start_sec)}</span>` : '';
  return `
    <article class="card ${portrait ? 'portrait' : ''}" data-clip="${esc(c.id)}" tabindex="0">
      <div class="thumb">
        ${t ? `<img src="${esc(t)}" alt="" loading="lazy" onerror="this.remove()">` : ''}
        <span class="thumb-fallback">${esc(platformName(c))}</span>
        ${isPlayable(c) ? '<span class="play">▶</span>' : '<span class="badge link">link only</span>'}
        ${badge}${time}
      </div>
      <div class="card-body">
        <h3>${esc(c.title)}</h3>
        <p class="meta"><span class="code" title="Clip code – type it in the search box to find this clip">${esc(c.id)}</span> ${esc(c.category)}${c.film_or_source ? ' · ' + esc(c.film_or_source) : ''}</p>
        <div class="chips">${byGroup(tagsOf(c)).slice(0, 4).map(t => tagChip(t)).join('')}</div>
      </div>
    </article>`;
}

// --- Home: newest clips ---
function pageNewest() {
  const playable = sortNewest(state.clips.filter(isPlayable));
  $app.innerHTML = `
    <section class="hero">
      <h1>Reference for animators</h1>
      <p>${state.clips.length} clips of acting, body mechanics, mocap, dialogue, creatures and animated scenes.
         Search by action (“turn”, “kick”) or by feeling (“hesitant”, “menace”).</p>
      <div class="cat-row">${CFG.CATEGORIES.map(k => `<a class="pill" href="#/category/${encodeURIComponent(k.name)}">${esc(k.name)}</a>`).join('')}</div>
      <!-- Quick ways in: the most-used Action and Feeling tags -->
      ${(() => {
        const counts = tagCounts(state.clips);
        const top = g => Object.keys(counts).filter(t => groupOf(t) === g).sort((a, b) => counts[b] - counts[a]).slice(0, 12);
        return ['Action', 'Feeling'].map(g => `<div class="filter-row"><span class="filter-label">By ${g.toLowerCase()}</span>
          <div class="chips filter">${top(g).map(t => tagChip(t)).join('')}</div></div>`).join('');
      })()}
    </section>
    <h2 class="section-title">Newest clips</h2>
    ${grid(playable.slice(0, CFG.HOME_COUNT))}
    ${playable.length > CFG.HOME_COUNT ? '<p class="more"><a class="btn" href="#/search?sort=newest">See all clips</a></p>' : ''}`;
}

// --- Browse: categories + every tag, grouped, with a find-a-tag box ---
function pageBrowse() {
  const counts = tagCounts(state.clips);
  const tags = Object.keys(counts).sort();
  $app.innerHTML = `
    <h1>Browse</h1>
    <div class="cat-grid">
      ${CFG.CATEGORIES.map(k => {
        const n = state.clips.filter(c => c.category === k.name).length;
        return `<a class="cat-tile" href="#/category/${encodeURIComponent(k.name)}"><strong>${esc(k.name)}</strong><span>${esc(k.blurb)}</span><em>${n} clips</em></a>`;
      }).join('')}
    </div>
    <div class="tag-head">
      <h2 class="section-title">Tags</h2>
      <input id="tag-filter" type="search" placeholder="Find a tag…" aria-label="Find a tag">
    </div>
    <div id="tag-groups">
      ${CFG.TAG_GROUPS.map(g => {
        const inGroup = tags.filter(t => groupOf(t) === g);
        return inGroup.length ? `<div class="tag-group"><h3>${esc(g)}</h3><div class="chips">${inGroup.map(t => tagChip(t, ` <small>${counts[t]}</small>`)).join('')}</div></div>` : '';
      }).join('')}
    </div>`;
  // Live tag filter: hides chips that don't contain what you type (capitals ignored)
  document.getElementById('tag-filter').addEventListener('input', e => {
    const q = norm(e.target.value);
    document.querySelectorAll('#tag-groups .chip').forEach(ch => ch.hidden = q && !norm(ch.textContent).includes(q));
    document.querySelectorAll('.tag-group').forEach(g => g.hidden = ![...g.querySelectorAll('.chip')].some(ch => !ch.hidden));
  });
}

// --- One category, with clickable tag filters along the top ---
function pageCategory(name) {
  const inCat = sortNewest(state.clips.filter(c => norm(c.category) === norm(name)));
  const active = splitTags(hashQuery().tags);
  const shown = inCat.filter(c => active.every(t => tagsOf(c).includes(t)));
  const counts = tagCounts(inCat);
  const link = t => {
    const next = active.includes(t) ? active.filter(x => x !== t) : active.concat(t);
    return `#/category/${encodeURIComponent(name)}${next.length ? '?tags=' + encodeURIComponent(next.join(',')) : ''}`;
  };
  const info = CFG.CATEGORIES.find(k => norm(k.name) === norm(name));
  $app.innerHTML = `
    <h1>${esc(info ? info.name : name)}</h1>
    ${info ? `<p class="lede">${esc(info.blurb)}</p>` : ''}
    <!-- One row of filter buttons per tag group. Click to add/remove a filter. -->
    <div class="filters">${groupedFilterRows(counts, link, active)}
      ${active.length ? `<p class="hint">Showing clips with: <strong>${active.map(esc).join(' + ')}</strong> · <a href="#/category/${encodeURIComponent(name)}">clear</a></p>` : ''}</div>
    ${grid(shown.filter(isPlayable), 'No playable clips match these filters.')}
    ${shown.some(c => !isPlayable(c)) ? `<p class="more">Some ${esc(name)} links can't play here, so they're on the <a href="#/links">Links page</a>.</p>` : ''}`;
}

// --- Every clip with one tag ---
function pageTag(tag) {
  tag = norm(tag);
  const list = sortNewest(state.clips.filter(c => tagsOf(c).includes(tag)));
  // "Narrow down" rows: other tags these clips share, e.g. kick + explosive
  const counts = tagCounts(list); delete counts[tag];
  const narrow = t => `#/search?tags=${encodeURIComponent(tag + ',' + t)}`;
  $app.innerHTML = `<h1>Tag: ${esc(tag)}</h1><p class="lede">${list.length} clip${list.length === 1 ? '' : 's'} · ${esc(groupOf(tag))}</p>
    ${list.length > 3 ? `<details class="filters"><summary>Narrow down</summary>${groupedFilterRows(counts, narrow, [], 10)}</details>` : ''}
    ${grid(list)}`;
}

// --- Links page: references that can't play on the site, as an organised list ---
function pageLinks() {
  const list = state.clips.filter(c => !isPlayable(c));
  const q = norm(hashQuery().q);
  const qCode = codeFromText(q);   // typing a code here also works
  const shown = list.filter(c => !q || c.id === qCode || norm([c.id, c.title, c.tags, c.description, c.creator, c.url].join(' ')).includes(q));
  const byCat = CFG.CATEGORIES.map(k => [k.name, shown.filter(c => c.category === k.name)])
    .concat([['Other', shown.filter(c => !CFG.CATEGORIES.some(k => k.name === c.category))]]);
  $app.innerHTML = `
    <h1>Links</h1>
    <p class="lede">References that can't be played inside AnimRef (the owner blocked embedding, or it's a website or collection). They open in a new tab.</p>
    <form class="inline-form" id="links-search"><input name="q" type="search" placeholder="Filter links…" value="${esc(q)}"><button class="btn">Filter</button></form>
    ${byCat.filter(([, l]) => l.length).map(([cat, l]) => `
      <section class="link-section">
        <h2 class="section-title">${esc(cat)} <small>${l.length}</small></h2>
        <ul class="link-list">${l.map(c => `
          <li>
            <div>
              <a class="link-title" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a>
              <span class="meta">${esc(platformName(c))}${c.creator ? ' · ' + esc(c.creator) : ''}${c.link_status === 'reported' ? ' · <span class="warn-text">link reported</span>' : ''}</span>
              ${c.description ? `<p>${esc(c.description)}</p>` : ''}
              <div class="chips">${tagsOf(c).map(t => tagChip(t)).join('')}</div>
            </div>
            <button class="btn small ghost" data-clip="${esc(c.id)}">Details / report</button>
          </li>`).join('')}
        </ul>
      </section>`).join('') || '<p class="empty">No links yet.</p>'}`;
  document.getElementById('links-search').addEventListener('submit', e => {
    e.preventDefault(); location.hash = '#/links?q=' + encodeURIComponent(e.target.q.value);
  });
}

// --- Search (quick + advanced) ---
// All filters live in the address (#/search?q=kick&category=Acting…), so a search can be bookmarked.
function pageSearch() {
  const f = hashQuery();
  const results = runSearch(f);
  const opt = (val, label, cur) => `<option value="${esc(val)}" ${norm(val) === norm(cur) ? 'selected' : ''}>${esc(label)}</option>`;
  const open = Object.keys(f).some(k => k !== 'q' && k !== 'sort' && f[k]);
  $app.innerHTML = `
    <h1>Search</h1>
    <form id="search-form" class="search-form">
      <div class="row">
        <input name="q" type="search" placeholder="Keywords or a clip code (e.g. c0042)" value="${esc(f.q || '')}" list="tag-list">
        <button class="btn">Search</button>
      </div>
      <details ${open ? 'open' : ''}>
        <summary>Advanced filters</summary>
        <div class="adv-grid">
          <label>Category<select name="category">${opt('', 'Any')}${CFG.CATEGORIES.map(k => opt(k.name, k.name, f.category)).join('')}</select></label>
          <label>Platform<select name="platform">${opt('', 'Any')}${['youtube', 'vimeo', 'tiktok', 'instagram', 'other'].map(p => opt(p, p === 'other' ? 'Other website' : p[0].toUpperCase() + p.slice(1), f.platform)).join('')}</select></label>
          ${['Action', 'Feeling'].map(g => {
            // A drop-down of every tag in this group that's used on at least one clip
            const used = Object.keys(tagCounts(state.clips)).filter(t => groupOf(t) === g).sort();
            const key = g.toLowerCase();
            return `<label>${g}<select name="${key}">${opt('', 'Any')}${used.map(t => opt(t, t, f[key])).join('')}</select></label>`;
          }).join('')}
          <label>Must have ALL these tags<input name="tags" value="${esc(f.tags || '')}" placeholder="kick, slow motion" list="tag-list"></label>
          <label>Any of these tags<input name="anytags" value="${esc(f.anytags || '')}" placeholder="funny, menace" list="tag-list"></label>
          <label>Exclude tags<input name="notags" value="${esc(f.notags || '')}" placeholder="mocap" list="tag-list"></label>
          <label>Clip codes (ignores other filters)<input name="codes" value="${esc(f.codes || '')}" placeholder="c0012, 45, #120"></label>
          <label>Film / source<input name="film" value="${esc(f.film || '')}" placeholder="Klaus"></label>
          <label>Added to AnimRef from<input type="date" name="addedFrom" value="${esc(f.addedFrom || '')}"></label>
          <label>Added to AnimRef to<input type="date" name="addedTo" value="${esc(f.addedTo || '')}"></label>
          <label>Original upload from<input type="date" name="upFrom" value="${esc(f.upFrom || '')}"></label>
          <label>Original upload to<input type="date" name="upTo" value="${esc(f.upTo || '')}"></label>
          <label>Shape<select name="orientation">${opt('', 'Any')}${opt('landscape', 'Landscape', f.orientation)}${opt('portrait', 'Portrait (Shorts/TikTok/Reels)', f.orientation)}</select></label>
          <label>Plays on site?<select name="playable">${opt('', 'Either')}${opt('yes', 'Plays on AnimRef', f.playable)}${opt('no', 'Link only', f.playable)}</select></label>
          <label>Has a start time<select name="timed">${opt('', 'Either')}${opt('yes', 'Yes', f.timed)}</select></label>
          <label>Sort by<select name="sort">${opt('newest', 'Newest added', f.sort)}${opt('oldest', 'Oldest added', f.sort)}${opt('upload_new', 'Original upload (newest)', f.sort)}${opt('upload_old', 'Original upload (oldest)', f.sort)}${opt('title', 'Title A–Z', f.sort)}</select></label>
        </div>
        <p class="hint">Original upload dates only exist for some clips (Vimeo, and YouTube once you add the optional API key). Clips without one are left out when you filter by it.</p>
        <button type="button" class="btn ghost small" id="clear-search">Clear filters</button>
      </details>
    </form>
    <p class="lede">${results.length} result${results.length === 1 ? '' : 's'}</p>
    ${grid(results, 'Nothing matches. Try fewer filters or a different word.')}`;

  const form = document.getElementById('search-form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const params = new URLSearchParams();
    new FormData(form).forEach((v, k) => { if (String(v).trim()) params.set(k, String(v).trim()); });
    location.hash = '#/search?' + params;
  });
  document.getElementById('clear-search').addEventListener('click', () => location.hash = '#/search');
}

// The actual filtering. Every comparison goes through norm() so capitals never matter.
function runSearch(f) {
  // 1) Clip codes. "Clip codes" box: show exactly those clips, in the order typed.
  const codeList = codesFromText(f.codes);
  if (codeList.length) return codeList.map(findClip).filter(c => c && state.clips.includes(c));
  // Keyword box holding a single code (e.g. "42"): that clip goes first, then normal word matches
  // (so a number like "1000" still finds "1000 fps" clips too).
  const codeHit = codeFromText(f.q) && state.clips.find(c => c.id === codeFromText(f.q));

  const words = norm(f.q).split(' ').filter(Boolean);
  // The Action and Feeling drop-downs simply add a must-have tag
  const all = splitTags(f.tags).concat(splitTags(f.action), splitTags(f.feeling));
  const any = splitTags(f.anytags), none = splitTags(f.notags);
  let list = state.clips.filter(c => {
    const tags = tagsOf(c);
    const hay = norm([c.id, c.title, c.tags, c.film_or_source, c.move_name, c.creator, c.description, c.category].join(' '));
    if (words.length && !words.every(w => hay.includes(w))) return false;
    if (f.category && norm(c.category) !== norm(f.category)) return false;
    if (f.platform && parseUrl(c.url).platform !== f.platform) return false;
    if (all.length && !all.every(t => tags.includes(t))) return false;
    if (any.length && !any.some(t => tags.includes(t))) return false;
    if (none.some(t => tags.includes(t))) return false;
    if (f.film && !norm(c.film_or_source).includes(norm(f.film))) return false;
    if (f.addedFrom && !(String(c.date_added) >= f.addedFrom)) return false;
    if (f.addedTo && !(String(c.date_added) <= f.addedTo)) return false;
    if ((f.upFrom || f.upTo) && !c.source_upload_date) return false;
    if (f.upFrom && String(c.source_upload_date) < f.upFrom) return false;
    if (f.upTo && String(c.source_upload_date) > f.upTo) return false;
    if (f.orientation && norm(c.orientation || 'landscape') !== f.orientation) return false;
    if (f.playable === 'yes' && !isPlayable(c)) return false;
    if (f.playable === 'no' && isPlayable(c)) return false;
    if (f.timed === 'yes' && !(parseInt(c.start_sec, 10) > 0)) return false;
    return true;
  });
  const by = (k, dir) => (a, b) => dir * String(a[k] || '').localeCompare(String(b[k] || ''));
  if (f.sort === 'oldest') list = sortNewest(list).reverse();
  else if (f.sort === 'title') list.sort(by('title', 1));
  else if (f.sort === 'upload_new') list.sort(by('source_upload_date', -1));
  else if (f.sort === 'upload_old') list.sort((a, b) => (a.source_upload_date ? 0 : 1) - (b.source_upload_date ? 0 : 1) || by('source_upload_date', 1)(a, b));
  else list = sortNewest(list);
  return codeHit ? [codeHit].concat(list.filter(c => c !== codeHit)) : list;
}

// --- Submit page: one or more links go to the Submissions tab for admin approval ---
function pageSubmit() {
  $app.innerHTML = `
    <h1>Submit clips</h1>
    <p class="lede">Paste one or more links (one per line). They're checked by an admin before they appear on the site.</p>
    <form id="submit-form" class="stack-form">
      <label>Links (one per line, up to 10)<textarea name="urls" rows="5" required placeholder="https://www.youtube.com/watch?v=…&#10;https://vimeo.com/…"></textarea></label>
      <div class="two-col">
        <label>Suggested title (optional)<input name="title" maxlength="200"></label>
        <label>Category (optional)<select name="category"><option value="">Not sure</option>${CFG.CATEGORIES.map(k => `<option>${esc(k.name)}</option>`).join('')}</select></label>
      </div>
      <label>Tags (optional, comma separated)<input name="tags" list="tag-list" placeholder="e.g. kick, slow motion, funny"></label>
      <label>Note (optional: what's useful about it, or a timestamp)<textarea name="note" rows="2" maxlength="1000"></textarea></label>
      <label>Your name (optional)<input name="name" maxlength="80"></label>
      <!-- Spam trap: hidden from people; bots fill it in and get ignored -->
      <label class="trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
      <button class="btn">Send for review</button>
      <div id="submit-result"></div>
    </form>`;
  const form = document.getElementById('submit-form');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const out = document.getElementById('submit-result');
    const fd = Object.fromEntries(new FormData(form));
    const urls = fd.urls.split(/\s+/).map(s => s.trim()).filter(Boolean);
    out.innerHTML = '<p class="loading">Sending…</p>';
    try {
      const r = await post('submit', { urls, title: fd.title, category: fd.category, tags: fd.tags, note: fd.note, name: fd.name, website: fd.website });
      out.innerHTML = `<ul class="results">${r.results.map(x => `<li class="${x.ok ? 'msg-ok' : 'msg-error'}">${esc(x.url)} – ${esc(x.message)}</li>`).join('')}</ul>`;
      if (r.results.every(x => x.ok)) form.reset();
    } catch (err) { flash(out, err.message, true); }
  });
}

function pageNotFound() { $app.innerHTML = '<h1>Page not found</h1><p><a href="#/">Back to newest clips</a></p>'; }


/* ========== 7. CLIP POP-UP PLAYER ========== */
function openClip(id) {
  const c = findClip(id);
  if (!c) return;
  const playable = isPlayable(c);
  const portrait = norm(c.orientation) === 'portrait' || parseUrl(c.url).platform === 'instagram';
  const shareLink = location.href.split('#')[0] + '#/clip/' + c.id;
  document.getElementById('modal-content').innerHTML = `
    ${playable
      ? `<div class="player ${portrait ? 'portrait' : ''}"><iframe src="${esc(embedUrl(c))}" title="${esc(c.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
      : `<div class="noplay"><p>This one can't play inside AnimRef.</p><a class="btn" href="${esc(c.url)}" target="_blank" rel="noopener">Open on ${esc(platformName(c))} ↗</a></div>`}
    <div class="clip-info">
      <h2>${esc(c.title)}</h2>
      <p class="meta">
        <button class="code code-btn" data-copy-code="${esc(c.id)}" title="Copy clip code">${esc(c.id)} ⧉</button>
        <a href="#/category/${encodeURIComponent(c.category)}">${esc(c.category)}</a>
        ${c.film_or_source ? ' · ' + esc(c.film_or_source) : ''}${c.move_name ? ' · Move: ' + esc(c.move_name) : ''}
        ${c.creator ? ' · ' + esc(c.creator) : ''}
      </p>
      ${c.start_sec ? `<p class="meta">Useful part: ${fmtTime(c.start_sec)}${c.end_sec ? '–' + fmtTime(c.end_sec) : ' onwards'}</p>` : ''}
      ${c.description ? `<p class="desc">${esc(c.description)}</p>` : ''}
      <div class="chips">${byGroup(tagsOf(c)).map(t => tagChip(t)).join('')}</div>
      <p class="meta small">
        Added ${esc(c.date_added || '?')}${c.source_upload_date ? ' · Originally uploaded ' + esc(c.source_upload_date) : ''} ·
        <a href="${esc(c.url)}" target="_blank" rel="noopener">Open on ${esc(platformName(c))} ↗</a> ·
        <a href="${esc(shareLink)}" class="copy-link">Copy link</a>
      </p>
      <!-- Broken-link report (anyone can use it) -->
      <details class="report">
        <summary>Video not working? Report broken link</summary>
        <form id="report-form" class="stack-form">
          <label>Updated link (optional)<input name="suggested_url" type="url" placeholder="https://…"></label>
          <label>Note (optional)<input name="note" maxlength="500" placeholder="e.g. says 'video unavailable'"></label>
          <label class="trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
          <button class="btn small">Send report</button>
          <div id="report-result"></div>
        </form>
      </details>
      ${state.token ? `<p><button class="btn small ghost" data-edit="${esc(c.id)}">Edit (admin)</button></p>` : ''}
    </div>`;
  document.getElementById('modal').hidden = false;
  document.body.classList.add('noscroll');

  document.getElementById('report-form').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    const out = document.getElementById('report-result');
    try {
      await post('reportBroken', Object.assign({ clip_id: c.id }, fd));
      flash(out, 'Thanks – an admin will check it.');
      e.target.querySelector('button').disabled = true;
    } catch (err) { flash(out, err.message, true); }
  });
  // Copy the clip code (e.g. c0042) so you can paste it into notes or messages
  document.querySelector('[data-copy-code]').addEventListener('click', e => {
    const btn = e.currentTarget;
    navigator.clipboard?.writeText(c.id).then(() => btn.textContent = 'Copied!').catch(() => prompt('Clip code:', c.id));
  });
  document.querySelector('.copy-link').addEventListener('click', e => {
    e.preventDefault();
    navigator.clipboard?.writeText(shareLink).then(() => e.target.textContent = 'Copied!').catch(() => prompt('Copy this link:', shareLink));
  });
}

function closeModal() {
  const m = document.getElementById('modal');
  if (m.hidden) return;
  m.hidden = true;
  document.getElementById('modal-content').innerHTML = '';   // stops the video playing
  document.body.classList.remove('noscroll');
}


/* ========== 8. ADMIN ========== */
// Admin page = login form, or (once logged in) tabs for Submissions / Broken links / All clips / Add / Tags.
async function pageAdmin() {
  if (DEMO) {
    $app.innerHTML = `<h1>Admin</h1><p class="lede">Admin tools switch on once the site is connected to your Google Sheet (setup guide, step 4). In demo mode there's nowhere to save changes.</p>`;
    return;
  }
  if (!state.token) return adminLogin();
  $app.innerHTML = '<p class="loading">Loading admin data…</p>';
  try {
    state.admin = await post('adminData');
  } catch (err) {
    if (!state.token) return adminLogin(err.message);
    $app.innerHTML = `<p class="msg-error">${esc(err.message)}</p>`; return;
  }
  const tab = hashQuery().tab || 'submissions';
  const a = state.admin;
  const tabs = [['submissions', `Submissions (${a.submissions.length})`], ['broken', `Broken links (${a.broken.length})`],
                ['clips', `All clips (${a.clips.length})`], ['add', 'Add clip'], ['tags', 'Tags']];
  $app.innerHTML = `
    <div class="admin-head"><h1>Admin</h1><button class="btn ghost small" id="logout">Log out</button></div>
    <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/admin?tab=${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <div id="admin-body"></div>`;
  document.getElementById('logout').addEventListener('click', async () => {
    try { await post('logout'); } catch (e) {}
    state.token = null; writeSession('animref_token', null); location.hash = '#/';
  });
  ({ submissions: adminSubmissions, broken: adminBroken, clips: adminClips, add: adminAdd, tags: adminTags }[tab] || adminSubmissions)();
}

function adminLogin(msg) {
  $app.innerHTML = `
    <h1>Admin log in</h1>
    <form id="login-form" class="stack-form narrow">
      <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
      <button class="btn">Log in</button>
      <div id="login-result">${msg ? `<p class="msg-error">${esc(msg)}</p>` : ''}</div>
    </form>`;
  document.getElementById('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const out = document.getElementById('login-result');
    out.innerHTML = '<p class="loading">Checking…</p>';
    try {
      const r = await post('login', { password: e.target.password.value });
      state.token = r.token; writeSession('animref_token', r.token);
      pageAdmin();
    } catch (err) { flash(out, err.message, true); }
  });
}

// The editable clip fields as a form. Used by Edit, Add and Approve.
function clipFields(c = {}, opts = {}) {
  const v = k => esc(c[k] ?? '');
  const cats = CFG.CATEGORIES.map(k => `<option ${k.name === c.category ? 'selected' : ''}>${esc(k.name)}</option>`).join('');
  return `
    ${opts.noUrl ? '' : `<label>Link<input name="url" value="${v('url')}" required></label>`}
    <label>Title<input name="title" value="${v('title')}" placeholder="Leave blank to use the video's own title"></label>
    <div class="two-col">
      <label>Category<select name="category"><option value="">–</option>${cats}</select></label>
      ${opts.noStatus ? '' : `<label>Status<select name="status">${['approved', 'pending', 'removed'].map(s => `<option ${s === (c.status || 'approved') ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`}
    </div>
    <label>Tags (comma separated)<input name="tags" value="${v('tags')}" list="tag-list"></label>
    <div class="two-col">
      <label>Film / source<input name="film_or_source" value="${v('film_or_source')}"></label>
      <label>Move name<input name="move_name" value="${v('move_name')}"></label>
    </div>
    <label>Creator / performer<input name="creator" value="${v('creator')}"></label>
    <label>Description<textarea name="description" rows="3">${v('description')}</textarea></label>
    <div class="three-col">
      <label>Start (seconds)<input name="start_sec" type="number" min="0" value="${v('start_sec')}"></label>
      <label>End (seconds)<input name="end_sec" type="number" min="0" value="${v('end_sec')}"></label>
      <label>Shape<select name="orientation">${['', 'landscape', 'portrait'].map(o => `<option value="${o}" ${o === (c.orientation || '') ? 'selected' : ''}>${o || 'auto'}</option>`).join('')}</select></label>
    </div>
    ${opts.noStatus ? '' : `<div class="two-col">
      <label>Plays on site?<select name="embeddable">${[['', 'auto'], ['yes', 'yes'], ['no', 'no – Links page']].map(([val, l]) => `<option value="${val}" ${val === (c.embeddable || '') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Original upload date<input name="source_upload_date" type="date" value="${v('source_upload_date')}"></label>
    </div>`}`;
}

// Re-fetches public data after an admin change so the rest of the site is up to date.
async function afterAdminChange(msgEl, msg) {
  if (msgEl) flash(msgEl, msg);
  try { await loadData(); } catch (e) {}
  setTimeout(pageAdmin, 600);
}

// --- Pending submissions ---
function adminSubmissions() {
  const body = document.getElementById('admin-body');
  const subs = state.admin.submissions;
  if (!subs.length) { body.innerHTML = '<p class="empty">No submissions waiting. 🎉</p>'; return; }
  body.innerHTML = subs.map(s => {
    const preview = { url: s.url, start_sec: '' };
    return `
    <article class="admin-card">
      <div class="admin-preview">
        ${isPlayable(preview) ? `<div class="player small"><iframe src="${esc(embedUrl(preview))}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>` : '<p class="meta">No preview – link only</p>'}
        <p class="meta small"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a></p>
        <p class="meta small">${esc(s.submission_id)} · ${esc(s.submitted_at)}${s.submitter_name ? ' · from ' + esc(s.submitter_name) : ''}</p>
        ${s.duplicate_of ? `<p class="warn-text">Possible duplicate of ${esc(s.duplicate_of)}</p>` : ''}
        ${s.note ? `<p class="desc">“${esc(s.note)}”</p>` : ''}
      </div>
      <form class="stack-form" data-sub="${esc(s.submission_id)}">
        ${clipFields({ title: s.suggested_title, category: s.suggested_category, tags: s.suggested_tags }, { noUrl: true, noStatus: true })}
        <div class="btn-row"><button class="btn" name="do" value="approve">Approve</button><button class="btn ghost" name="do" value="reject" formnovalidate>Reject</button></div>
        <div class="result"></div>
      </form>
    </article>`; }).join('');
  body.querySelectorAll('form[data-sub]').forEach(form => form.addEventListener('submit', async e => {
    e.preventDefault();
    const out = form.querySelector('.result');
    const action = e.submitter && e.submitter.value === 'reject' ? 'rejectSubmission' : 'approveSubmission';
    out.innerHTML = '<p class="loading">Saving… (looking up the video can take a few seconds)</p>';
    try {
      await post(action, { submission_id: form.dataset.sub, fields: Object.fromEntries(new FormData(form)) });
      afterAdminChange(out, action === 'approveSubmission' ? 'Approved and added.' : 'Rejected.');
    } catch (err) { flash(out, err.message, true); }
  }));
}

// --- Broken-link reports ---
function adminBroken() {
  const body = document.getElementById('admin-body');
  const list = state.admin.broken;
  if (!list.length) { body.innerHTML = '<p class="empty">No broken-link reports. 🎉</p>'; return; }
  body.innerHTML = `<table class="admin-table">
    <thead><tr><th>Clip</th><th>Old link</th><th>Suggested link</th><th>Note</th><th>Reported</th><th></th></tr></thead>
    <tbody>${list.map(b => `<tr>
      <td><a href="#" data-edit="${esc(b.clip_id)}">${esc(b.clip_title || b.clip_id)}</a></td>
      <td><a href="${esc(b.original_url)}" target="_blank" rel="noopener">open ↗</a></td>
      <td>${b.suggested_url ? `<a href="${esc(b.suggested_url)}" target="_blank" rel="noopener">${esc(b.suggested_url)}</a>` : '–'}</td>
      <td>${esc(b.note)}</td><td>${esc(b.reported_at)}</td>
      <td class="btn-col">
        ${b.suggested_url ? `<button class="btn small" data-fix="use_suggested" data-rep="${esc(b.report_id)}">Use suggested link</button>` : ''}
        <button class="btn small ghost" data-fix="fixed" data-rep="${esc(b.report_id)}">Mark fixed</button>
        <button class="btn small ghost" data-fix="dismiss" data-rep="${esc(b.report_id)}">Dismiss</button>
      </td></tr>`).join('')}</tbody></table><div id="broken-result"></div>`;
  body.querySelectorAll('[data-fix]').forEach(btn => btn.addEventListener('click', async () => {
    const out = document.getElementById('broken-result');
    btn.disabled = true;
    try { await post('resolveBroken', { report_id: btn.dataset.rep, how: btn.dataset.fix }); afterAdminChange(out, 'Done.'); }
    catch (err) { flash(out, err.message, true); btn.disabled = false; }
  }));
}

// --- Every clip, any status, with search + Edit / Remove / Restore / Re-check ---
function adminClips() {
  const body = document.getElementById('admin-body');
  body.innerHTML = `
    <div class="inline-form"><input id="admin-filter" type="search" placeholder="Filter by title, tag, id, status…"></div>
    <table class="admin-table"><thead><tr><th>ID</th><th>Title</th><th>Category</th><th>Status</th><th>Link</th><th></th></tr></thead><tbody id="admin-rows"></tbody></table>
    <div id="clips-result"></div>`;
  const draw = q => {
    q = norm(q);
    document.getElementById('admin-rows').innerHTML = sortNewest(state.admin.clips)
      .filter(c => !q || norm([c.id, c.title, c.tags, c.status, c.category, c.film_or_source].join(' ')).includes(q))
      .map(c => `<tr class="${c.status === 'removed' ? 'dim' : ''}">
        <td>${esc(c.id)}</td><td>${esc(c.title)}</td><td>${esc(c.category)}</td><td>${esc(c.status)}</td>
        <td>${esc(c.link_status || '')} <a href="${esc(c.url)}" target="_blank" rel="noopener">↗</a></td>
        <td class="btn-col">
          <button class="btn small ghost" data-edit="${esc(c.id)}">Edit</button>
          <button class="btn small ghost" data-recheck="${esc(c.id)}" title="Look up title, thumbnail, upload date and whether it still works">Re-check</button>
          ${c.status === 'removed'
            ? `<button class="btn small ghost" data-restore="${esc(c.id)}">Restore</button>`
            : `<button class="btn small danger" data-remove="${esc(c.id)}">Remove</button>`}
        </td></tr>`).join('');
  };
  draw('');
  document.getElementById('admin-filter').addEventListener('input', e => draw(e.target.value));
  body.addEventListener('click', async e => {
    const out = document.getElementById('clips-result');
    const t = e.target;
    try {
      if (t.dataset.remove && confirm('Remove this clip from the site? (It stays in the Sheet with status "removed".)')) {
        await post('removeClip', { id: t.dataset.remove }); afterAdminChange(out, 'Removed.');
      } else if (t.dataset.restore) {
        await post('saveClip', { id: t.dataset.restore, fields: { status: 'approved' } }); afterAdminChange(out, 'Restored.');
      } else if (t.dataset.recheck) {
        t.disabled = true; t.textContent = 'Checking…';
        await post('refreshClip', { id: t.dataset.recheck }); afterAdminChange(out, 'Re-checked.');
      }
    } catch (err) { flash(out, err.message, true); }
  });
}

// --- Add a clip directly (skips the submission queue) ---
function adminAdd() {
  const body = document.getElementById('admin-body');
  body.innerHTML = `<form id="add-form" class="stack-form">${clipFields({ status: 'approved' })}
    <label class="check"><input type="checkbox" name="allowDuplicate"> Add even if it's a duplicate</label>
    <button class="btn">Add clip</button><div id="add-result"></div></form>`;
  document.getElementById('add-form').addEventListener('submit', async e => {
    e.preventDefault();
    const out = document.getElementById('add-result');
    const fields = Object.fromEntries(new FormData(e.target));
    const allowDuplicate = !!fields.allowDuplicate; delete fields.allowDuplicate;
    out.innerHTML = '<p class="loading">Adding… (looking up the video)</p>';
    try { const r = await post('saveClip', { fields, allowDuplicate }); e.target.reset(); afterAdminChange(out, 'Added as ' + r.id + '.'); }
    catch (err) { flash(out, err.message, true); }
  });
}

// --- Tags: change which filter group a tag sits in ---
function adminTags() {
  const body = document.getElementById('admin-body');
  const counts = tagCounts(state.admin.clips.filter(c => c.status !== 'removed'));
  const list = state.admin.tags.slice().sort((a, b) => a.tag.localeCompare(b.tag));
  body.innerHTML = `
    <p class="hint">Tags are created automatically when you use them on a clip. Here you choose which filter group each one appears under on the Browse page. To rename or merge tags, use Find &amp; Replace on the Sheet's Clips tab.</p>
    <div class="inline-form"><input id="tag-admin-filter" type="search" placeholder="Find a tag…"></div>
    <table class="admin-table"><thead><tr><th>Tag</th><th>Used on</th><th>Group</th></tr></thead><tbody>
    ${list.map(t => `<tr data-tagrow="${esc(t.tag)}"><td>${esc(t.tag)}</td><td>${counts[t.tag] || 0}</td>
      <td><select data-tag="${esc(t.tag)}">${CFG.TAG_GROUPS.map(g => `<option ${g === t.group ? 'selected' : ''}>${g}</option>`).join('')}</select></td></tr>`).join('')}
    </tbody></table><div id="tags-result"></div>`;
  document.getElementById('tag-admin-filter').addEventListener('input', e => {
    const q = norm(e.target.value);
    body.querySelectorAll('[data-tagrow]').forEach(r => r.hidden = q && !r.dataset.tagrow.includes(q));
  });
  body.querySelectorAll('select[data-tag]').forEach(sel => sel.addEventListener('change', async () => {
    const out = document.getElementById('tags-result');
    try { await post('saveTag', { tag: sel.dataset.tag, group: sel.value }); flash(out, `“${sel.dataset.tag}” moved to ${sel.value}.`); loadData(); }
    catch (err) { flash(out, err.message, true); }
  }));
}

// --- Edit pop-up (opened from any "Edit" button) ---
function openEdit(id) {
  const c = findClip(id);
  if (!c) return;
  document.getElementById('modal-content').innerHTML = `
    <div class="clip-info"><h2>Edit ${esc(c.id)}</h2>
      <form id="edit-form" class="stack-form">${clipFields(c)}<button class="btn">Save</button><div id="edit-result"></div></form></div>`;
  document.getElementById('modal').hidden = false;
  document.body.classList.add('noscroll');
  document.getElementById('edit-form').addEventListener('submit', async e => {
    e.preventDefault();
    const out = document.getElementById('edit-result');
    try {
      await post('saveClip', { id: c.id, fields: Object.fromEntries(new FormData(e.target)) });
      flash(out, 'Saved.');
      await loadData();
      setTimeout(() => { closeModal(); route(); }, 500);
    } catch (err) { flash(out, err.message, true); }
  });
}


/* ========== 9. START-UP ========== */
// One click listener for the whole page: cards open the player, data-edit opens the editor,
// anything with data-close closes the pop-up.
document.addEventListener('click', e => {
  const moreBtn = e.target.closest('[data-more]');
  if (moreBtn) return loadMore(moreBtn);
  const editBtn = e.target.closest('[data-edit]');
  if (editBtn) { e.preventDefault(); return openEdit(editBtn.dataset.edit); }
  if (e.target.closest('[data-close]')) return closeModal();
  const opener = e.target.closest('[data-clip]');
  if (opener && !e.target.closest('a.chip')) openClip(opener.dataset.clip);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
  if (e.key === 'Enter' && e.target.matches('.card')) openClip(e.target.dataset.clip);
});
document.getElementById('quicksearch').addEventListener('submit', e => {
  e.preventDefault();
  const q = document.getElementById('quicksearch-input').value.trim();
  // If you typed an existing clip code (e.g. "42" or "c0042"), open that clip straight away.
  const code = codeFromText(q);
  if (code && state.clips.some(c => c.id === code)) { location.hash = '#/clip/' + code; return; }
  location.hash = '#/search' + (q ? '?q=' + encodeURIComponent(q) : '');
});
document.getElementById('menu-toggle').addEventListener('click', () => document.getElementById('menu').classList.toggle('open'));
window.addEventListener('hashchange', route);

(async function start() {
  document.getElementById('demo-banner').hidden = !DEMO;
  try {
    await loadData();
  } catch (err) {
    $app.innerHTML = `<p class="msg-error">Couldn't load clips: ${esc(err.message)}</p>
      <p class="hint">${DEMO ? 'Demo mode needs the site to be opened from a web address (e.g. GitHub Pages), not by double-clicking index.html.' : 'Check SCRIPT_URL in js/config.js and that the Apps Script is deployed with access "Anyone".'}</p>`;
    return;
  }
  route();
})();
