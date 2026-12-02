/****************************************************************************************
 * AnimRef – Google Apps Script backend  (file name in the Apps Script editor: Code.gs)
 * ----------------------------------------------------------------------------------
 * WHAT THIS FILE IS
 *   The "middleman" between your website and your Google Sheet. The website never touches
 *   the Sheet directly – it sends a request here, this script reads/writes the Sheet, and
 *   sends back an answer. It also keeps the admin password secret.
 *
 * WHERE IT LIVES
 *   Inside your Google Sheet: Extensions > Apps Script. Paste this whole file in.
 *
 * HARDCODED THINGS YOU MAY NEED TO KNOW ABOUT
 *   - Tab names: "Clips", "Submissions", "BrokenLinks", "Tags"   (see SHEETS below)
 *   - Column names: row 1 of each tab. The script finds columns BY NAME, so you may
 *     reorder or add columns in the Sheet, but don't rename the existing headers.
 *   - Secret settings (NOT in this code – set in Project Settings > Script Properties):
 *       ADMIN_PASSWORD   – the admin login password (required)
 *       YOUTUBE_API_KEY  – optional; lets the script fetch YouTube upload dates
 ****************************************************************************************/


/* ============================== 1. SETTINGS ============================== */
// Names of the tabs in the Sheet. Change the text on the right only if you rename a tab.
var SHEETS = { clips: 'Clips', subs: 'Submissions', broken: 'BrokenLinks', tags: 'Tags' };

// The category list. Must match the website's list in config.js.
var CATEGORIES = ['Acting', 'Body Mechanics & Mocap', 'Dialogue & Lip Sync', 'Creature & Animal', 'Animated Reference'];

var MAX_URLS_PER_SUBMISSION = 10;   // how many links one person can submit at once
var PUBLIC_POSTS_PER_10_MIN = 40;   // spam brake: total public submissions/reports allowed per 10 minutes
var ADMIN_LOGIN_HOURS = 6;          // how long an admin stays logged in
var LIST_CACHE_SECONDS = 60;        // site data is cached this long; hand-edits to the Sheet show up within ~1 min

// Columns that must stay as plain text (stops Sheets turning long numbers/ids into maths).
var TEXT_COLUMNS = ['id', 'video_id', 'submission_id', 'report_id', 'clip_id', 'tags', 'suggested_tags'];


/* ============================== 2. ENTRY POINTS ============================== */
// doGet runs when the website asks for data with a normal web address (GET request).
// Only one thing is public this way: the list of approved clips.
function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'list';
    if (action === 'list') return jsonOut(getPublicData());
    return jsonOut({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err.message || err) });
  }
}

// doPost runs when the website SENDS something (a submission, a report, an admin edit).
// The website sends JSON like {"action":"submit", ...}. We look at "action" and hand it
// to the right function below.
function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var publicActions = { submit: submitClips, reportBroken: reportBroken, login: login };
    var adminActions = {
      adminData: adminData, approveSubmission: approveSubmission, rejectSubmission: rejectSubmission,
      saveClip: saveClip, removeClip: removeClip, resolveBroken: resolveBroken, saveTag: saveTag,
      refreshClip: refreshClip, logout: logout
    };
    if (publicActions[body.action]) return jsonOut(publicActions[body.action](body));
    if (adminActions[body.action]) {
      requireAdmin(body.token);                       // stops here if not logged in
      return jsonOut(adminActions[body.action](body));
    }
    return jsonOut({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err.message || err) });
  }
}

// Turns a JavaScript object into a JSON reply the website can read.
function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}


/* ============================== 3. PUBLIC ACTIONS ============================== */
// Returns approved clips + tag list. Cached for LIST_CACHE_SECONDS to keep the site fast.
function getPublicData() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('publicData');
  if (hit) return JSON.parse(hit);

  fillMissingClipInfo();   // gives ids/platforms to rows you typed in by hand
  var clips = readTable(SHEETS.clips).rows
    .filter(function (r) { return String(r.status).toLowerCase() === 'approved'; })
    .map(publicClip);
  var data = { ok: true, clips: clips, tags: readTags(), categories: CATEGORIES };
  try { cache.put('publicData', JSON.stringify(data), LIST_CACHE_SECONDS); } catch (e) { /* too big to cache – fine */ }
  return data;
}

