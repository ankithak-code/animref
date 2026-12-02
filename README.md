# AnimRef – setup guide

AnimRef is a Pinterest-style library of animation reference clips. It never hosts video: it plays YouTube, Vimeo, TikTok and Instagram embeds, and lists everything else on a **Links** page.

It's built from three free pieces:

| Piece | What it does | Where it lives |
|---|---|---|
| **Google Sheet** | The database. Every clip, submission, broken-link report and tag. You can edit it by hand and export it any time. | Your Google Drive |
| **Apps Script** (`apps-script/Code.gs`) | The middleman. The website talks to it; it reads/writes the Sheet and checks the admin password. | Inside the Sheet (Extensions › Apps Script) |
| **Website** (`index.html`, `css/`, `js/`, `data/`) | What visitors see. | GitHub Pages |

Total time: about 30–45 minutes. You need a Google account and a (free) GitHub account.

---

## The files

```
animref/
├── index.html              the one HTML page (menu bar, pop-up player)
├── css/style.css           colours, fonts, layout (colours are at the top)
├── js/config.js            ← the ONLY file you edit to connect the Sheet
├── js/app.js               all website logic (pages, search, admin)
├── data/demo-clips.json    starter clips used ONLY in demo mode (before you connect the Sheet)
├── apps-script/Code.gs     the backend – pasted into Google Apps Script, not used by GitHub
└── README.md               this guide
AnimRef-database.xlsx       the starter database – imported into Google Sheets
```

### Hardcoded names, links and connections

