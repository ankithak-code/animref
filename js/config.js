/* =====================================================================
   AnimRef settings – the ONLY file you need to edit to connect the site.
   ===================================================================== */
window.ANIMREF_CONFIG = {

  // 1) Your Apps Script web-app address (ends in /exec). Paste it between the quotes.
  //    Leave it empty ("") to run in DEMO MODE, which reads data/demo-clips.json instead.
  //    HARDCODED CONNECTION: this is the only link between the website and your Sheet.
  SCRIPT_URL: "https://script.google.com/macros/s/AKfycbyA2a1x86KKdX6LmtonhtxlfSr_vN9nr_D6pE3eWBmoIBaXEH-rKqY-iM8bEYjWbFQIYw/exec",

  // 2) Demo data file (only used when SCRIPT_URL is empty).
  DEMO_DATA_FILE: "data/demo-clips.json",

  // 3) Categories, in the order they appear on the Browse page.
  //    The "name" must match the category text in the Sheet exactly.
  //    If you add one here, also add it to CATEGORIES at the top of Code.gs.
  CATEGORIES: [
    { name: "Acting",                 blurb: "Performance, pantomime and physical comedy" },
    { name: "Body Mechanics & Mocap", blurb: "Weight, force and timing; raw and behind-the-scenes mocap" },
    { name: "Dialogue & Lip Sync",    blurb: "Monologues and conversations for lip sync and facial acting" },
    { name: "Creature & Animal",      blurb: "Quadrupeds, birds, cats and creature work" },
    { name: "Animated Reference",     blurb: "Shots from animated films, shorts and animators' reels" }
  ],

  // 4) Tag groups shown as separate filters (must match the "group" column on the Tags tab).
  TAG_GROUPS: ["Action", "Feeling", "Subject", "Style", "Other"],

  // 5) How many clips the home page shows under "Newest".
  HOME_COUNT: 24
};
