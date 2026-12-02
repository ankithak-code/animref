# AnimRef

A free, hand-picked library of animation reference clips, embedded from YouTube, Vimeo, Instagram and TikTok.

Live site: https://ankithak-code.github.io/animref/

## How to add clips

Each row in the clip list is one clip. Only rows with `approved` set to `yes` appear on the site.

| Column | What to put |
|---|---|
| title | Short name, e.g. "Heavy box lift" |
| url | The normal link to the video |
| category | One of: Acting, Body Mechanics & Mocap, Dialogue & Lip Sync, Creature & Animal, Animated Reference |
| action_tags | What the body does, comma-separated: `jump, landing, weight shift` |
| feeling_tags | What it feels like, comma-separated: `nervous, proud, grief` |
| notes | Anything useful (timestamps, why it's good) |
| submitted_by | Who suggested it |
| approved | `yes` to show it, anything else to hide it |

## Using a Google Sheet instead of clips.csv

1. Make a Google Sheet with the same column names in row 1.
2. File → Share → Publish to web → choose the sheet → **Comma-separated values (.csv)** → Publish.
3. Copy the link, open `config.js`, and paste it as `CLIPS_URL`.

Changes in the sheet show on the site within a few minutes.

## Files

- `index.html` — page layout
- `style.css` — colours and look
- `app.js` — loads clips, search and filters
- `config.js` — the settings you edit
- `clips.csv` — the built-in clip list