// Viewer submission: one or more links. Each goes to the Submissions tab as "pending".
function submitClips(body) {
  if (body.website) return { ok: true, results: [] };   // honeypot: real people never fill this hidden box
  spamBrake();
  var urls = (body.urls || []).map(function (u) { return String(u).trim(); }).filter(String);
  if (!urls.length) throw new Error('Please add at least one link.');
  if (urls.length > MAX_URLS_PER_SUBMISSION) throw new Error('Please send ' + MAX_URLS_PER_SUBMISSION + ' links or fewer at a time.');

  return withLock(function () {
    var clips = readTable(SHEETS.clips), subs = readTable(SHEETS.subs);
    var results = [];
    urls.forEach(function (url) {
      if (!/^https?:\/\/\S+\.\S+/i.test(url)) { results.push({ url: url, ok: false, message: 'Not a valid link' }); return; }
      var p = parseUrl(url);
      var dupe = findDuplicate(p, url, clips.rows, 'id') ||
                 findDuplicate(p, url, subs.rows.filter(function (s) { return s.status === 'pending'; }), 'submission_id');
      appendRow(subs, {
        submission_id: nextId(subs.rows, 'submission_id', 's'),
        submitted_at: today(), url: url, platform: p.platform, video_id: p.videoId,
        suggested_title: clean(body.title, 200), suggested_category: clean(body.category, 60),
        suggested_tags: normaliseTags(body.tags), note: clean(body.note, 1000),
        submitter_name: clean(body.name, 80), duplicate_of: dupe || '', status: 'pending', reviewed_at: ''
      });
      subs = readTable(SHEETS.subs);   // re-read so ids stay unique within one batch
      results.push({ url: url, ok: true, message: dupe ? 'Sent (looks like a duplicate of ' + dupe + ')' : 'Sent for review' });
    });
    return { ok: true, results: results };
  });
}

// "Report broken link" button under a video.
function reportBroken(body) {
  if (body.website) return { ok: true };
  spamBrake();
  return withLock(function () {
    var clips = readTable(SHEETS.clips);
    var clip = findBy(clips.rows, 'id', body.clip_id);
    if (!clip) throw new Error('Clip not found');
    var broken = readTable(SHEETS.broken);
    var suggested = String(body.suggested_url || '').trim();
    if (suggested && !/^https?:\/\/\S+\.\S+/i.test(suggested)) throw new Error('The updated link does not look valid.');
    appendRow(broken, {
      report_id: nextId(broken.rows, 'report_id', 'b'), reported_at: today(), clip_id: clip.id,
      clip_title: clip.title, original_url: clip.url, suggested_url: suggested,
      note: clean(body.note, 500), status: 'open', resolved_at: ''
    });
    setCell(clips, clip, 'link_status', 'reported');
    clearListCache();
    return { ok: true };
  });
}


/* ============================== 4. ADMIN LOGIN ============================== */
// Checks the password (stored in Script Properties, never in the website code) and
// hands back a random "token" the website keeps while you're logged in.
function login(body) {
  spamBrake();
  var real = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!real) throw new Error('ADMIN_PASSWORD has not been set in Script Properties yet.');
  if (String(body.password || '') !== real) {
    Utilities.sleep(1500);                      // slows down password guessing
    throw new Error('Wrong password');
  }
  var token = Utilities.getUuid();
  CacheService.getScriptCache().put('tok_' + token, '1', ADMIN_LOGIN_HOURS * 3600);
  return { ok: true, token: token };
}

function logout(body) {
  CacheService.getScriptCache().remove('tok_' + body.token);
  return { ok: true };
}

function requireAdmin(token) {
  if (!token || !CacheService.getScriptCache().get('tok_' + token)) throw new Error('Please log in again');
}


/* ============================== 5. ADMIN ACTIONS ============================== */
// Everything the admin page needs: all clips (any status), pending submissions, open reports.
function adminData() {
  fillMissingClipInfo();
  var clips = readTable(SHEETS.clips).rows.map(publicClip);
  var subs = readTable(SHEETS.subs).rows.filter(function (s) { return s.status === 'pending'; }).map(strip);
  var broken = readTable(SHEETS.broken).rows.filter(function (b) { return b.status === 'open'; }).map(strip);
  return { ok: true, clips: clips, submissions: subs, broken: broken, tags: readTags(), categories: CATEGORIES };
}

