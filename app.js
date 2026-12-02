// AnimRef — reads the clip list (CSV), shows approved clips in a grid,
// and lets you filter by category, tag, or search text.

(function () {
  var config = window.ANIMREF_CONFIG || {};
  var allClips = [];
  var state = { category: "All", tag: null, query: "" };

  var grid = document.getElementById("grid");
  var statusEl = document.getElementById("status");
  var catBox = document.getElementById("categories");
  var tagBox = document.getElementById("tags");
  var search = document.getElementById("search");

  // ---------- Suggest button ----------
  if (config.SUGGEST_FORM_URL) {
    var s = document.getElementById("suggest-link");
    s.href = config.SUGGEST_FORM_URL;
    s.hidden = false;
  }

  // ---------- CSV reading (handles quotes and commas inside cells) ----------
  function parseCSV(text) {
    var rows = [], row = [], cell = "", inQuotes = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inQuotes) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') { inQuotes = false; }
        else { cell += c; }
      } else if (c === '"') { inQuotes = true; }
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else { cell += c; }
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }

    var headers = (rows.shift() || []).map(function (h) { return h.trim().toLowerCase(); });
    return rows
      .filter(function (r) { return r.join("").trim() !== ""; })
      .map(function (r) {
        var obj = {};
        headers.forEach(function (h, idx) { obj[h] = (r[idx] || "").trim(); });
        return obj;
      });
  }

  function splitTags(str) {
    return (str || "").split(/[,;]/).map(function (t) { return t.trim().toLowerCase(); }).filter(Boolean);
  }

  // ---------- Work out which platform a link is from ----------
  function getEmbed(url, start, end) {
    var m;
    start = parseInt(start, 10) || 0;
    end = parseInt(end, 10) || 0;
    if ((m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/))) {
      var isShort = url.indexOf("/shorts/") > -1;
      return { platform: "YouTube", tall: isShort,
        src: "https://www.youtube.com/embed/" + m[1] + "?autoplay=1&rel=0" +
          (start ? "&start=" + start : "") + (end ? "&end=" + end : ""),
        thumb: "https://img.youtube.com/vi/" + m[1] + "/hqdefault.jpg" };
    }
    if ((m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/))) {
      return { platform: "Vimeo", tall: false,
        src: "https://player.vimeo.com/video/" + m[1] + "?autoplay=1" + (start ? "#t=" + start + "s" : ""),
        thumb: "https://vumbnail.com/" + m[1] + ".jpg" };
    }
    if ((m = url.match(/instagram\.com\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)/))) {
      var kind = m[1] === "reels" ? "reel" : m[1];
      return { platform: "Instagram", tall: true,
        src: "https://www.instagram.com/" + kind + "/" + m[2] + "/embed", thumb: null };
    }
    if ((m = url.match(/tiktok\.com\/.*\/video\/(\d+)/))) {
      return { platform: "TikTok", tall: true,
        src: "https://www.tiktok.com/embed/v2/" + m[1], thumb: null };
    }
    return { platform: "Link", tall: false, src: null, thumb: null };
  }

  // ---------- Load ----------
  fetch(config.CLIPS_URL || "clips.csv", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
    .then(function (text) {
      allClips = parseCSV(text)
        // A clip shows if status = approved (Google Sheet) or approved = yes (old clips.csv)
        .filter(function (c) { return /^(yes|y|true|1|approved)$/i.test(c.status || c.approved || ""); })
        .filter(function (c) { return c.url; })
        .map(function (c) {
          c.actions = splitTags(c.tags || c.action_tags);
          c.feelings = splitTags(c.feeling_tags);
          c.embed = getEmbed(c.url, c.start_sec, c.end_sec);
          if (c.thumbnail_url) c.embed.thumb = c.thumbnail_url;
          if (c.orientation) c.embed.tall = /portrait/i.test(c.orientation);
          c.notesText = c.description || c.notes || "";
          c.searchText = [c.title, c.category, c.tags, c.action_tags, c.feeling_tags, c.move_name,
            c.description, c.notes, c.creator, c.film_or_source].join(" ").toLowerCase();
          return c;
        });
      buildCategoryChips();
      render();
    })
    .catch(function () {
      statusEl.textContent = "Couldn't load the clip list. Check CLIPS_URL in config.js.";
    });

  // ---------- Filters ----------
  function buildCategoryChips() {
    var cats = ["All"].concat(config.CATEGORIES || []);
    // Also show any category used in the sheet that isn't in config.js
    allClips.forEach(function (c) {
      var known = cats.some(function (k) { return k.toLowerCase() === (c.category || "").toLowerCase(); });
      if (c.category && !known) cats.push(c.category);
    });
    catBox.innerHTML = "";
    cats.forEach(function (cat) {
      var b = document.createElement("button");
      b.className = "chip" + (state.category === cat ? " active" : "");
      b.textContent = cat;
      b.onclick = function () { state.category = cat; state.tag = null; buildCategoryChips(); render(); };
      catBox.appendChild(b);
    });
  }

  function buildTagChips(clips) {
    var counts = {};
    clips.forEach(function (c) {
      c.actions.concat(c.feelings).forEach(function (t) { counts[t] = (counts[t] || 0) + 1; });
    });
    var top = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 24);
    tagBox.innerHTML = "";
    top.forEach(function (t) {
      var b = document.createElement("button");
      b.className = "chip" + (state.tag === t ? " active" : "");
      b.textContent = t;
      b.onclick = function () { state.tag = state.tag === t ? null : t; render(); };
      tagBox.appendChild(b);
    });
  }

  search.addEventListener("input", function () { state.query = search.value.trim().toLowerCase(); render(); });

  // ---------- Draw the grid ----------
  function render() {
    var inCategory = allClips.filter(function (c) {
      return state.category === "All" || (c.category || "").toLowerCase() === state.category.toLowerCase();
    });
    buildTagChips(inCategory);

    var words = state.query.split(/\s+/).filter(Boolean);
    var shown = inCategory.filter(function (c) {
      if (state.tag && c.actions.indexOf(state.tag) < 0 && c.feelings.indexOf(state.tag) < 0) return false;
      return words.every(function (w) { return c.searchText.indexOf(w) > -1; });
    });

    grid.innerHTML = "";
    if (!allClips.length) {
      statusEl.textContent = "No approved clips yet. Add rows to your clip list and set approved to yes.";
      return;
    }
    statusEl.textContent = shown.length ? shown.length + " clip" + (shown.length === 1 ? "" : "s") : "No clips match. Try another word.";
    shown.forEach(function (c) { grid.appendChild(makeCard(c)); });
  }

  function makeCard(c) {
    var card = document.createElement("article");
    card.className = "card";

    var thumb = document.createElement("div");
    thumb.className = "thumb" + (c.embed.tall ? " tall" : "");
    if (c.embed.thumb) {
      var img = document.createElement("img");
      img.loading = "lazy";
      img.src = c.embed.thumb;
      img.alt = "";
      thumb.appendChild(img);
    } else {
      var p = document.createElement("span");
      p.className = "platform";
      p.textContent = c.embed.platform;
      thumb.appendChild(p);
    }
    var play = document.createElement("div");
    play.className = "play";
    play.textContent = "▶";
    thumb.appendChild(play);

    var body = document.createElement("div");
    body.className = "card-body";
    var h = document.createElement("h3");
    h.textContent = c.title || "Untitled clip";
    var meta = document.createElement("p");
    meta.className = "meta";
    meta.textContent = [c.move_name, c.category, c.embed.platform].filter(Boolean).join(" · ");
    var tags = document.createElement("div");
    tags.className = "card-tags";
    c.actions.forEach(function (t) { tags.appendChild(tagEl(t, "")); });
    c.feelings.forEach(function (t) { tags.appendChild(tagEl(t, "feel")); });

    body.appendChild(h); body.appendChild(meta); body.appendChild(tags);
    card.appendChild(thumb); card.appendChild(body);
    card.onclick = function () { openModal(c); };
    return card;
  }

  function tagEl(text, cls) {
    var s = document.createElement("span");
    s.className = "tag " + cls;
    s.textContent = text;
    return s;
  }

  // ---------- Pop-up player ----------
  var modal = document.getElementById("modal");
  var player = document.getElementById("modal-player");

  function openModal(c) {
    if (!c.embed.src) { window.open(c.url, "_blank", "noopener"); return; }
    player.innerHTML = "";
    var f = document.createElement("iframe");
    f.src = c.embed.src;
    f.allow = "autoplay; fullscreen; picture-in-picture; encrypted-media";
    f.allowFullscreen = true;
    if (c.embed.tall) f.className = "tall";
    player.appendChild(f);
    document.getElementById("modal-title").textContent = c.title || "Untitled clip";
    document.getElementById("modal-meta").textContent =
      [c.category, c.film_or_source, c.creator ? "by " + c.creator : "",
        c.submitted_by ? "added by " + c.submitted_by : ""].filter(Boolean).join(" · ");
    document.getElementById("modal-notes").textContent = c.notesText;
    document.getElementById("modal-source").href = c.url;
    modal.hidden = false;
  }

  function closeModal() { modal.hidden = true; player.innerHTML = ""; }
  modal.addEventListener("click", function (e) { if (e.target.hasAttribute("data-close")) closeModal(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeModal(); });
})();
