// ============================================================================
// City configuration
// Add a building: add an entry to PLACES and a stop to STOPS, add two KEYS rows
// so the camera dwells in front of it, then give it a body in buildLandmarks()
// (05-world.js). Scroll positions (p) run 0 → 1.
// ============================================================================

// The site's name and address live here and only here: build.js copies SITE.name,
// SITE.url, SITE.description and SITE.image into the static page (title, meta, canonical,
// Open Graph / Twitter card, wordmark, noscript, dist/CNAME) and the scripts read SITE at runtime.
const SITE = {
  name: 'Vibe City',
  url: 'https://vibecity.run',          // no trailing slash; the canonical page is url + '/'
  description: 'An interactive portfolio by Sergiu Popa. Scroll down into a neon city where every building is one of his real apps, then step inside or open the live site.',
  image: 'film/share.jpg',              // share card (1200x630), made from ai/keyframes/00-sky.png by tools/film_assets.py
  owner: 'Sergiu Popa',
  role: 'DevOps & platform engineer',
  city: 'Bucharest',
  // The closing card and the directory footer. Only public links from the apps' own sites.
  contact: [
    { label: 'Work with me', href: 'https://sergiupopa.work/#contact', primary: true },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/in/sergiupopa89' },
    { label: 'CV (PDF)', href: 'https://sergiupopa.work/Sergiu_Popa_CV.pdf' },
    { label: 'DevPops studio', href: 'https://devpops.in' },
  ],
};

// The visitor's own weather (04-weather.js, worker/index.js; README "Weather where you are").
const WEATHER = {
  on: true,              // false: no API call, every visitor sees the rainy night as before
  hud: true,             // the line under the wordmark ("Bucharest · 4° · light rain"); false hides it
  day: false,            // a daytime grade on the night footage (see README: it reads as a washed-out night)
  api: '/api/weather',   // the Worker route; a static host without it simply keeps the rainy night
  timeout: 4000,         // ms; slower than this, the city stays as it is
  fadeIn: 2.5,           // s from the rainy night to the visitor's weather once it arrives
};

// Flip to true once the city is served from SITE.url. Each app must then
// allow the city to frame it, e.g. with this response header on the app:
//   Content-Security-Policy: frame-ancestors 'self' https://vibecity.run
const LIVE_EMBED = false;