// Approve a submission: copies it into Clips (with the fields you filled in on the admin page).
function approveSubmission(body) {
  return withLock(function () {
    var subs = readTable(SHEETS.subs);
    var sub = findBy(subs.rows, 'submission_id', body.submission_id);
    if (!sub) throw new Error('Submission not found');
    var f = body.fields || {};
    var clips = readTable(SHEETS.clips);
    var info = lookupVideo(sub.url);
    var clip = {
      id: nextId(clips.rows, 'id', 'c'), status: 'approved',
      title: clean(f.title, 200) || info.title || sub.suggested_title || sub.url,
      url: sub.url, platform: info.platform, video_id: info.videoId, embeddable: info.embeddable,
      category: f.category || sub.suggested_category || '', tags: normaliseTags(f.tags || sub.suggested_tags),
      film_or_source: clean(f.film_or_source, 200), move_name: clean(f.move_name, 120),
      creator: clean(f.creator, 200) || info.creator || '', description: clean(f.description, 2000),
      start_sec: toNumberOrBlank(f.start_sec), end_sec: toNumberOrBlank(f.end_sec),
      orientation: info.orientation, thumbnail_url: info.thumbnail || '', source_upload_date: info.uploadDate || '',
      date_added: today(), added_by: sub.submitter_name ? 'submitted by ' + sub.submitter_name : 'submission',
      link_status: info.linkOk === false ? 'broken' : 'ok', last_checked: today(), notes: sub.note || ''
    };
    appendRow(clips, clip);
    addNewTags(clip.tags);
    setCell(subs, sub, 'status', 'approved');
    setCell(subs, sub, 'reviewed_at', today());
    clearListCache();
    return { ok: true, clip: clip };
  });
}

function rejectSubmission(body) {
  return withLock(function () {
    var subs = readTable(SHEETS.subs);
    var sub = findBy(subs.rows, 'submission_id', body.submission_id);
    if (!sub) throw new Error('Submission not found');
    setCell(subs, sub, 'status', 'rejected');
    setCell(subs, sub, 'reviewed_at', today());
    return { ok: true };
  });
}

// Add a new clip (no id given) or update an existing one (id given) – used by the admin
// "Edit" and "Add clip" forms. Only the fields listed in EDITABLE can be changed this way.
function saveClip(body) {
  var EDITABLE = ['status', 'title', 'url', 'embeddable', 'category', 'tags', 'film_or_source', 'move_name',
                  'creator', 'description', 'start_sec', 'end_sec', 'orientation', 'source_upload_date', 'notes'];
  return withLock(function () {
    var clips = readTable(SHEETS.clips);
    var f = body.fields || {};
    if (f.tags !== undefined) f.tags = normaliseTags(f.tags);
    if (f.start_sec !== undefined) f.start_sec = toNumberOrBlank(f.start_sec);
    if (f.end_sec !== undefined) f.end_sec = toNumberOrBlank(f.end_sec);

    if (body.id) {                                            // ---- update ----
      var clip = findBy(clips.rows, 'id', body.id);
      if (!clip) throw new Error('Clip not found');
      var urlChanged = f.url && f.url !== clip.url;
      EDITABLE.forEach(function (k) { if (f[k] !== undefined) setCell(clips, clip, k, f[k]); });
      if (urlChanged) refreshRow(clips, findBy(readTable(SHEETS.clips).rows, 'id', body.id));
      addNewTags(f.tags);
      clearListCache();
      return { ok: true };
    }
    if (!f.url) throw new Error('A link is required');        // ---- add new ----
    var p = parseUrl(f.url);
    var dupe = findDuplicate(p, f.url, clips.rows, 'id');
    if (dupe && !body.allowDuplicate) throw new Error('This link is already in the database as ' + dupe);
    var info = lookupVideo(f.url);
    var row = {
      id: nextId(clips.rows, 'id', 'c'), status: f.status || 'approved', platform: info.platform,
      video_id: info.videoId, thumbnail_url: info.thumbnail || '', date_added: today(),
      added_by: 'admin', link_status: info.linkOk === false ? 'broken' : 'ok', last_checked: today()
    };
    EDITABLE.forEach(function (k) { if (f[k] !== undefined && f[k] !== '') row[k] = f[k]; });
    row.title = row.title || info.title || f.url;
    row.creator = row.creator || info.creator || '';
    row.embeddable = row.embeddable || info.embeddable;
    row.orientation = row.orientation || info.orientation;
    row.source_upload_date = row.source_upload_date || info.uploadDate || '';
    appendRow(clips, row);
    addNewTags(row.tags);
    clearListCache();
    return { ok: true, id: row.id };
  });
}

