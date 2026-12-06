// ============================================================================
// HUD: altimeter, context sheet, stop rail, floating labels, entrance scanner,
// directory. Titles decode in and glitch when the sheet changes.
// ============================================================================
const HUD = (() => {
  const $ = (id) => document.getElementById(id);
  const el = {
    sheet: $('sheet'), rail: $('rail'), labels: $('labels'), altVal: $('altVal'), ladder: $('altLadder'),
    door: $('doorMark'), dir: $('directory'), dirList: $('dirList'), dirClose: $('dirClose'), dirBtn: $('dirBtn'),
    announce: $('announce'), haze: $('haze'), scan: $('scan'), alt: document.querySelector('.alt'),
  };
  const scanEls = {
    tl: el.scan.querySelector('.tl'), tr: el.scan.querySelector('.tr'), bl: el.scan.querySelector('.bl'),
    br: el.scan.querySelector('.br'), tag: el.scan.querySelector('.scan-tag'),
  };
  const H = {};
  let sheetKey = '', railIdx = -1, lastAlt = -1, lastFocus = null, labelsOn = true, scanId = '';
  let sheetTop = 9999, sheetLeft = 0, sheetRight = 0, topBottom = 0;
  const labelEls = [];

  function init(handlers) {
    Object.assign(H, handlers);
    el.rail.innerHTML = STOPS.map((s, i) =>
      `<button type="button" data-travel="${s.p}" data-i="${i}"><i aria-hidden="true"></i><span>${esc(s.label)}</span></button>`).join('');
    const anchors = STREET_PLACES.map((p) => ({ id: p.id, x: p.label.x, y: p.label.y, z: p.label.z, name: p.short || p.name, sub: p.domain || p.sub || 'coming soon', color: p.color, p: p.stop }));
    anchors.push({ id: 'blvd', x: 0, y: 4, z: -240, name: 'Bulevardul Vibe', sub: '', color: '#f2f0f7', p: 0.6, street: true });
    for (const a of anchors) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'plabel' + (a.street ? ' plabel-street' : '');
      b.dataset.travel = a.p; b.style.setProperty('--pc', a.color);
      b.innerHTML = `<span class="tag"><b>${esc(a.name)}</b>${a.sub ? `<em>${esc(a.sub)}</em>` : ''}</span><span class="stem" aria-hidden="true"></span><span class="reticle" aria-hidden="true"></span>`;
      b.setAttribute('aria-label', `Fly to ${a.name}`);
      el.labels.appendChild(b);
      labelEls.push({ a, b, t: b.querySelector('.tag') }); // only the tag takes taps: the box under it (stem, reticle) would cover a neighbour
    }
    buildDirectory();
    document.addEventListener('click', onClick);
    el.dirBtn.addEventListener('click', openDir);
    el.dirClose.addEventListener('click', closeDir);
    el.dir.addEventListener('click', (e) => { if (e.target === el.dir) closeDir(); });
    el.door.addEventListener('click', () => { if (el.door.dataset.id) H.enter(el.door.dataset.id); });
    window.addEventListener('resize', () => { fitCards(); measure(); for (const L of labelEls) L.hw = 0; });
    fitCards();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fitCards(); measure(); for (const L of labelEls) L.hw = 0; });
    measure();
  }

  // --- compact cards on short screens ---
  // Where the screen is short (a small portrait phone, a phone on its side) the full cards cover the building, and
  // in landscape the tallest push the stop rail onto the home bar. Then every card drops its tags (chips), the
  // "Across the street" shops and the closing card's link row (html.compact-card); the Directory lists all of it.
  // Decided from the layout itself, not a device list: the tallest card is laid out unseen at the sheet's width,
  // and the cards go compact when it would leave less than 60% of a portrait stage visible above it, or reach
  // into the top quarter of a landscape screen. 390x844 and 412x915 keep the full cards.
  const lvh = document.createElement('div');
  lvh.setAttribute('aria-hidden', 'true');
  lvh.style.cssText = 'position:fixed;left:0;top:0;width:0;height:100vh;height:100lvh;visibility:hidden;pointer-events:none';
  document.body.appendChild(lvh);
  function fitCards() {
    const html = document.documentElement, was = html.classList.contains('compact-card');
    html.classList.remove('compact-card');
    const probe = document.createElement('section');
    probe.className = 'sheet'; probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = `position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;width:${el.sheet.getBoundingClientRect().width}px`;
    el.sheet.parentNode.appendChild(probe);
    let h = 0;
    for (const p of STREET_PLACES.filter((x) => x.kind === 'app' || x.kind === 'lot')) { probe.innerHTML = placeSheet(p); h = Math.max(h, probe.offsetHeight); }
    probe.remove();
    const lh = Math.max(window.innerHeight, lvh.offsetHeight || 0), w = window.innerWidth;
    const bottom = Math.min(el.rail.getBoundingClientRect().top, window.innerHeight - el.rail.offsetHeight), top = bottom - h;
    const compact = w / lh < 0.8 ? top < 0.6 * Math.round(lh * 0.78) : top < 0.25 * lh;
    html.classList.toggle('compact-card', compact);
    if (compact !== was) measure();
  }

  function measure() {
    const sr = el.sheet.getBoundingClientRect();
    sheetTop = sr.top; sheetLeft = sr.left; sheetRight = sr.right;
    const top = document.querySelector('.top');
    topBottom = top ? top.getBoundingClientRect().bottom : 0;
  }

  function onClick(e) {
    const t = e.target.closest('[data-enter],[data-travel],[data-go],[data-dir]');
    if (!t) return;
    if (t.dataset.enter) H.enter(t.dataset.enter);
    else if (t.dataset.go) { closeDir(); H.go(t.dataset.go); }
    else if (t.dataset.travel != null) H.travel(parseFloat(t.dataset.travel));
    else if (t.hasAttribute('data-dir')) openDir();
  }

  // Characters scramble, then lock in left to right.
  const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&/<>';
  function decode(node, text, dur) {
    if (reduceMotion) { node.textContent = text; return; }
    const t0 = performance.now(), n = text.length, D = dur || 380 + n * 12;
    const tick = (now) => {
      if (!node.isConnected) return;
      const k = clamp((now - t0) / D, 0, 1), fixed = Math.floor(k * n);
      let s = text.slice(0, fixed);
      for (let i = fixed; i < n; i++) s += text[i] === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0];
      node.textContent = s;
      if (k < 1) requestAnimationFrame(tick); else node.textContent = text;
    };
    requestAnimationFrame(tick);
  }
  const glitchTitle = (tag, cls, text) =>
    `<${tag} class="${cls} glitch"><span class="g-txt" data-decode="${esc(text)}">${esc(text)}</span><span class="g-r" aria-hidden="true">${esc(text)}</span><span class="g-c" aria-hidden="true">${esc(text)}</span></${tag}>`;
  const tab = (a, b) => `<p class="tab"><span>${esc(a)}</span>${b ? `<span class="tab-b">${esc(b)}</span>` : ''}</p><span class="barcode" aria-hidden="true"></span>`;
  const APPS = STREET_PLACES.filter((p) => p.kind === 'app');
  const contactLinks = (cls) => SITE.contact.map((c) =>
    `<a class="${c.primary ? 'btn' : 'btn-ghost'} ${cls || ''}" href="${c.href}" target="_blank" rel="noopener">${esc(c.label)}${c.primary ? '' : ' ↗'}</a>`).join('');

  function buildDirectory() {
    el.dirList.innerHTML = PLACES.filter((p) => p.kind !== 'shop').map((p) => {
      const shops = p.shops ? `<ul class="dir-sub">${p.shops.map((id) => {
        const s = PLACE[id];
        return `<li style="--pc:${s.color}"><span class="dot" aria-hidden="true"></span><span class="dir-sub-txt"><b>${esc(s.name)}</b><span class="mono">${esc(s.addr)} · ${esc(s.domain)}</span></span><button class="link-btn" data-go="${id}" type="button">Go inside</button></li>`;
      }).join('')}</ul>` : '';
      const open = p.url ? `<a class="btn-ghost sm" href="${p.url}" target="_blank" rel="noopener">Open ${esc(p.domain)} ↗</a>` : '';
      const chips = p.chips && p.chips.length ? `<div class="chips dir-chips">${p.chips.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>` : '';
      return `<li class="dir-item" style="--pc:${p.color}">
        <div class="dir-row"><div class="dir-txt"><b>${esc(p.name)}</b>
        <span class="mono">${esc(p.addr)}${p.domain ? ' · ' + esc(p.domain) : ''}</span>${!p.url && p.status ? `<span class="dir-status"><i aria-hidden="true"></i>${esc(p.status)}</span>` : ''}<p>${esc(p.tagline)}</p>${chips}</div></div>
        <div class="dir-actions"><button class="btn sm" data-go="${p.id}" type="button">Go there</button>${open}</div>${shops}</li>`;
    }).join('');
    const foot = $('dirFoot');
    if (foot) foot.innerHTML = `<p>Built and run by ${esc(SITE.owner)}, ${esc(SITE.role)} in ${esc(SITE.city)}.</p><div class="dir-actions">${contactLinks('sm')}</div><p class="wx-credit" id="wxCredit" hidden></p>`;
  }
  function openDir() {
    lastFocus = document.activeElement;
    el.dir.hidden = false;
    el.dirClose.focus();
  }
  function closeDir() {
    if (el.dir.hidden) return;
    el.dir.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  // --- sheet content ---
  function skySheet() {
    return `${tab('Interactive portfolio', SITE.city)}
      ${glitchTitle('h1', 'hero', SITE.name)}
      <p class="lede">A neon city by <b>${esc(SITE.owner)}</b>, ${esc(SITE.role)}. Every lit building is one of his real apps: fly down, walk the street, step inside or open the live site.</p>
      <div class="hint-row"><p class="hint"><span class="hint-ico" aria-hidden="true"></span><span><span class="on-mouse">Scroll</span><span class="on-touch">Swipe</span> to fly down</span></p>
        <button class="link-btn" data-dir type="button">Skip to the list</button></div>`;
  }
  function descentSheet(stage) {
    const names = APPS.map((p) => p.short || p.name);
    const S = {
      high: ['Flying down', `${APPS.length} apps wait on the street below: ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}.`],
      smog: ['Through the clouds', 'Street level in a few more scrolls.'],
      final: ['Landing', 'On Bulevardul Vibe. The apps line both sides of the street; keep scrolling to walk past them.'],
    }[stage];
    return `${tab('On the way down', '')}${glitchTitle('h2', 'title', S[0])}<p>${esc(S[1])}</p>`;
  }
  // Between two stops: the tab names the stop just left (the one the rail still lights), the title the next one.
  function walkSheet(next) {
    if (!next) return endSheet(null);
    const i = APPS.indexOf(next), k = STOPS.findIndex((st) => st.id === next.id);
    const prev = k > 0 ? PLACE[STOPS[k - 1].id] : null;
    const left = prev ? `Leaving ${prev.short || prev.name}` : 'Walking';
    const what = [next.kicker, i >= 0 ? `app ${i + 1} of\u00a0${APPS.length}` : ''].filter(Boolean).join(' · ');
    return `${tab(left, '')}${glitchTitle('h2', 'title', 'Next: ' + (next.short || next.name))}
      <p><span data-dist>…</span> ${next.side === 0 ? 'straight ahead' : `ahead on your ${next.side < 0 ? 'left' : 'right'}`}.${what ? ` <span class="dim">${esc(what[0].toUpperCase() + what.slice(1))}.</span>` : ''}</p>`;
  }
  // The last stop is the closing card: who built the city and how to reach him.
  function endSheet(p) {
    return `${tab('End of the ride', p ? 'Next app' : '')}
      ${glitchTitle('h2', 'title', "That's the city, for now")}
      <p class="end-lede">The lot behind this card is reserved for the next app. The city is built and run by <b>${esc(SITE.owner)}</b>, ${esc(SITE.role)} in ${esc(SITE.city)}: if you need pipelines, Kubernetes or a product shipped, let's talk.</p>
      <div class="actions">${contactLinks()}</div>
      <div class="end-row"><button class="link-btn" data-travel="0" type="button">↑ Fly back up</button><button class="link-btn" data-dir type="button">All buildings</button></div>`;
  }
  function placeSheet(p) {
    if (p.kind === 'lot') return endSheet(p);
    const chips = (p.chips || []).map((c) => `<span class="chip">${esc(c)}</span>`).join('');
    const actions = p.url
      ? `<a class="btn" href="${p.url}" target="_blank" rel="noopener">Open ${esc(p.domain)} ↗</a><button class="btn-ghost" data-enter="${p.id}" type="button">Step inside</button>`
      : `<button class="btn" data-enter="${p.id}" type="button">Step inside</button>`;
    const shops = p.shops ? `<div class="shops"><span class="mini">Across the street · DevPops concept sites</span><div class="shop-row">${p.shops.map((id) => {
      const s = PLACE[id];
      return `<button class="shop-btn" data-enter="${id}" type="button" style="--pc:${s.color}">${esc(s.name)}</button>`;
    }).join('')}</div></div>` : '';
    const i = APPS.indexOf(p);
    return `${tab(p.kicker || p.addr, i >= 0 ? `${i + 1} of ${APPS.length}` : '')}
      ${glitchTitle('h2', 'title', p.name)}${p.status ? `<p class="status"><i aria-hidden="true"></i>${esc(p.status)}</p>` : ''}
      <p>${esc(p.tagline)}</p><div class="chips">${chips}</div><div class="actions">${actions}</div>${shops}`;
  }

  function setSheet(key, html, color) {
    if (key === sheetKey) return false;
    sheetKey = key;
    el.sheet.style.setProperty('--c', color || '#f3e600');
    el.sheet.innerHTML = html;
    el.sheet.querySelectorAll('[data-decode]').forEach((n) => decode(n, n.dataset.decode));
    el.sheet.classList.remove('swap'); void el.sheet.offsetWidth; el.sheet.classList.add('swap');
    measure();
    return true;
  }

  // --- altimeter: log scale so the last metres slow down ---
  function drawLadder(alt) {
    const c = el.ladder, dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth || 30, h = c.clientHeight || 250;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const K = h / 2.6, mid = h / 2, la = Math.log10(alt + 1);
    ctx.font = `600 9px ${F_MONO}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(243,230,0,0.18)'; ctx.fillRect(w - 1, 0, 1, h);
    for (const dec of [1, 10, 100, 1000]) {
      for (let k = 1; k <= 9; k++) {
        const v = dec * k; if (v > 1000) break;
        const y = mid + (la - Math.log10(v + 1)) * K;
        if (y < 6 || y > h - 6) continue;
        const major = k === 1 || k === 2 || k === 5;
        ctx.fillStyle = major ? 'rgba(243,230,0,0.7)' : 'rgba(243,230,0,0.28)';
        ctx.fillRect(w - (major ? 10 : 5), Math.round(y), major ? 10 : 5, 1);
        if (major) { ctx.fillStyle = 'rgba(242,240,247,0.6)'; ctx.fillText(v >= 1000 ? '1k' : String(v), w - 13, y); }
      }
    }
    ctx.fillStyle = '#ff2a55';
    ctx.beginPath(); ctx.moveTo(w, mid); ctx.lineTo(w - 8, mid - 4); ctx.lineTo(w - 8, mid + 4); ctx.fill();
  }

  function placeCorner(node, x, y) { node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`; }

  function update(s) {
    if (Math.abs(s.alt - lastAlt) > 0.04) {
      lastAlt = s.alt;
      el.altVal.textContent = s.alt >= 10 ? Math.round(s.alt).toLocaleString('en-US') : s.alt.toFixed(1);
      drawLadder(s.alt);
    }
    let changed = false;
    if (s.phase === 'sky') changed = setSheet('sky', skySheet());
    else if (s.phase === 'descent') changed = setSheet('d:' + s.stage, descentSheet(s.stage));
    else if (s.active) changed = setSheet('p:' + s.active.id, placeSheet(s.active), s.active.color);
    else changed = setSheet('w:' + (s.next ? s.next.id : 'end'), walkSheet(s.next), s.next ? s.next.color : null);
    if (changed && s.active) el.announce.textContent = `${s.active.name}, ${s.active.side === 0 ? 'straight ahead' : s.active.side < 0 ? 'on your left' : 'on your right'}.`;
    if (!s.active && s.next) {
      const d = el.sheet.querySelector('[data-dist]');
      if (d) d.textContent = `${Math.max(5, Math.round(s.nextDist / 5) * 5)} m`;
    }
    let idx = 0;
    STOPS.forEach((st, i) => { if (s.p >= st.p - 0.012) idx = i; });
    if (s.active) { const k = STOPS.findIndex((st) => st.id === s.active.id); if (k >= 0) idx = k; } // the card and the rail agree
    if (idx !== railIdx) {
      railIdx = idx;
      el.rail.querySelectorAll('button').forEach((b, i) => {
        b.classList.toggle('seen', i < idx);
        if (i === idx) {
          b.setAttribute('aria-current', 'step'); b.style.setProperty('--c', (PLACE[STOPS[i].id] || {}).color || '#f3e600');
          const r = el.rail; // keep the current stop in view when the rail scrolls sideways (phones)
          if (r.scrollWidth > r.clientWidth + 2) r.scrollLeft = Math.max(0, b.offsetLeft - (r.clientWidth - b.offsetWidth) / 2);
        } else b.removeAttribute('aria-current');
      });
    }
    const on = s.labelsVis > 0.02;
    if (on !== labelsOn) { labelsOn = on; el.labels.inert = !on; el.labels.style.visibility = on ? 'visible' : 'hidden'; }
    if (on) {
      for (const L of labelEls) {
        const q = s.project(L.a.x, L.a.y, L.a.z, L.a.id);
        if (!q) { L.b.style.opacity = '0'; L.t.style.pointerEvents = 'none'; continue; }
        const hw = L.hw || (L.hw = L.b.offsetWidth / 2 || 0.01); // half the tag's width: a tag reaching over the sheet's edge hides too
        const under = q.y - 32 > sheetTop && q.x + hw > sheetLeft && q.x - hw < sheetRight;
        const fade = (L.a.street ? smooth(0.12, 0.3, s.p) * (1 - smooth(0.42, 0.52, s.p)) : 1) * smooth(topBottom + 52, topBottom + 84, q.y) * (under ? 0 : 1);
        L.b.style.transform = `translate3d(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        L.b.style.opacity = (s.labelsVis * fade).toFixed(3);
        L.t.style.pointerEvents = s.labelsVis * fade > 0.3 ? 'auto' : 'none';
      }
    }
    // entrance scanner: corner brackets around the door and its sign
    const r = s.scan;
    if (r) {
      let x0 = clamp(r.x0, 10, s.vw - 10), x1 = clamp(r.x1, 10, s.vw - 10);
      let y0 = clamp(r.y0, topBottom + 30, s.vh - 56), y1 = clamp(r.y1, topBottom + 30, s.vh - 56);
      // keep clear of the sheet: trim the bottom above it, or the left side beside it, whichever keeps more
      if (y1 > sheetTop - 12 && x0 < sheetRight + 12) {
        const keepAbove = (x1 - x0) * (Math.max(y0, Math.min(y1, sheetTop - 12)) - y0);
        const keepBeside = (x1 - Math.max(x0, Math.min(x1, sheetRight + 12))) * (y1 - y0);
        if (keepBeside > keepAbove && sheetRight + 12 < s.vw - 10) x0 = Math.max(x0, sheetRight + 12);
        else y1 = Math.max(y0, sheetTop - 12);
      }
      if (x1 - x0 > 44 && y1 - y0 > 44) {
        if (el.scan.hidden || scanId !== r.id) {
          scanId = r.id;
          el.scan.hidden = false;
          el.scan.style.setProperty('--pc', r.color);
          scanEls.tag.textContent = `${(PLACE[r.id] || {}).short || (PLACE[r.id] || {}).name || ""} · entrance`;
          el.scan.classList.remove('lock'); void el.scan.offsetWidth; el.scan.classList.add('lock');
        }
        placeCorner(scanEls.tl, x0, y0); placeCorner(scanEls.tr, x1 - 22, y0);
        placeCorner(scanEls.bl, x0, y1 - 22); placeCorner(scanEls.br, x1 - 22, y1 - 22);
        placeCorner(scanEls.tag, x0, y0 - 24);
      } else if (!el.scan.hidden) { el.scan.hidden = true; scanId = ''; }
    } else if (!el.scan.hidden) { el.scan.hidden = true; scanId = ''; }
    if (s.door && s.door.y > sheetTop - 24 && s.door.x > sheetLeft - 50 && s.door.x < sheetRight + 50) s.door = null; // hidden by the sheet
    if (s.door) {
      el.door.hidden = false;
      el.door.dataset.id = s.door.id;
      el.door.style.setProperty('--pc', s.door.color);
      el.door.style.transform = `translate3d(${s.door.x.toFixed(1)}px, ${s.door.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.door.setAttribute('aria-label', `Enter ${s.door.name}`);
    } else if (!el.door.hidden) el.door.hidden = true;
    el.haze.style.opacity = s.haze.toFixed(3);
    el.alt.classList.toggle('hide', s.alt < 4 || s.phase === 'sky');
  }

  // The visitor's weather (04-weather.js): one line under the wordmark (WEATHER.hud), and the data's credit
  // (Open-Meteo, CC BY 4.0) in the Directory whenever their data is on screen.
  function weather(text, info) {
    const line = $('wxLine'), credit = $('wxCredit');
    if (line && WEATHER.hud && text) {
      line.textContent = text;
      line.setAttribute('aria-label', 'Weather here: ' + text);
      if (line.hidden) { line.hidden = false; requestAnimationFrame(() => line.classList.add('in')); }
    }
    if (credit && info && info.status === 'live') {
      credit.hidden = false;
      credit.innerHTML = 'The weather in the city is yours, from <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0), by approximate location; nothing is stored.';
    }
  }

  function setSound(on) {
    const b = $('soundBtn');
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.innerHTML = `<span><span class="snd-w">Sound </span>${on ? 'on' : 'off'}</span>`; // narrow phones show the speaker and on/off
  }

  function fallback() {
    document.documentElement.classList.add('no-gl');
    sheetKey = 'fallback';
    el.sheet.innerHTML = `${tab('Interactive portfolio', SITE.owner)}${glitchTitle('h1', 'hero', SITE.name)}
      <p class="lede">This browser can't draw the city, so here is every building as a list.</p>
      <div class="actions"><button class="btn" data-dir type="button">Open the directory</button></div>`;
  }

  return { init, update, openDir, closeDir, setSound, weather, fallback, get dirOpen() { return !el.dir.hidden; }, get sheetTop() { return sheetTop; } };
})();
