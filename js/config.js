/* =====================================================================
   AnimRef settings – the ONLY file you need to edit to connect the site.
   ===================================================================== */
window.ANIMREF_CONFIG = {

  // 1) Your Apps Script web-app address (ends in /exec). Paste it between the quotes.
  //    Leave it empty ("") to run in DEMO MODE, which reads data/demo-clips.json instead.
  //    HARDCODED CONNECTION: this is the only link between the website and your Sheet.
  SCRIPT_URL: "https://script.google.com/macros/s/AKfycbyqMO6n0O1XX63S2frDV44jjqYIiY0_Ny_WV2zAfn6e-z6JwfFzTap-9osgw_kVdV4icw/exec",

  // 2) Demo data file (only used when SCRIPT_URL is empty).
  DEMO_DATA_FILE: "data/demo-clips.json",

  // 3) Categories, in the order they appear on the Browse page.
  //    The "name" must match the category text in the Sheet exactly.
  //    If you add one here, also add it to CATEGORIES at the top of Code.gs.
  CATEGORIES: [
    { name: "Acting",                 blurb: "Performance, pantomime and physical comedy" },
    { name: "Locomotion",             blurb: "Walks, runs, jumps and rolls: getting from A to B" },
    { name: "Combat & Stunts",        blurb: "Unarmed fights, martial arts, stunt work and fight previs" },
    { name: "Weapons",                blurb: "Swords, staffs, spears, bows, shields and gun handling" },
    { name: "Acrobatics & Sport",     blurb: "Gymnastics, parkour, dance and sports technique" },
    { name: "Body Mechanics & Mocap", blurb: "Weight, effort, everyday actions and motion capture" },
    { name: "Dialogue & Lip Sync",    blurb: "Monologues and conversations for lip sync and facial acting" },
    { name: "Creature & Animal",      blurb: "Quadrupeds, birds, cats and creature work" },
    { name: "Animated Reference",     blurb: "Shots from animated films, shorts and animators' reels" }
  ],

  // 4) Tag groups shown as separate filters (must match the "group" column on the Tags tab).
  TAG_GROUPS: ["Action", "Feeling", "Subject", "Style", "Other"],

  // 5) How many clips the home page shows under "Newest".
  HOME_COUNT: 24,

  // 6) Long lists (a category, a tag, search results) show this many clips at first,
  //    with a "Load more" button underneath. Lower it if pages feel slow on phones.
  PAGE_SIZE: 48
};