| What | Where | Change it if… |
|---|---|---|
| `SCRIPT_URL` | `js/config.js` | You redeploy the Apps Script as a *new* deployment (new address) |
| Tab names `Clips`, `Submissions`, `BrokenLinks`, `Tags` | `Code.gs` → `SHEETS` | You rename a tab in the Sheet |
| Column headers (row 1 of every tab) | Looked up **by name** in `Code.gs` | Never rename them. Reordering or adding columns is fine |
| Clip code format (`c` + at least 4 digits) | `Code.gs` → `nextId()`; `js/app.js` → `codeFromText()` | Never, ideally. Codes are permanent: don't renumber or reuse them, or saved lists will point at the wrong clips |
| Category names | `Code.gs` → `CATEGORIES` **and** `js/config.js` → `CATEGORIES` | You add or rename a category (change both, plus the Sheet's drop-down) |
| Tag groups (Action / Feeling / Subject / Style / Other) | `js/config.js` → `TAG_GROUPS` | You want a new filter group |
| `ADMIN_PASSWORD`, `YOUTUBE_API_KEY` | Apps Script › Project Settings › Script Properties (**not** in any code file) | You change your password |
| Video-site lookup addresses (oEmbed) | `Code.gs` → `lookupVideo()` | A platform changes its API |
| Embed player addresses | `js/app.js` → `embedUrl()` | A platform changes its player address |
| File paths `css/style.css`, `js/config.js`, `js/app.js`, `data/demo-clips.json` | `index.html`, `js/config.js` | You move or rename these files |

---

## Step 1 – Create the database (Google Sheet)

1. Go to **sheets.google.com** and create a **Blank spreadsheet**. Name it `AnimRef database`.
2. **File › Import › Upload**, and choose `AnimRef-database.xlsx`.
3. Import location: **Replace spreadsheet**. Click **Import data**.
4. You should now have five tabs: **ReadMe, Clips, Submissions, BrokenLinks, Tags**. Clips has 258 rows; Tags has the full tag vocabulary (227 words in Action / Feeling / Subject / Style / Other groups).

> Don't rename the tabs or the row-1 headers. Hover over any header to see the reminder note.

## Step 2 – Add the backend (Apps Script)

1. In the Sheet: **Extensions › Apps Script**. A code editor opens in a new tab.
2. Delete the placeholder `function myFunction() {}` that's already there.
3. Open `apps-script/Code.gs` in a text editor (Notepad / TextEdit), copy **everything**, and paste it into the editor.
4. Click the 💾 **Save** icon. Name the project `AnimRef backend` if it asks.

## Step 3 – Set your admin password

1. In the Apps Script editor, click ⚙️ **Project Settings** (left sidebar).
2. Scroll to **Script Properties** › **Add script property**.
3. Property: `ADMIN_PASSWORD`. Value: a password you **don't use anywhere else**.
4. **Save script properties**.

*Optional:* a free YouTube Data API key lets the script fill in YouTube **upload dates** (used by Advanced Search). Set it up at console.cloud.google.com (create a project › enable "YouTube Data API v3" › Credentials › Create API key), then add a second property named `YOUTUBE_API_KEY`. Everything else works without it.

## Step 4 – Publish the backend as a web app

1. In the Apps Script editor: **Deploy › New deployment**.
2. Click the ⚙️ next to "Select type" › **Web app**.
3. Fill in:
   - Description: `AnimRef v1`
   - Execute as: **Me**
   - Who has access: **Anyone** (this lets the website talk to it; only the admin password unlocks edits)
4. Click **Deploy**, then **Authorize access** and pick your Google account.
5. Google will warn **"Google hasn't verified this app"**. That's normal for your own script. Click **Advanced › Go to AnimRef backend (unsafe) › Allow**.
6. Copy the **Web app URL** (it ends in `/exec`). Keep it handy for Step 6.
7. Quick test: paste that URL into a browser tab and add `?action=list` to the end. You should see text starting with `{"ok":true,"clips":[`.

**Fill in missing info (do this once):** go back to the Sheet and refresh the page. An **AnimRef** menu appears. Click **AnimRef › Check all links & fill missing info** (approve the permissions prompt the first time). It takes about a minute. It asks each video site whether the link still works, marks videos whose owners blocked embedding (they move to the Links page automatically), and fills in Vimeo/TikTok thumbnails and dates.

## Step 5 – Put the website on GitHub Pages

1. Sign up at **github.com** (free).
2. Click **+ › New repository**. Name it `animref`, set it to **Public** (free GitHub Pages needs a public repo; your Sheet stays private), tick **Add a README file**, then **Create repository**.
3. Click **Add file › Upload files**. Drag in the **contents** of the `animref` folder: `index.html` and the `css`, `js` and `data` folders. Keep the folder structure. You can leave out `apps-script` and this README (or include them; nothing in them is secret).
4. Click **Commit changes**.
5. Go to **Settings › Pages**. Under "Build and deployment": Source **Deploy from a branch**, Branch **main** / **(root)**, then **Save**.
6. Wait 1–2 minutes and refresh. The page shows your address: `https://YOUR-USERNAME.github.io/animref/`.

Open it. You'll see the site in **demo mode** (yellow banner) with the 258 starter clips. Demo mode is read-only.

## Step 6 – Connect the website to your Sheet

1. In your GitHub repository, open `js/config.js` and click the ✏️ pencil (Edit).
2. Paste your web-app URL between the quotes:
   ```js
   SCRIPT_URL: "https://script.google.com/macros/s/AKfy...your-id.../exec",
   ```
3. **Commit changes**. Wait about a minute, then refresh the site (hold Shift while clicking refresh).
4. The yellow banner disappears. The site now reads your live Sheet.

## Step 7 – Check it works

- [ ] Home shows clips and they play in the pop-up
- [ ] **Browse** › type `KICK` in "Find a tag" and it finds `kick`
- [ ] **Submit** a link, then **Admin** › log in › it's under Submissions › Approve › it appears on Home
- [ ] Open a clip › "Report broken link" › Admin › Broken links shows it
- [ ] Edit a description in the Sheet by hand › within about 1 minute it shows on the site (or use **AnimRef › Clear website cache**)

---

## Everyday use

| I want to… | Do this |
|---|---|
| Approve or reject submissions | Site › **Admin** › Submissions. Fill in category, tags and description, then Approve |
| Add a clip myself | Admin › **Add clip** (looks up title/thumbnail automatically). Or add a row in the Sheet: url, title, category, tags are enough; the script fills id/platform/date |
| Edit a description or tags | Admin › All clips › **Edit** (or the Edit button in the pop-up while logged in), or edit the Sheet directly |
| Delete a clip | Admin › **Remove**. This sets status to `removed`: hidden from the site but kept in the Sheet. **Restore** brings it back. To delete for good, delete the row in the Sheet |
| Fix a broken link | Admin › Broken links › **Use suggested link** (old link is saved in `notes`), or Edit the clip and paste a new link |
| Mark the useful moment of a long video | Edit › Start / End (seconds). Works on YouTube and Vimeo |
| Find a clip by its code | Every clip has a code: the `id` column in the Sheet (`c0042`). It's shown on each card and in the player (click it to copy). Type it in the top search box as `c0042`, `42` or `#42` to open that clip straight away. To pull up a list (say, references for one shot), paste several codes into **Advanced search › Clip codes**: `c0012, 45, #120` |
| Tag a clip well | Give it at least one **Action** word (what the body does: *kick, walk, turn*) and one **Feeling** word (mood or energy: *nervous, proud, explosive*). Pick from the **Tags** tab, which is the master vocabulary, so searches don't split across "angry"/"anger". Common near-duplicates are merged automatically (`TAG_ALIASES` in Code.gs) |
| Change which filter a tag sits under | Admin › **Tags**, or the `group` column on the Tags tab |
| Rename or merge a tag | In the Sheet: Clips tab › Edit › **Find and replace** |
| Export everything | Sheet › **File › Download** › Excel or CSV (one tab at a time for CSV) |
| Check every link weekly, automatically | Apps Script › ⏰ **Triggers › Add trigger** › function `checkAllLinks` › Time-driven › Week timer |

## If you change Code.gs later

The live backend **doesn't update when you save**. After any change: **Deploy › Manage deployments › ✏️ (edit) › Version: New version › Deploy**. The URL stays the same, so `config.js` doesn't need changing. (If you click *New deployment* instead, you get a new URL and must update `config.js`.)

## Troubleshooting

| Problem | Likely cause / fix |
|---|---|
| "Couldn't load clips" | `SCRIPT_URL` is wrong or missing `/exec`; or the deployment's access isn't **Anyone**. Re-check Step 4 |
| Demo mode shows nothing when opening `index.html` from your computer | Browsers block loading the demo file from a double-clicked page. Use the GitHub Pages address |
| A video shows "Video unavailable" or "Playback on other websites has been disabled" | The owner blocked embedding or deleted it. Run **AnimRef › Check all links**, which moves blocked ones to the Links page and marks deleted ones `broken` |
| "Please log in again" | Logins last 6 hours (`ADMIN_LOGIN_HOURS` in Code.gs) |
| "ADMIN_PASSWORD has not been set" | Step 3 |
| My Sheet edit doesn't show | Wait 60 seconds, or **AnimRef › Clear website cache** |
| A long number in `video_id` turned into `7.13E+18` | Cosmetic only. The site works it out from the url. Format that column as **Format › Number › Plain text** |
| Edited Code.gs but nothing changed | You need a **New version** deployment (see above) |

## Known limits (free tools)

- The site gets slower to load past roughly 2,000 clips (each page load reads the whole Sheet). Fine for a personal/friends library.
- Apps Script on a free Gmail account has daily quotas (e.g. 20,000 external lookups per day), far above what this site uses.
- Admin security is one shared password. It's fine for friends, but don't reuse an important password.
- Speed controls and frame-stepping come from each platform's own player (YouTube has speed settings; on youtube.com you can also step frame by frame with `,` and `.` while paused).
- Instagram no longer provides thumbnails to other sites, so Instagram cards show a plain placeholder.
- The spam brake limits public posts to 40 per 10 minutes for the whole site (`PUBLIC_POSTS_PER_10_MIN`). Raise it if your friends hit it.
