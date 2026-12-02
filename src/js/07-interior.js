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

  // devpops.in today, from DEVPOPS_SITE (01-config.js): hero, its pipeline figure, services, work and contact.
  function devpopsAtt() {
    const D = DEVPOPS_SITE;
    const link = (c, cls) => `<a class="${cls}" href="${c.href}" target="_blank" rel="noopener">${esc(c.label)}</a>`;
    const el = div('att att-devpops', `
      <div class="dp-top"><span class="dp-mark">devpops<i>.</i></span>
        <div class="dp-ctas">${D.ctas.map((c) => link(c, c.primary ? 'dp-btn' : 'dp-btn ghost')).join('')}</div></div>
      <div class="att-top"><span class="att-k">${esc(D.eyebrow)}</span>
        <h3 class="att-h">${esc(D.title[0])}<em>${esc(D.title[1])}</em></h3>
        <p class="att-p">${esc(D.lead)}</p>
        <p class="att-mono">Stack · ${esc(D.stack)}</p></div>
      <div class="dp-pipe" aria-hidden="true"><div class="dp-pipe-head"><span>Change · ${esc(D.change)}</span><b class="dp-live"></b></div>
        <ol>${D.pipeline.map(([n, m]) => `<li><i></i><b>${esc(n)}</b><span>${esc(m)}</span></li>`).join('')}</ol></div>
      <div class="dp-sec"><span class="att-k">Services · four services, one engineer accountable for all of them</span>
        <div class="dp-grid">${D.services.map(([code, t, x]) => `<div class="dp-card"><small>${esc(code)}</small><b>${esc(t)}</b><p>${esc(x)}</p></div>`).join('')}</div></div>
      <div class="dp-sec"><span class="att-k">Work · built and running</span>
        <ul class="dp-work">${D.work.map((w) => `<li><span class="dp-w-txt"><b>${w.href ? link({ href: w.href, label: w.name }, '') : esc(w.name)}</b><small>${esc(w.meta)}</small><span>${esc(w.text)}</span></span><em class="${w.href ? 'on' : ''}">${esc(w.status)}</em></li>`).join('')}</ul></div>
      <p class="dp-foot">${D.links.map(([l, h]) => `<a href="${h}" target="_blank" rel="noopener">${esc(l)} ↗</a>`).join('')}<span>No sales sequence. One reply from me.</span></p>`);
    const T = timers(), steps = [...el.querySelectorAll('.dp-pipe li')], live = el.querySelector('.dp-live');
    const done = () => { steps.forEach((s) => { s.className = 'ok'; }); live.textContent = D.live; };
    function run() {
      steps.forEach((s) => { s.className = ''; });
      live.textContent = 'Shipping…';
      steps.forEach((s, i) => {
        T.later(() => { s.className = 'run'; }, 300 + i * 650);
        T.later(() => { s.className = 'ok'; if (i === steps.length - 1) { live.textContent = D.live; T.later(run, 3600); } }, 300 + i * 650 + 520);
      });
    }
    return { el, start() { if (reduceMotion) done(); else run(); }, stop: T.clear };
  }

  // The three showcase shops are DevPops concept sites for fictional businesses.
  function shopAtt(p) {
    const D = DEVPOPS_SITE;
    const el = div('att att-shop', `
      <div class="att-top"><span class="att-k">${esc(D.concept)} · ${esc(p.addr)}</span>
        <h3 class="att-h">${esc(p.name)}</h3>
        <p class="att-p">Concept website for ${esc(p.blurb)}, designed and built by DevPops.</p>
        <p class="att-mono">${esc(p.domain)}</p></div>
      <div class="mock" aria-hidden="true"><div class="mock-nav"><b></b><i></i><i></i><i></i></div>
        <div class="mock-hero"><b></b><b></b><span></span></div><div class="mock-grid"><i></i><i></i><i></i></div></div>
      <p><a class="dp-btn" href="${D.conceptCta.href}" target="_blank" rel="noopener">${esc(D.conceptCta.label)} →</a></p>`);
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
      <div class="att-top center"><span class="att-k">K9TS Knights Quest · offline</span>
        <h3 class="att-h">Knights Quest</h3>
        <p class="att-p">Learn Kubernetes as a medieval RPG: real kubectl challenges in a simulated cluster, from Squire to King.</p>
        <p class="blink">Being rebuilt · back soon</p></div>`);
    return { el, start() {}, stop() {} };
  }

  function sergiuAtt() {
    const projects = [['devpops', 'Engineering studio: software, DevOps, cloud, platform'], ['agilestate', 'Free scrum planning poker with AI'], ['knights', 'Kubernetes as a medieval RPG (back soon)']];
    const el = div('att att-profile', `
      <div class="att-top"><span class="att-k">sergiupopa.work</span>
        <h3 class="att-h">Sergiu Popa</h3>
        <p class="typed"><span></span><i class="caret" aria-hidden="true"></i></p>
        <p class="att-p">Based in Bucharest, Romania. Over 6 years of DevOps and automation, now moving into platform engineering. Builds reliable systems for startups and SMBs.</p>
        <p class="sp-ctas"><a class="dp-btn" href="https://sergiupopa.work/#contact" target="_blank" rel="noopener">Contact →</a><a class="dp-btn ghost" href="https://sergiupopa.work/Sergiu_Popa_CV.pdf" target="_blank" rel="noopener">Download CV ↗</a></p></div>
      <div class="chips">${['Kubernetes', 'Docker', 'Helm', 'Azure DevOps', 'GitHub Actions', 'Terraform', 'n8n', 'Grafana'].map((c) => `<span class="chip">${c}</span>`).join('')}</div>
      <div class="proj"><span class="att-k">Projects in this city</span><div class="proj-row">${projects.map(([id, d]) =>
        `<button type="button" class="proj-btn" data-hop="${id}" style="--pc:${PLACE[id].color}"><b>${esc(PLACE[id].name)}</b><span>${esc(d)}</span></button>`).join('')}</div></div>`);
    const T = timers(), span = el.querySelector('.typed span'), txt = 'DevOps Engineer | Automation Strategist | Platform Engineering';
    return {
      el,
      start() {
        if (reduceMotion) { span.textContent = txt; return; }
        let k = 0; const type = () => { span.textContent = txt.slice(0, ++k); if (k < txt.length) T.later(type, 28); }; T.later(type, 300);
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
    $('intAddr').textContent = place.addr + (place.parent ? ' · DevPops concept site' : '');
    $('intName').textContent = place.name;
    const a = $('intOpen'), live = LIVE_EMBED && !!place.url;
    a.hidden = !place.url;
    if (place.url) { a.href = place.url; a.textContent = `Open ${place.domain} ↗`; } else a.removeAttribute('href');
    tag.textContent = `${live ? 'Live' : 'Preview'} · ${place.domain || place.name}`;
    screen.textContent = '';
    screen.classList.toggle('preview', !live);
    if (live) {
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
      note.textContent = place.url ? `A preview of ${place.domain}. Use “Open ${place.domain}” for the live site.`
        : `${place.name} is offline while it is rebuilt. This is a preview.`;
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