// "Delete" = soft delete. Sets status to "removed": hidden from the site, kept in the Sheet
// for your records. To delete for real, delete the row in the Sheet yourself.
function removeClip(body) {
  return withLock(function () {
    var clips = readTable(SHEETS.clips);
    var clip = findBy(clips.rows, 'id', body.id);
    if (!clip) throw new Error('Clip not found');
    setCell(clips, clip, 'status', 'removed');
    clearListCache();
    return { ok: true };
  });
}

// Deal with a broken-link report. how = "use_suggested" | "fixed" | "dismiss"
function resolveBroken(body) {
  return withLock(function () {
    var broken = readTable(SHEETS.broken);
    var rep = findBy(broken.rows, 'report_id', body.report_id);
    if (!rep) throw new Error('Report not found');
    var clips = readTable(SHEETS.clips);
    var clip = findBy(clips.rows, 'id', rep.clip_id);
    if (clip && body.how === 'use_suggested') {
      if (!rep.suggested_url) throw new Error('This report has no suggested link');
      setCell(clips, clip, 'notes', ((clip.notes ? clip.notes + ' | ' : '') + 'old link: ' + clip.url));
      setCell(clips, clip, 'url', rep.suggested_url);
      refreshRow(clips, findBy(readTable(SHEETS.clips).rows, 'id', clip.id));
    } else if (clip && body.how === 'fixed') {
      setCell(clips, clip, 'link_status', 'ok');
    } else if (clip && body.how === 'dismiss') {
      // only clear the warning if no other report for this clip is still open
      var others = broken.rows.filter(function (b) { return b.clip_id === clip.id && b.status === 'open' && b.report_id !== rep.report_id; });
      if (!others.length && clip.link_status === 'reported') setCell(clips, clip, 'link_status', 'ok');
    }
    setCell(broken, rep, 'status', body.how === 'dismiss' ? 'dismissed' : 'fixed');
    setCell(broken, rep, 'resolved_at', today());
    clearListCache();
    return { ok: true };
  });
}

// Add or update one tag's group on the Tags tab.
function saveTag(body) {
  return withLock(function () {
    var tag = String(body.tag || '').trim().toLowerCase();
    if (!tag) throw new Error('Tag is empty');
    var tags = readTable(SHEETS.tags);
    var row = findBy(tags.rows, 'tag', tag);
    if (row) setCell(tags, row, 'group', body.group || 'Other');
    else appendRow(tags, { tag: tag, group: body.group || 'Other', notes: '' });
    clearListCache();
    return { ok: true };
  });
}

// Re-fetch title/thumbnail/upload date/embeddable for one clip.
function refreshClip(body) {
  return withLock(function () {
    var clips = readTable(SHEETS.clips);
    var clip = findBy(clips.rows, 'id', body.id);
    if (!clip) throw new Error('Clip not found');
    var info = refreshRow(clips, clip);
    clearListCache();
    return { ok: true, info: info };
  });
}


/* ============================== 6. VIDEO LOOKUPS ============================== */
// Works out the platform and video id from a link. The same rules are copied in app.js
// (website) – if you change one, change the other.
function parseUrl(url) {
  url = String(url || '');
  var m;
  if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/))) return { platform: 'youtube', videoId: m[1] };
  if ((m = url.match(/vimeo\.com\/(?:video\/|channels\/[\w-]+\/)?(\d+)/))) return { platform: 'vimeo', videoId: m[1] };
  if ((m = url.match(/tiktok\.com\/@[^\/]+\/video\/(\d+)/))) return { platform: 'tiktok', videoId: m[1] };
  if ((m = url.match(/instagram\.com\/(?:p|reel|reels|tv)\/([\w-]+)/))) return { platform: 'instagram', videoId: m[1] };
  return { platform: 'other', videoId: '' };
}