const PLACES = [
  {
    id: 'devpops', kind: 'app', name: 'DevPops', domain: 'devpops.in', url: 'https://devpops.in',
    addr: 'Bd. Vibe 1', side: -1, color: '#f3e600',
    kicker: 'Engineering studio',
    tagline: 'Web software, delivery pipelines, cloud and Kubernetes platforms, from one engineer. Small-business websites from €25.',
    chips: ['Software & web', 'DevOps & cloud', 'Websites from €25'],
    door: { x: -30, z: -45, nx: 1, nz: 0, w: 6, h: 5.2 },
    label: { x: -50, y: 244, z: -45 },
    hit: { x0: -70, x1: -30, y1: 232, z0: -65, z1: -25 },
    stop: 0.675, range: [0.642, 0.708],
    shops: ['brasov-brews', 'techstart', 'artisan-crafts'],
  },
  {
    id: 'brasov-brews', kind: 'shop', parent: 'devpops', name: 'Brașov Brews',
    domain: 'devpops.in/brasov-brews', url: 'https://devpops.in/brasov-brews',
    addr: 'Bd. Vibe 2', side: 1, color: '#ff9f1c', blurb: 'a café in Brașov: artisan coffee and Romanian pastries',
    door: { x: 20, z: -65, nx: -1, nz: 0, w: 3.4, h: 3.3 },
    hit: { x0: 20, x1: 34, y1: 11, z0: -73.7, z1: -56.3 },
  },
  {
    id: 'techstart', kind: 'shop', parent: 'devpops', name: 'TechStart Solutions',
    domain: 'devpops.in/techstart-solutions', url: 'https://devpops.in/techstart-solutions',
    addr: 'Bd. Vibe 4', side: 1, color: '#4dffb8', blurb: 'a software studio',
    door: { x: 20, z: -45, nx: -1, nz: 0, w: 3.4, h: 3.3 },
    hit: { x0: 20, x1: 34, y1: 13, z0: -53.7, z1: -36.3 },
  },
  {
    id: 'artisan-crafts', kind: 'shop', parent: 'devpops', name: 'Elena Rodriguez Ceramics',
    domain: 'devpops.in/artisan-crafts', url: 'https://devpops.in/artisan-crafts',
    addr: 'Bd. Vibe 6', side: 1, color: '#ff6f91', blurb: 'a handmade ceramics studio',
    door: { x: 20, z: -25, nx: -1, nz: 0, w: 3.4, h: 3.3 },
    hit: { x0: 20, x1: 34, y1: 10, z0: -33.7, z1: -16.3 },
  },
  {
    id: 'agilestate', kind: 'app', name: 'Agile State', domain: 'agilestate.run', url: 'https://agilestate.run',
    addr: 'Bd. Vibe 8', side: 1, color: '#ff2a6d',
    kicker: 'Planning poker',
    tagline: 'Free real-time planning poker for scrum teams, with AI estimate suggestions. No signup.',
    chips: ['Fibonacci · T-shirt · 2ⁿ', 'AI estimates', 'Free'],
    door: { x: 24, z: -135, nx: -1, nz: 0, w: 7, h: 5.2 },
    label: { x: 55, y: 134, z: -135 },
    hit: { x0: 24, x1: 66, y1: 95, z0: -160, z1: -110 },
    stop: 0.74, range: [0.71, 0.772],
  },
  {
    id: 'knights', kind: 'app', name: 'K9TS Knights Quest', short: 'Knights Quest',
    // knights.quest is offline (the domain currently shows a parking page): no domain, no outbound link
    // anywhere in the city until the app is back. Set domain/url again then.
    domain: null, url: null, sub: 'back soon',
    addr: 'Bd. Vibe 3', side: -1, color: '#b14cff',
    kicker: 'Kubernetes game',
    tagline: 'Learn Kubernetes as a medieval RPG: solve real kubectl challenges in a simulated cluster.',
    status: 'Being rebuilt · back soon',
    chips: ['Kubernetes', 'kubectl challenges'],
    door: { x: -26, z: -225, nx: 1, nz: 0, w: 5.6, h: 7.2 },
    label: { x: -46, y: 130, z: -225 },
    hit: { x0: -70, x1: -26, y1: 100, z0: -249, z1: -201 },
    stop: 0.805, range: [0.775, 0.837],
  },
  {
    id: 'sergiu', kind: 'app', name: 'Sergiu Popa', domain: 'sergiupopa.work', url: 'https://sergiupopa.work',
    addr: 'Bd. Vibe 10', side: 1, color: '#05d9e8',
    kicker: 'The engineer',
    tagline: 'DevOps engineer in Bucharest with 6+ years of CI/CD, Kubernetes and infrastructure automation. Open to new work.',
    chips: ['Kubernetes', 'CI/CD', 'Infrastructure as code'],
    door: { x: 26, z: -315, nx: -1, nz: 0, w: 6, h: 5.2 },
    label: { x: 41, y: 182, z: -315 },
    hit: { x0: 26, x1: 56, y1: 165, z0: -330, z1: -300 },
    stop: 0.87, range: [0.84, 0.902],
  },
  {
    id: 'lot', kind: 'lot', name: 'Reserved lot', domain: null, url: null,
    addr: 'Bd. Vibe 5', side: -1, color: '#ffb000',
    kicker: 'End of the street',
    tagline: 'This lot is reserved for the next app.',
    chips: ['Under construction'],
    label: { x: -52, y: 96, z: -405 },
    hit: { x0: -70, x1: -19, y1: 72, z0: -438, z1: -372 },
    stop: 0.935, range: [0.905, 0.968],
  },
];
// What devpops.in says today (source: the devpopsin repo, shared/site.ts and shared/pricing.ts, and the live
// site). The DevPops interior (07-interior.js) is drawn from this; update it when the site changes.
const DEVPOPS_SITE = {
  url: 'https://devpops.in',
  eyebrow: 'Engineering studio · Bucharest, Romania',
  title: ['Make shipping software ', 'routine.'],
  lead: 'DevPops builds web software, and the pipelines, cloud infrastructure and Kubernetes platforms it runs on. Azure, AWS or Google Cloud. You work directly with the engineer doing the work, from first commit to production.',
  stack: 'Kubernetes, Docker, CI/CD, infrastructure as code',
  ctas: [
    { label: 'Describe your problem', href: 'https://devpops.in/#contact', primary: true },
    { label: 'See the services', href: 'https://devpops.in/#services' },
  ],
  // the pipeline figure under the hero (an illustrative change on its way to production)
  change: 'PR 142 · Add VAT to checkout totals',
  pipeline: [
    ['Commit', 'merged to main'], ['Build', 'container image'], ['Test', 'unit and integration'], ['Scan', 'dependencies, image'],
    ['Staging', 'Kubernetes, staging'], ['Approve', 'one reviewer'], ['Production', 'Kubernetes, rolling update'],
  ],
  live: 'v1.4.3 live in production',
  services: [
    ['SW', 'Software and web development', 'Web apps, sites and internal tools, built so your team can keep changing them.'],
    ['OPS', 'DevOps', 'Delivery pipelines that turn releases into a routine, in Azure DevOps, GitHub Actions or GitLab CI.'],
    ['CLD', 'Cloud engineering', 'Cloud environments you can rebuild, audit and budget for, on Azure, AWS or Google Cloud.'],
    ['PLT', 'Platform engineering', 'Shared foundations so every team ships the same safe way.'],
  ],
  // "Built and running": products, with the status the site shows; no href = offline, not linked
  work: [
    { name: 'AgileState', meta: 'agilestate.run', status: 'Live product', href: 'https://agilestate.run', text: 'Real-time planning poker for agile teams.' },
    { name: 'Clockin', meta: 'clockin.devpops.in', status: 'Launching soon', text: 'A private time tracker for freelancers who bill in more than one currency.' },
    { name: 'KnightsQuest', meta: 'Kubernetes RPG', status: 'Back soon', text: 'Learn Kubernetes as a medieval RPG. Being rebuilt.' },
    { name: 'PaidOnTime', meta: 'n8n workflow · €5', status: 'Available', href: 'https://devpops.gumroad.com/l/paidontime', text: 'Chases late invoices from a Google Sheet with reminders from your own Gmail.' },
  ],
  concept: 'Concept site · fictional business',
  conceptCta: { label: 'Want one like this? From €25', href: 'https://devpops.in/#contact' },
  links: [['LinkedIn', 'https://www.linkedin.com/in/devpopsdotin'], ['X @devpops_', 'https://x.com/devpops_']],
};

