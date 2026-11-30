// ============================================================================
// Vibe City · configuration
// Add a building: add an entry to PLACES and a stop to STOPS, add two KEYS rows
// so the camera dwells in front of it, then give it a body in buildLandmarks()
// (05-world.js). Scroll positions (p) run 0 → 1.
// ============================================================================

// Flip to true once Vibe City is served from your own domain. Each app must then
// allow the city to frame it, e.g. with this response header on the app:
//   Content-Security-Policy: frame-ancestors 'self' https://<your-city-domain>
const LIVE_EMBED = false;

const PLACES = [
  {
    id: 'devpops', kind: 'app', name: 'DevPops', domain: 'devpops.in', url: 'https://devpops.in',
    addr: 'Bd. Vibe 1', side: -1, color: '#f3e600',
    tagline: 'Websites for small businesses: designed, built and hosted, live in 3 days.',
    chips: ['Launchpad €25', 'Showcase €50', 'Care plan €5/mo'],
    door: { x: -30, z: -45, nx: 1, nz: 0, w: 6, h: 5.2 },
    label: { x: -50, y: 244, z: -45 },
    hit: { x0: -70, x1: -30, y1: 232, z0: -65, z1: -25 },
    stop: 0.675, range: [0.642, 0.708],
    shops: ['brasov-brews', 'techstart', 'artisan-crafts'],
  },
  {
    id: 'brasov-brews', kind: 'shop', parent: 'devpops', name: 'Brașov Brews',
    domain: 'devpops.in/brasov-brews', url: 'https://devpops.in/brasov-brews',
    addr: 'Bd. Vibe 2', side: 1, color: '#ff9f1c', blurb: 'an artisan coffee shop',
    door: { x: 20, z: -65, nx: -1, nz: 0, w: 3.4, h: 3.3 },
    hit: { x0: 20, x1: 34, y1: 11, z0: -73.7, z1: -56.3 },
  },
  {
    id: 'techstart', kind: 'shop', parent: 'devpops', name: 'TechStart Solutions',
    domain: 'devpops.in/techstart-solutions', url: 'https://devpops.in/techstart-solutions',
    addr: 'Bd. Vibe 4', side: 1, color: '#4dffb8', blurb: 'a software company',
    door: { x: 20, z: -45, nx: -1, nz: 0, w: 3.4, h: 3.3 },
    hit: { x0: 20, x1: 34, y1: 13, z0: -53.7, z1: -36.3 },
  },
  {
    id: 'artisan-crafts', kind: 'shop', parent: 'devpops', name: 'Artisan Crafts',
    domain: 'devpops.in/artisan-crafts', url: 'https://devpops.in/artisan-crafts',
    addr: 'Bd. Vibe 6', side: 1, color: '#ff6f91', blurb: 'a handcrafted ceramics studio',
    door: { x: 20, z: -25, nx: -1, nz: 0, w: 3.4, h: 3.3 },
    hit: { x0: 20, x1: 34, y1: 10, z0: -33.7, z1: -16.3 },
  },
  {
    id: 'agilestate', kind: 'app', name: 'Agile State', domain: 'agilestate.run', url: 'https://agilestate.run',
    addr: 'Bd. Vibe 8', side: 1, color: '#ff2a6d',
    tagline: 'Free scrum planning poker with AI estimate suggestions. No signup.',
    chips: ['Fibonacci · T-shirt · 2ⁿ', 'AI estimates', 'Free'],
    door: { x: 24, z: -135, nx: -1, nz: 0, w: 7, h: 5.2 },
    label: { x: 55, y: 134, z: -135 },
    hit: { x0: 24, x1: 66, y1: 95, z0: -160, z1: -110 },
    stop: 0.74, range: [0.71, 0.772],
  },
  {
    id: 'knights', kind: 'app', name: 'K9TS Knights Quest', short: 'Knights Quest',
    domain: 'knights.quest', url: 'https://knights.quest',
    addr: 'Bd. Vibe 3', side: -1, color: '#b14cff',
    tagline: 'A gamified Kubernetes learning platform.',
    chips: ['Kubernetes', 'Gamified learning'],
    door: { x: -26, z: -225, nx: 1, nz: 0, w: 5.6, h: 7.2 },
    label: { x: -46, y: 130, z: -225 },
    hit: { x0: -70, x1: -26, y1: 100, z0: -249, z1: -201 },
    stop: 0.805, range: [0.775, 0.837],
  },
  {
    id: 'sergiu', kind: 'app', name: 'Sergiu Popa', domain: 'sergiupopa.work', url: 'https://sergiupopa.work',
    addr: 'Bd. Vibe 10', side: 1, color: '#05d9e8',
    tagline: 'DevOps Engineer & Automation Strategist, based in Bucharest.',
    chips: ['Kubernetes', 'Docker', 'Azure DevOps', 'CI/CD'],
    door: { x: 26, z: -315, nx: -1, nz: 0, w: 6, h: 5.2 },
    label: { x: 41, y: 182, z: -315 },
    hit: { x0: 26, x1: 56, y1: 165, z0: -330, z1: -300 },
    stop: 0.87, range: [0.84, 0.902],
  },
  {
    id: 'lot', kind: 'lot', name: 'Reserved lot', domain: null, url: null,
    addr: 'Bd. Vibe 5', side: -1, color: '#ffb000',
    tagline: 'The next app moves in here.',
    chips: ['Under construction'],
    label: { x: -52, y: 96, z: -405 },
    hit: { x0: -70, x1: -19, y1: 72, z0: -438, z1: -372 },
    stop: 0.935, range: [0.905, 0.968],
  },
];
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
  { id: 'lot', label: 'Next', p: 0.935 },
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
  { color: '#f3e600', style: 'solid', kicker: 'DEVPOPS', big: 'WEBSITES\nFROM €25', small: 'LIVE IN 3 DAYS', foot: 'devpops.in' },
  { color: '#ff2a6d', style: 'card', kicker: 'AGILE STATE', big: 'ESTIMATE\nTOGETHER', small: 'PLANNING POKER · NO SIGNUP', foot: 'agilestate.run', card: '8' },
  { color: '#b14cff', style: 'line', kicker: 'K9TS KNIGHTS QUEST', big: 'LEARN\nKUBERNETES', small: 'ONE QUEST AT A TIME', foot: 'knights.quest' },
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