// Asks the video site about a link ("oEmbed" = a free public lookup most video sites offer).
// Returns: title, creator, thumbnail, uploadDate, embeddable ('yes'/'no'), linkOk (false = broken).
// HARDCODED LINKS: the four lookup addresses below belong to YouTube, Vimeo, TikTok and Meta.
function lookupVideo(url) {
  var p = parseUrl(url);
  var info = { platform: p.platform, videoId: p.videoId, embeddable: 'yes', linkOk: true,
               orientation: (/\/shorts\//.test(url) || p.platform === 'tiktok' || /\/reels?\//.test(url)) ? 'portrait' : 'landscape' };
  if (p.platform === 'other' || /youtube\.com\/playlist/.test(url)) { info.embeddable = 'no'; return info; }

  var endpoints = {
    youtube: 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + p.videoId),
    vimeo: 'https://vimeo.com/api/oembed.json?url=' + encodeURIComponent('https://vimeo.com/' + p.videoId),
    tiktok: 'https://www.tiktok.com/oembed?url=' + encodeURIComponent(url),
    instagram: 'https://graph.facebook.com/v25.0/instagram_oembed?url=' + encodeURIComponent(url)
  };
  var res = UrlFetchApp.fetch(endpoints[p.platform], { muteHttpExceptions: true });
  var code = res.getResponseCode();
  if (code === 200) {
    var d = {};
    try { d = JSON.parse(res.getContentText()); } catch (e) {}
    info.title = d.title || '';
    info.creator = d.author_name || '';
    info.thumbnail = d.thumbnail_url || (p.platform === 'youtube' ? 'https://i.ytimg.com/vi/' + p.videoId + '/hqdefault.jpg' : '');
    if (d.upload_date) info.uploadDate = String(d.upload_date).slice(0, 10);         // Vimeo gives this
  } else if (code === 401 || code === 403) {
    info.embeddable = 'no';            // video exists but its owner blocked playing it on other sites
    if (p.platform === 'youtube') info.thumbnail = 'https://i.ytimg.com/vi/' + p.videoId + '/hqdefault.jpg';
  } else if (code === 404 || code === 400) {
    info.linkOk = false;               // gone, private or wrong link
  }                                    // any other code: site hiccup – change nothing

  // Optional: YouTube upload date + a second embeddable check, if you added YOUTUBE_API_KEY.
  var key = PropertiesService.getScriptProperties().getProperty('YOUTUBE_API_KEY');
  if (p.platform === 'youtube' && key && info.linkOk) {
    var r = UrlFetchApp.fetch('https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=' + p.videoId + '&key=' + key, { muteHttpExceptions: true });
    if (r.getResponseCode() === 200) {
      var item = (JSON.parse(r.getContentText()).items || [])[0];
      if (!item) info.linkOk = false;
      else {
        info.uploadDate = String(item.snippet.publishedAt || '').slice(0, 10);
        if (item.status && item.status.embeddable === false) info.embeddable = 'no';
      }
    }
  }
  return info;
}

// Writes fresh lookup info into one Clips row. Only fills title/creator/date if they're blank,
// so your own edits are never overwritten.
function refreshRow(table, clip) {
  var info = lookupVideo(clip.url);
  setCell(table, clip, 'platform', info.platform);
  setCell(table, clip, 'video_id', info.videoId);
  setCell(table, clip, 'embeddable', info.embeddable);
  setCell(table, clip, 'link_status', info.linkOk ? (clip.link_status === 'reported' ? 'reported' : 'ok') : 'broken');
  setCell(table, clip, 'last_checked', today());
  if (info.thumbnail) setCell(table, clip, 'thumbnail_url', info.thumbnail);
  if (!clip.title && info.title) setCell(table, clip, 'title', info.title);
  if (!clip.creator && info.creator) setCell(table, clip, 'creator', info.creator);
  if (!clip.source_upload_date && info.uploadDate) setCell(table, clip, 'source_upload_date', info.uploadDate);
  if (!clip.orientation) setCell(table, clip, 'orientation', info.orientation);
  return info;
}


/* ============================== 7. SHEET MENU (run from the Sheet) ============================== */
// Adds an "AnimRef" menu to the Google Sheet so you can run checks without opening code.
function onOpen() {
  SpreadsheetApp.getUi().createMenu('AnimRef')
    .addItem('Check all links & fill missing info', 'checkAllLinks')
    .addItem('Clear website cache (show my edits now)', 'clearListCache')
    .addToUi();
}

// Goes through every clip (not removed), asks each video site if it still exists,
// and fills in blank info. ~1 second per clip. Can also run weekly on a timer (see guide).
function checkAllLinks() {
  var clips = readTable(SHEETS.clips);
  var started = Date.now(), done = 0;
  for (var i = 0; i < clips.rows.length; i++) {
    var c = clips.rows[i];
    if (!c.url || c.status === 'removed') continue;
    if (Date.now() - started > 5 * 60 * 1000) break;      // Apps Script stops scripts at 6 minutes
    try { refreshRow(clips, c); done++; } catch (e) { /* skip this one */ }
  }
  clearListCache();
  try { SpreadsheetApp.getActive().toast('Checked ' + done + ' clips', 'AnimRef'); } catch (e) {}
}

function clearListCache() { CacheService.getScriptCache().remove('publicData'); }


/* ============================== 8. SHEET HELPERS ============================== */
// Reads a whole tab. Each row becomes an object like {id:'c0001', title:'...', _row: 2}
// (_row = the row number in the Sheet, used when writing back).
function readTable(name) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sheet) throw new Error('Missing tab "' + name + '" in the Sheet');
  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var tz = Session.getScriptTimeZone();
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var obj = { _row: r + 1 }, empty = true;
    for (var c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      var v = values[r][c];
      if (v instanceof Date) v = Utilities.formatDate(v, tz, 'yyyy-MM-dd');   // Sheets turns dates into Date objects
      if (v !== '' && v !== null) empty = false;
      obj[headers[c]] = (v === null || v === undefined) ? '' : v;
    }
    if (!empty) rows.push(obj);
  }
  return { sheet: sheet, headers: headers, rows: rows };
}