const PLACE = Object.fromEntries(PLACES.map((p) => [p.id, p]));
const STREET_PLACES = PLACES.filter((p) => p.range);

const STOPS = [
  { id: 'sky', label: 'Sky', p: 0 },
  { id: 'smog', label: 'Clouds', p: 0.33 },
  { id: 'street', label: 'Street', p: 0.6 },
  { id: 'devpops', label: 'DevPops', p: 0.675 },
  { id: 'agilestate', label: 'Agile State', p: 0.74 },
  { id: 'knights', label: 'Knights Quest', p: 0.805 },
  { id: 'sergiu', label: 'Sergiu Popa', p: 0.87 },
  { id: 'lot', label: 'Next app', p: 0.935 },
];

// Camera path through the scroll: p, x, y (m), z, yaw (deg, + = left), pitch (deg), roll (deg).
// Repeated rows make the camera dwell in front of a building. The roll gives the
// descent its tilted, hand-held anime framing.
const KEYS = [
  [0.000,   0, 950, -120,   0, -89.9,  0],
  [0.120, -20, 760,  -60,   6, -86,    0],
  [0.240, -40, 520,   40,  10, -76,    5],
  [0.330, -35, 360,  140,   8, -62,   -4],
  [0.420, -15, 200,  260,   4, -38,    3],
  [0.500,   0,  75,  330,   0, -16,    0],
  [0.560,   0,  18,  300,   0,  -2,    0],
  [0.600,   0, 1.7,  240,   0,   3,    0],
  [0.660,   3, 1.7,   -5,  38,   8,    0],
  [0.690,   3, 1.7,  -20,  38,   8,    0],
  [0.725,  -3, 1.7,  -98, -38,   6,    0],
  [0.755,  -3, 1.7, -112, -38,   6,    0],
  [0.790,   3, 1.7, -188,  38,   7,    0],
  [0.820,   3, 1.7, -202,  38,   7,    0],
  [0.855,  -3, 1.7, -278, -38,   8,    0],
  [0.885,  -3, 1.7, -292, -38,   8,    0],
  [0.920,   3, 1.7, -368,  34,  12,    0],
  [0.950,   3, 1.7, -382,  34,  12,    0],
  [1.000,   0, 1.7, -470,   0,   3,    0],
];

