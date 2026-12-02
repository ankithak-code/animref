# AnimRef

**A free, hand-picked library of animation reference clips.**

🔗 **https://ankithak-code.github.io/animref/**

AnimRef gathers video reference for animators in one searchable place: acting, body mechanics, lip sync, creatures and more. Nothing is hosted here. Every clip plays from its original platform (YouTube, Vimeo, TikTok, Instagram), and the people who made it keep the credit and the views.

---

## What you can do

- **Browse by category**: Acting · Body Mechanics & Mocap · Dialogue & Lip Sync · Creature & Animal · Animated Reference
- **Search by action or by feeling**: find a *kick*, a *heavy lift* or a *walk*, or find something *nervous*, *proud* or *explosive*
- **Jump to the useful moment**: long videos start at the part that matters
- **Use clip codes**: every clip has a permanent code like `c0042`. Type it (or just `42`) in the search box to open it, or paste several codes into **Advanced search** to pull up a set of references for one shot
- **Suggest a clip** on the **Submit** page. Suggestions are reviewed before they go live
- **Report a broken link** from any clip's player, ideally with a working replacement link

Videos whose owners have turned off embedding are still listed, on the **Links** page, and open on their original site.

## Tips for frame-by-frame study

- On YouTube, click the ⚙️ in the player to slow playback down.
- On youtube.com, pause and use `,` and `.` to step one frame back or forward.

## Credits and takedowns

All clips belong to their original creators and are shown with the platforms' own embedded players. AnimRef doesn't download, re-upload or edit any video.

If you made a clip and would like it removed, [open an issue](../../issues) with the clip code or link and it will be taken down.

## How it's built

A small site made with free tools:

| Part | What it does |
|---|---|
| `index.html`, `css/`, `js/` | The website, hosted free on GitHub Pages |
| Google Sheet | The private clip database: clips, submissions, reports and the tag vocabulary |
| Google Apps Script | Connects the site to the Sheet and handles admin approval |

There's no tracking, no ads and no accounts for visitors.

Made by [Ankitha](https://ankithak.com) for animator friends. Anyone is welcome to use it.