// Changes one cell, found by row object + column name.
function setCell(table, rowObj, colName, value) {
  var c = table.headers.indexOf(colName);
  if (c < 0) return;                              // column doesn't exist in this Sheet – skip quietly
  var cell = table.sheet.getRange(rowObj._row, c + 1);
  if (TEXT_COLUMNS.indexOf(colName) >= 0) cell.setNumberFormat('@');
  cell.setValue(value === undefined ? '' : value);
  rowObj[colName] = value;
}

// Adds a new row at the bottom, putting each value under the matching header.
function appendRow(table, obj) {
  var row = table.headers.map(function (h) { return obj[h] === undefined ? '' : obj[h]; });
  var rowNum = table.sheet.getLastRow() + 1;
  table.headers.forEach(function (h, i) {
    if (TEXT_COLUMNS.indexOf(h) >= 0) table.sheet.getRange(rowNum, i + 1).setNumberFormat('@');
  });
  table.sheet.getRange(rowNum, 1, 1, row.length).setValues([row]);
  obj._row = rowNum;
  table.rows.push(obj);
}

// For rows you typed straight into the Sheet: gives them an id, platform, video id,
// thumbnail, orientation and date_added so the website can use them.
function fillMissingClipInfo() {
  var clips = readTable(SHEETS.clips);
  var needs = clips.rows.filter(function (r) { return r.url && (!r.id || !r.platform || !r.date_added); });
  if (!needs.length) return;
  withLock(function () {
    needs.forEach(function (r) {
      var p = parseUrl(r.url);
      if (!r.id) setCell(clips, r, 'id', nextId(clips.rows, 'id', 'c'));
      if (!r.platform) setCell(clips, r, 'platform', p.platform);
      if (!r.video_id) setCell(clips, r, 'video_id', p.videoId);
      if (!r.thumbnail_url && p.platform === 'youtube') setCell(clips, r, 'thumbnail_url', 'https://i.ytimg.com/vi/' + p.videoId + '/hqdefault.jpg');
      if (!r.orientation) setCell(clips, r, 'orientation', (/\/shorts\//.test(r.url) || p.platform === 'tiktok') ? 'portrait' : 'landscape');
      if (!r.date_added) setCell(clips, r, 'date_added', today());
      if (!r.status) setCell(clips, r, 'status', 'approved');
      if (!r.embeddable && p.platform === 'other') setCell(clips, r, 'embeddable', 'no');
    });
  });
}

function readTags() {
  return readTable(SHEETS.tags).rows.map(function (t) {
    return { tag: String(t.tag).trim().toLowerCase(), group: t.group || 'Other' };
  }).filter(function (t) { return t.tag; });
}

// Any tag used on a clip that isn't on the Tags tab yet gets added (group "Other").
function addNewTags(tagString) {
  if (!tagString) return;
  var tags = readTable(SHEETS.tags);
  var known = {};
  tags.rows.forEach(function (t) { known[String(t.tag).toLowerCase()] = true; });
  String(tagString).split(',').map(function (t) { return t.trim().toLowerCase(); }).forEach(function (t) {
    if (t && !known[t]) { appendRow(tags, { tag: t, group: 'Other', notes: 'added automatically' }); known[t] = true; }
  });
}


/* ============================== 9. SMALL UTILITIES ============================== */
function publicClip(r) { var o = strip(r); delete o.notes; delete o.added_by; return o; }
function strip(r) { var o = {}; for (var k in r) if (k !== '_row') o[k] = r[k]; return o; }
function findBy(rows, key, value) {
  for (var i = 0; i < rows.length; i++) if (String(rows[i][key]) === String(value)) return rows[i];
  return null;
}
// Same video = same platform + video id (catches youtu.be vs youtube.com links), else same url.
function findDuplicate(p, url, rows, idKey) {
  for (var i = 0; i < rows.length; i++) {
    var q = parseUrl(rows[i].url);
    if (p.videoId ? (q.platform === p.platform && q.videoId === p.videoId) : (String(rows[i].url).replace(/\/+$/, '') === url.replace(/\/+$/, ''))) return rows[i][idKey];
  }
  return null;
}
// Next id like c0059 / s0003 / b0012
function nextId(rows, key, prefix) {
  var max = 0;
  rows.forEach(function (r) { var n = parseInt(String(r[key]).replace(/\D/g, ''), 10); if (n > max) max = n; });
  var n = String(max + 1);
  while (n.length < 4) n = '0' + n;     // pad to at least 4 digits: c0059 (c10000 after 9,999)
  return prefix + n;
}
// Near-duplicate tags people are likely to type -> the word the Tags tab uses.
// Add pairs here if you notice two words splitting your searches (left = typed, right = kept).
var TAG_ALIASES = { 'anger': 'angry', 'fear': 'scared', 'afraid': 'scared', 'sneaking': 'sneaky',
                    'hesitation': 'hesitant', 'casual': 'relaxed', 'kicks': 'kick', 'jumps': 'jump',
                    'turns': 'turn', 'punches': 'punch', 'slowmo': 'slow motion', 'slow-mo': 'slow motion' };

// "Kick,  Slow Motion ,kicks" -> "kick, slow motion"   (lower-case, trimmed, aliases merged, no repeats)
function normaliseTags(s) {
  var seen = {}, out = [];
  String(s || '').split(',').forEach(function (t) {
    t = t.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40);
    t = TAG_ALIASES[t] || t;
    if (t && !seen[t]) { seen[t] = true; out.push(t); }
  });
  return out.join(', ');
}
function clean(s, max) { return String(s || '').trim().slice(0, max || 500); }
function toNumberOrBlank(v) { var n = parseFloat(v); return isNaN(n) ? '' : Math.max(0, n); }
function today() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

// Only one write at a time, so two people submitting together can't overwrite each other.
function withLock(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// Spam brake: counts public posts in a 10-minute window across the whole site.
function spamBrake() {
  var cache = CacheService.getScriptCache();
  var n = parseInt(cache.get('postCount') || '0', 10) + 1;
  if (n > PUBLIC_POSTS_PER_10_MIN) throw new Error('The site is getting a lot of submissions right now – please try again in a few minutes.');
  cache.put('postCount', String(n), 600);
}