// Blade signs along Bulevardul Vibe, Romanian with a Japanese line on top
// (side -1 = west/left, +1 = east/right).
const DECOR = [
  { side: -1, z: 135, text: 'FARMACIE', jp: '薬局', color: '#39ff88', cross: true },
  { side: 1, z: 165, text: 'SCHIMB VALUTAR', jp: '両替', color: '#f3e600' },
  { side: -1, z: 45, text: 'COVRIGI CALZI', color: '#ff9f1c' },
  { side: 1, z: 75, text: 'NON-STOP', jp: '営業中', color: '#33f0ff' },
  { side: -1, z: -105, text: 'KARAOKE', jp: 'カラオケ', color: '#ff3cac' },
  { side: 1, z: -195, text: 'HOTEL', jp: 'ホテル', color: '#ff2a55' },
  { side: -1, z: -285, text: 'RAMEN', jp: 'ラーメン', color: '#33f0ff' },
  { side: 1, z: -405, text: 'TERASĂ', jp: 'テラス', color: '#ff9f1c' },
  { side: -1, z: -495, text: 'BAR', jp: 'バー', color: '#ff2a6d' },
  { side: 1, z: -555, text: 'PIZZA', jp: 'ピザ', color: '#ff6f3c' },
  { side: -1, z: -645, text: 'CINEMA', jp: '映画', color: '#7cf7d4' },
];

// Street screens cycle through these. The first four advertise the apps in this city.
const ADS = [
  { color: '#f3e600', style: 'solid', kicker: 'DEVPOPS', big: 'MAKE\nSHIPPING\nROUTINE.', small: 'ENGINEERING STUDIO · BUCHAREST', foot: 'devpops.in' },
  { color: '#ff2a6d', style: 'card', kicker: 'AGILE STATE', big: 'ESTIMATE\nTOGETHER', small: 'PLANNING POKER · NO SIGNUP', foot: 'agilestate.run', card: '8' },
  { color: '#b14cff', style: 'line', kicker: 'K9TS KNIGHTS QUEST', big: 'LEARN\nKUBERNETES', small: 'BEING REBUILT', foot: 'BACK SOON' },
  { color: '#05d9e8', style: 'line', kicker: 'SERGIU POPA', big: 'NEED A\nDEVOPS\nENGINEER?', small: 'KUBERNETES · CI/CD · AUTOMATION', foot: 'sergiupopa.work' },
  { color: '#ff9f1c', style: 'line', kicker: 'NON-STOP', big: 'COVRIGI\nCALZI', small: 'COLȚ CU BD. VIBE', foot: 'SECTOR 7' },
  { color: '#ff3cac', style: 'line', kicker: 'NIGHT MARKET', big: 'RAMEN', small: 'DESCHIS PÂNĂ DIMINEAȚA', foot: 'BD. VIBE 9', jp: 'ラーメン' },
];

