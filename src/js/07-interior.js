// ============================================================================
// Interiors: the room you walk into, with the app on the big screen.
// LIVE_EMBED = true  → the live app runs in an iframe on that screen.
// LIVE_EMBED = false → an animated preview built from the app's real content.
// ============================================================================
const Interior = (() => {
  const $ = (id) => document.getElementById(id);
  const root = $('interior'), screen = $('screen'), note = $('screenNote'), tag = $('screenTag');
  const H = {};
  let current = null, att = null, hideTimer = 0, openTok = 0;

  function timers() {
    const ids = [];
    return { later: (fn, ms) => { ids.push(setTimeout(fn, ms)); }, clear: () => { ids.forEach(clearTimeout); ids.length = 0; } };
  }
  function div(cls, html) { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; }

  function devpopsAtt() {
    const el = div('att att-devpops', `
      <div class="att-top"><span class="att-k">devpops.in</span>
        <h3 class="att-h">A real website for your business, from €25</h3>
        <p class="att-p">Designed, built and hosted for small businesses. Launched in 3 days.</p></div>
      <div class="term" aria-hidden="true"><div class="term-head"><i></i><i></i><i></i><span>devpops · launch</span></div><pre class="term-body"></pre></div>
      <div class="plans">
        <div class="plan"><b>Launchpad</b><span class="price">€25</span><small>one-time</small><p>A single-page professional website.</p></div>
        <div class="plan"><b>Showcase</b><span class="price">€50</span><small>one-time</small><p>3–5 pages with a gallery, contact form and basic SEO.</p></div>
        <div class="plan"><b>Care plan</b><span class="price">€5</span><small>per month</small><p>Hosting, domain management, updates and personal support.</p></div>
      </div>`);
    const pre = el.querySelector('.term-body'), T = timers();
    const lines = [['$ ', 'devpops launch --plan showcase'], ['  ', 'design ............ ', 'ok'], ['  ', 'build ............. ', 'ok'], ['  ', 'host .............. ', 'ok'], ['  ', 'live in 3 days ', '✓']];
    function run() {
      pre.textContent = '';
      let i = 0;
      const step = () => {
        if (i >= lines.length) { T.later(run, 4200); return; }
        const [lead, txt, ok] = lines[i++];
        const row = document.createElement('div'); pre.appendChild(row);
        let k = 0;
        const type = () => {
          row.textContent = lead + txt.slice(0, ++k);
          if (k < txt.length) T.later(type, i === 1 ? 40 : 12);
          else { if (ok) { const s = document.createElement('span'); s.className = 'ok'; s.textContent = ok; row.appendChild(s); } T.later(step, 280); }
        };
        type();
      };
      step();
    }
    return { el, start() { if (reduceMotion) pre.textContent = lines.map((l) => l.join('')).join('\n'); else run(); }, stop: T.clear };
  }

  function shopAtt(p) {
    const el = div('att att-shop', `
      <div class="att-top"><span class="att-k">DevPops showcase · ${esc(p.addr)}</span>
        <h3 class="att-h">${esc(p.name)}</h3>
        <p class="att-p">Website for ${esc(p.blurb)}, built by DevPops.</p>
        <p class="att-mono">${esc(p.domain)}</p></div>
      <div class="mock" aria-hidden="true"><div class="mock-nav"><b></b><i></i><i></i><i></i></div>
        <div class="mock-hero"><b></b><b></b><span></span></div><div class="mock-grid"><i></i><i></i><i></i></div></div>`);
    return { el, start() {}, stop() {} };
  }

  function agileAtt() {
    const players = ['AM', 'DV', 'IO', 'RS', 'TC'];
    const el = div('att att-poker', `
      <div class="att-top"><span class="att-k">agilestate.run · example round</span>
        <h3 class="att-h">Planning poker, no signup</h3>
        <p class="att-p">Vote on story points in real time and get an AI estimate suggestion.</p></div>
      <div class="scales" aria-hidden="true"><span>Fibonacci</span><span>T-shirt</span><span>Powers of 2</span></div>
      <div class="ptable" aria-hidden="true">${players.map((w) => `<div class="seat"><div class="pcard"><div class="pface back"></div><div class="pface front"></div></div><span class="who">${w}</span></div>`).join('')}</div>
      <p class="verdict"></p>`);
    const rounds = [
      { s: 0, v: ['5', '3', '5', '8', '5'], c: '5' },
      { s: 1, v: ['M', 'S', 'M', 'L', 'M'], c: 'M' },
      { s: 2, v: ['4', '4', '8', '2', '4'], c: '4' },
    ];
    const T = timers(), cards = [...el.querySelectorAll('.pcard')], scales = [...el.querySelectorAll('.scales span')];
    const verdict = el.querySelector('.verdict');
    let r = 0;
    function round() {
      const R = rounds[r++ % rounds.length];
      scales.forEach((s, i) => s.classList.toggle('on', i === R.s));
      verdict.innerHTML = '&nbsp;';
      cards.forEach((c) => c.classList.remove('flip'));
      T.later(() => {
        cards.forEach((c, i) => { c.querySelector('.front').textContent = R.v[i]; });
        cards.forEach((c, i) => T.later(() => c.classList.add('flip'), 350 + i * 300));
        T.later(() => { verdict.innerHTML = `Consensus <b>${R.c}</b> · AI suggests <b>${R.c}</b>`; }, 350 + cards.length * 300 + 250);
        T.later(round, 5200);
      }, 450);
    }
    return {
      el,
      start() {
        if (reduceMotion) { const R = rounds[0]; scales[0].classList.add('on'); cards.forEach((c, i) => { c.querySelector('.front').textContent = R.v[i]; c.classList.add('flip'); }); verdict.innerHTML = 'Consensus <b>5</b> · AI suggests <b>5</b>'; }
        else round();
      },
      stop: T.clear,
    };
  }

  function knightsAtt() {
    const el = div('att att-knights', `
      <div class="castle" aria-hidden="true"><div class="tw l"></div><div class="tw r"></div><div class="keep"></div><div class="wall"></div><div class="gate"></div><i class="torch l"></i><i class="torch r"></i><i class="flag"></i></div>
      <div class="att-top center"><span class="att-k">K9TS · knights.quest</span>
        <h3 class="att-h">Knights Quest</h3>
        <p class="att-p">Learn Kubernetes as a medieval RPG: real kubectl challenges in a simulated cluster, from Squire to King.</p>
        <p class="blink">Being rebuilt · back soon</p></div>`);
    return { el, start() {}, stop() {} };
  }

  function sergiuAtt() {
    const projects = [['devpops', 'Engineering studio: software, DevOps, cloud'], ['agilestate', 'Free scrum planning poker with AI'], ['knights', 'Kubernetes as a medieval RPG (back soon)']];
    const el = div('att att-profile', `
      <div class="att-top"><span class="att-k">sergiupopa.work</span>
        <h3 class="att-h">Sergiu Popa</h3>
        <p class="typed"><span></span><i class="caret" aria-hidden="true"></i></p>
        <p class="att-p">Based in Bucharest, Romania. Builds reliable systems for startups and SMBs.</p></div>
      <div class="chips">${['Kubernetes', 'Docker', 'Azure DevOps', 'CI/CD pipelines', 'Infrastructure automation'].map((c) => `<span class="chip">${c}</span>`).join('')}</div>
      <div class="proj"><span class="att-k">Projects in this city</span><div class="proj-row">${projects.map(([id, d]) =>
        `<button type="button" class="proj-btn" data-hop="${id}" style="--pc:${PLACE[id].color}"><b>${esc(PLACE[id].name)}</b><span>${esc(d)}</span></button>`).join('')}</div></div>`);
    const T = timers(), span = el.querySelector('.typed span'), txt = 'DevOps Engineer & Automation Strategist';
    return {
      el,
      start() {
        if (reduceMotion) { span.textContent = txt; return; }
        let k = 0; const type = () => { span.textContent = txt.slice(0, ++k); if (k < txt.length) T.later(type, 45); }; T.later(type, 300);
      },
      stop: T.clear,
    };
  }

  function makeAttract(p) {
    if (p.kind === 'shop') return shopAtt(p);
    return ({ devpops: devpopsAtt, agilestate: agileAtt, knights: knightsAtt, sergiu: sergiuAtt }[p.id] || shopAtt)(p);
  }

  function init(handlers) {
    Object.assign(H, handlers);
    $('exitBtn').addEventListener('click', () => H.exit());
    root.addEventListener('click', (e) => { const t = e.target.closest('[data-hop]'); if (t) H.hop(t.dataset.hop); });
  }

  function open(place) {
    clearTimeout(hideTimer);
    if (att) { att.stop(); att = null; }
    current = place;
    root.style.setProperty('--c', place.color);
    $('intAddr').textContent = place.addr + (place.parent ? ' · DevPops showcase' : '');
    $('intName').textContent = place.name;
    const a = $('intOpen'); a.href = place.url; a.textContent = `Open ${place.domain} ↗`;
    tag.textContent = `${LIVE_EMBED ? 'Live' : 'Preview'} · ${place.domain}`;
    screen.textContent = '';
    screen.classList.toggle('preview', !LIVE_EMBED);
    if (LIVE_EMBED) {
      const f = document.createElement('iframe');
      f.src = place.url; f.title = place.name;
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      f.allow = 'clipboard-write; fullscreen';
      screen.appendChild(f);
      note.innerHTML = `Screen blank? <a href="${place.url}" target="_blank" rel="noopener">Open ${esc(place.domain)} directly ↗</a>`;
    } else {
      att = makeAttract(place);
      screen.appendChild(att.el);
      att.start();
      note.textContent = `A preview of ${place.domain}. Use “Open ${place.domain}” for the live site.`;
    }
    root.hidden = false;
    root.classList.remove('jack'); void root.offsetWidth; root.classList.add('jack');
    const tok = ++openTok;
    requestAnimationFrame(() => { if (tok === openTok && current) root.classList.add('on'); });
    $('exitBtn').focus({ preventScroll: true });
  }

  function close() {
    openTok++;
    if (att) { att.stop(); att = null; }
    root.classList.remove('on');
    current = null;
    hideTimer = setTimeout(() => { if (!root.classList.contains('on')) { root.hidden = true; screen.textContent = ''; } }, 280);
  }

  return { init, open, close, get current() { return current; } };
})();