// Arcologies on the skyline: centre x/z, footprint, height and accent colour.
const MEGAS = [
  { x: -300, z: -1170, w: 170, d: 150, h: 640, c: '#ff2a6d' },
  { x: 250, z: -1360, w: 210, d: 180, h: 780, c: '#33f0ff' },
  { x: 590, z: -860, w: 150, d: 150, h: 520, c: '#b14cff' },
  { x: -660, z: -760, w: 150, d: 170, h: 480, c: '#f3e600' },
  { x: -40, z: -1780, w: 280, d: 220, h: 900, c: '#ff9f1c' },
];

// ============================================================================
// AI footage player (default mode; ?mode=3d switches to the Three.js city).
// The ride is a chain of stops. Between two stops runs a segment: a clip
// (scroll scrubs it frame by frame) or, while no clip exists yet, a crossfade
// with a slow push-in between the two keyframe stills. To drop in a new clip:
// put it in ai/clips/, run tools/film_assets.py, and set `clip` on its segment.
//
// stops[id]: still   keyframe name (ai/keyframes/<still>.png → film/stills/)
//            alt     altimeter reading at this stop (m)
//            hold    scroll length the ride dwells here (in screen heights)
//            focus   [u, v] point of the still kept in view on narrow screens
//            door    [u, v] entrance (door marker, walk-in zoom target)
//            scan    [u0, v0, u1, v1] entrance + sign, for the scanner brackets
//            side    -1 left / 0 straight ahead / 1 right, where the footage shows it (overrides PLACES)
//            idle    { clip, after, fadeIn, fadeOut }: a locked-off loop of this stop (ai/clips/idle-*.mp4)
//                    that plays once the scroll has rested `after` s on the stop, crossfading in over
//                    fadeIn s and back out over fadeOut s as soon as the visitor scrolls
// segments:  from/to stop ids, len (screen heights), clip (ai/clips/<clip>.mp4),
//            dist (m walked, for "120 m ahead"), push [u, v] where stills zoom to
//            when there is no clip, trim [in, out] seconds of the clip to use (out
//            optional), blend fraction (or [start, end]) crossfaded with the stills.
//            portraitPan [t0, peak, t1, du]: on portrait screens, shift the crop by du (in u) between t0 and t1.
// noReverse: clip names that never play backwards; going up, their segment is a stills dissolve.
// settle:    { range } in screen heights: a touch scroll that comes to rest this close to a stop settles on it.
// labels[id]: [u, v] on the first stop's still where the fly-to label sits (labelsTall: portrait).
// (u, v) run 0 → 1 across the still, left → right and top → bottom.
// ============================================================================
const FILM = {
  assets: 'film/',
  stops: {
    sky: { still: '00-sky', alt: 950, hold: 0.55, focus: [0.55, 0.6], idle: { clip: 'idle-sky-loop', after: 0.7, fadeIn: 1.2, fadeOut: 0.25 } },
    smog: { still: '01-smog', alt: 300, hold: 0.45, focus: [0.62, 0.62] },
    // the street still with its tram brought to life in code (tools/street_tram.py): it pulls out, passes close
    // on the right and the next one arrives and stops where it stood; only ever plays forward, while resting here
    street: { still: '02-street', alt: 1.7, hold: 0.45, focus: [0.5, 0.6], idle: { clip: 'idle-street-loop', after: 0.6, fadeIn: 0.9, fadeOut: 0.3 } },
    devpops: { still: '03-devpops', alt: 1.7, hold: 0.7, side: 1, focus: [0.6, 0.62], door: [0.565, 0.75], scan: [0.4, 0.6, 0.73, 0.87] },
    agilestate: { still: '04-agilestate', alt: 1.7, hold: 0.7, focus: [0.57, 0.6], door: [0.56, 0.73], scan: [0.41, 0.47, 0.74, 0.82] },
    knights: { still: '05-knightsquest', alt: 1.7, hold: 0.7, side: 0, focus: [0.5, 0.58], door: [0.5, 0.64], scan: [0.4, 0.32, 0.6, 0.8] },
    sergiu: { still: '06-sergiupopa', alt: 1.7, hold: 0.7, side: 0, focus: [0.5, 0.6], door: [0.5, 0.89], scan: [0.39, 0.77, 0.61, 0.96] },
    lot: { still: '07-nextapp', alt: 1.7, hold: 0.8, side: 1, focus: [0.58, 0.52] },
  },
  segments: [
    { from: 'sky', to: 'smog', clip: 'a-sky-to-smog', len: 1.5 },
    { from: 'smog', to: 'street', clip: 'b-smog-to-street', len: 1.5 },
    // the tram passes close on the right (~3-5 s): on portrait screens the crop follows it and comes back
    { from: 'street', to: 'devpops', clip: 'c-street-to-devpops', len: 1.5, dist: 140, portraitPan: [0.16, 0.4, 0.6, 0.28] },
    // d opens on a close-up of a misspelled "DEVPOS" sign and dollies back out; a cut-off edge of the
    // sign ("DEVI", "DE", "D") is in frame until ~5.4 s. Start at 5.5 s, once it has left the frame, and
    // crossfade in from the still over the first 20% (len 0.86 keeps the pace of the old 4.75 s start).
    { from: 'devpops', to: 'agilestate', clip: 'd-devpops-to-agilestate', trim: [5.5], blend: [0.2, 0.035], len: 0.86, dist: 90, push: [0.3, 0.62] },
    { from: 'agilestate', to: 'knights', clip: 'e-agilestate-to-knightsquest', len: 1.5, dist: 90, push: [0.2, 0.7] },
    { from: 'knights', to: 'sergiu', clip: 'f-knightsquest-to-sergiupopa', len: 1.5, dist: 90, push: [0.5, 0.6] },
    // g starts lower and closer than the end of f; its frame at 1.5 s lines up best
    { from: 'sergiu', to: 'lot', clip: 'g-sergiupopa-to-nextapp', trim: [1.5], blend: [0.08, 0.035], len: 1.35, dist: 90, push: [0.45, 0.75] },
  ],
  // Clips whose vehicles must not drive backwards: scrolling back up through them shows a dissolve between the
  // two stops' stills instead of the clip in reverse (the train in b, the tram in c). [] = plain reverse scrub.
  noReverse: ['b-smog-to-street', 'c-street-to-devpops'],
  // Touch screens: when a swipe or flick comes to rest within `range` screen heights of a stop, the ride travels on
  // to it (10-film.js, settleStep). null switches it off.
  settle: { range: 0.4 },
  labels: {
    devpops: [0.47, 0.74], agilestate: [0.62, 0.62], knights: [0.8, 0.5], sergiu: [0.66, 0.4], lot: [0.555, 0.31],
  },
  labelsTall: { // portrait screens only see the middle third of the still
    devpops: [0.47, 0.74], agilestate: [0.61, 0.6], knights: [0.52, 0.5], sergiu: [0.62, 0.41], lot: [0.555, 0.33],
  },
  shopDoor: [0.14, 0.8], // the showcase shops are across the street from DevPops, off the left of its still
};
