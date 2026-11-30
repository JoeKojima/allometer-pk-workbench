/* Allometer — client-side behaviour for the four screens.
   All compound, sponsor and study data is fictional sample data.
   Methodology figures (fold error, within-2-fold, R-squared, species coverage)
   come from the team's own scoping run — see the model card. */

(function () {
  'use strict';

  /* ---------------- theme ---------------- */

  var THEME_KEY = 'allometer-theme';

  function readTheme() {
    try { return localStorage.getItem(THEME_KEY); } catch (e) { return null; }
  }
  function writeTheme(v) {
    try { localStorage.setItem(THEME_KEY, v); } catch (e) { /* private mode, blocked storage */ }
  }
  function resolved() {
    var set = document.documentElement.getAttribute('data-theme');
    if (set === 'dark' || set === 'light') return set;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function applyTheme(v) {
    if (v === 'dark' || v === 'light') document.documentElement.setAttribute('data-theme', v);
    else document.documentElement.removeAttribute('data-theme');
    var btn = document.querySelector('.theme-btn');
    if (btn) {
      var now = resolved();
      btn.textContent = now === 'dark' ? 'Light' : 'Dark';
      btn.setAttribute('aria-label', 'Switch to ' + (now === 'dark' ? 'light' : 'dark') + ' theme');
    }
  }

  var stored = readTheme();
  if (stored) applyTheme(stored); else applyTheme(null);

  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('.theme-btn');
    if (!btn) return;
    var next = resolved() === 'dark' ? 'light' : 'dark';
    writeTheme(next);
    applyTheme(next);
  });

  /* ---------------- sample compound series ---------------- */

  var COMPOUNDS = [
    { id: 'BTX-4417', chemotype: 'Aminopyrimidine', rat: true,  dog: true,  monkey: true,  cl: 4.3,  vss: 1.6, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Needs review', href: 'prediction.html' },
    { id: 'BTX-4221', chemotype: 'Aminopyrimidine', rat: true,  dog: true,  monkey: true,  cl: 2.1,  vss: 0.9, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Signed off',   href: null },
    { id: 'BTX-4392', chemotype: 'Aminopyrimidine', rat: true,  dog: true,  monkey: false, cl: 7.1,  vss: 2.0, method: 'Rat + dog allometry',   gmfe: 2.31, domain: 'In domain',      review: 'Needs review', href: null },
    { id: 'BTX-4710', chemotype: 'Pyrazolopyridine', rat: true, dog: true,  monkey: true,  cl: 12.6, vss: 3.1, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Signed off',   href: null },
    { id: 'BTX-4508', chemotype: 'Pyrazolopyridine', rat: true, dog: false, monkey: false, cl: 9.8,  vss: 2.4, method: 'Rat single-species',    gmfe: 2.61, domain: 'Edge of domain', review: 'Needs review', href: null },
    { id: 'BTX-4663', chemotype: 'Macrocycle',      rat: false, dog: false, monkey: false, cl: 6.4,  vss: 1.8, method: 'Structure-only QSAR',   gmfe: 1.88, domain: 'Out of domain',  review: 'Blocked',      href: null },
    { id: 'WKN-118',  chemotype: 'Sulfonamide',     rat: true,  dog: true,  monkey: true,  cl: 1.4,  vss: 0.6, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Signed off',   href: null },
    { id: 'WKN-203',  chemotype: 'Sulfonamide',     rat: true,  dog: false, monkey: true,  cl: 5.2,  vss: 1.4, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Needs review', href: null }
  ];

  function pillClass(v) {
    if (v === 'In domain' || v === 'Signed off') return 'good';
    if (v === 'Edge of domain' || v === 'Needs review') return 'warn';
    if (v === 'Out of domain' || v === 'Blocked') return 'stop';
    return 'plain';
  }

  function chip(on, letter) {
    return '<span class="chip ' + (on ? 'on' : 'off') + '" title="' +
      (on ? 'IV PK measured' : 'no IV PK') + '">' + letter + '</span>';
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* ---------------- screen 1: program workspace ---------------- */

  var tbody = document.getElementById('compound-rows');
  if (tbody) {
    var qEl = document.getElementById('f-q');
    var cEl = document.getElementById('f-chemotype');
    var sEl = document.getElementById('f-species');
    var rEl = document.getElementById('f-review');
    var countEl = document.getElementById('row-count');

    (function fillChemotypes() {
      var seen = {};
      COMPOUNDS.forEach(function (c) { seen[c.chemotype] = true; });
      Object.keys(seen).sort().forEach(function (k) {
        var o = document.createElement('option');
        o.value = k; o.textContent = k;
        cEl.appendChild(o);
      });
    }());

    function speciesCount(c) {
      return (c.rat ? 1 : 0) + (c.dog ? 1 : 0) + (c.monkey ? 1 : 0);
    }

    function matches(c) {
      var q = (qEl.value || '').trim().toLowerCase();
      if (q && c.id.toLowerCase().indexOf(q) === -1 && c.chemotype.toLowerCase().indexOf(q) === -1) return false;
      if (cEl.value && c.chemotype !== cEl.value) return false;
      if (sEl.value === 'all3' && speciesCount(c) !== 3) return false;
      if (sEl.value === 'monkey' && !c.monkey) return false;
      if (sEl.value === 'none' && speciesCount(c) !== 0) return false;
      if (rEl.value && c.review !== rEl.value) return false;
      return true;
    }

    function render() {
      var rows = COMPOUNDS.filter(matches);
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="8"><div class="empty">No compounds match these filters.</div></td></tr>';
      } else {
        tbody.innerHTML = rows.map(function (c) {
          var name = c.href
            ? '<a href="' + c.href + '">' + esc(c.id) + '</a>'
            : '<span class="mono">' + esc(c.id) + '</span>';
          return '<tr>' +
            '<td>' + name + '</td>' +
            '<td>' + esc(c.chemotype) + '</td>' +
            '<td><span class="chips">' + chip(c.rat, 'R') + chip(c.dog, 'D') + chip(c.monkey, 'M') + '</span></td>' +
            '<td class="n">' + c.cl.toFixed(1) + '</td>' +
            '<td class="n">' + c.vss.toFixed(1) + '</td>' +
            '<td>' + esc(c.method) + '</td>' +
            '<td class="n">' + c.gmfe.toFixed(2) + '&times;</td>' +
            '<td><span class="pill ' + pillClass(c.domain) + '">' + esc(c.domain) + '</span> ' +
                '<span class="pill ' + pillClass(c.review) + '">' + esc(c.review) + '</span></td>' +
            '</tr>';
        }).join('');
      }
      countEl.textContent = rows.length === COMPOUNDS.length
        ? COMPOUNDS.length + ' compounds'
        : rows.length + ' of ' + COMPOUNDS.length + ' compounds';
    }

    [qEl, cEl, sEl, rEl].forEach(function (el) {
      el.addEventListener('input', render);
      el.addEventListener('change', render);
    });

    var reset = document.getElementById('f-reset');
    if (reset) reset.addEventListener('click', function () {
      qEl.value = ''; cEl.value = ''; sEl.value = ''; rEl.value = '';
      render();
    });

    (function tiles() {
      var all3 = COMPOUNDS.filter(function (c) { return speciesCount(c) === 3; }).length;
      var pending = COMPOUNDS.filter(function (c) { return c.review === 'Needs review'; }).length;
      var out = COMPOUNDS.filter(function (c) { return c.domain === 'Out of domain'; }).length;
      var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
      set('t-total', COMPOUNDS.length);
      set('t-all3', all3);
      set('t-pending', pending);
      set('t-out', out);
    }());

    render();
  }

  /* ---------------- screen 2: human PK prediction ---------------- */

  var methodBody = document.getElementById('method-rows');
  if (methodBody) {
    var METHODS = [
      { key: 'monkey',     name: 'Monkey single-species',   short: 'Monkey',   basis: 'Exponent 0.75 from measured cynomolgus CL', cl: 4.3, vss: 1.6, clGmfe: 1.87, vssGmfe: 1.59, within: '60.4%', recommended: true },
      { key: 'multifit',   name: 'Multi-species allometry', short: 'Multi b',  basis: 'Three species, exponent fitted on this compound (b = 0.66)', cl: 4.6, vss: 1.9, clGmfe: 2.31, vssGmfe: 2.03, within: '56.2%' },
      { key: 'multifixed', name: 'Multi-species, fixed 0.75', short: 'Multi .75', basis: 'Three species, exponent held at 0.75', cl: 6.1, vss: 1.8, clGmfe: 2.19, vssGmfe: 1.98, within: '58.3%' },
      { key: 'dog',        name: 'Dog single-species',      short: 'Dog',      basis: 'Exponent 0.75 from measured beagle CL', cl: 6.8, vss: 1.8, clGmfe: 2.52, vssGmfe: 1.92, within: '51.0%' },
      { key: 'rat',        name: 'Rat single-species',      short: 'Rat',      basis: 'Exponent 0.75 from measured rat CL', cl: 7.8, vss: 2.1, clGmfe: 2.61, vssGmfe: 2.01, within: '46.9%' },
      { key: 'qsar',       name: 'Structure-only QSAR',     short: 'QSAR',     basis: 'Fingerprints and descriptors; no animal data used', cl: 9.2, vss: 2.9, clGmfe: 1.88, vssGmfe: 2.38, within: '— see note' }
    ];

    var DEFAULT_KEY = 'monkey';
    var selKey = DEFAULT_KEY;

    function halfLife(cl, vss) {
      // t-half (h) = ln2 * Vss(L/kg) * 1000 / CL(mL/min/kg) / 60
      return 0.693 * vss * 1000 / cl / 60;
    }
    function band(v, fold) {
      return (v / fold).toFixed(1) + ' – ' + (v * fold).toFixed(1);
    }
    function find(key) {
      for (var i = 0; i < METHODS.length; i += 1) if (METHODS[i].key === key) return METHODS[i];
      return METHODS[0];
    }

    function renderMethods() {
      methodBody.innerHTML = METHODS.map(function (m) {
        var cls = [];
        if (m.key === selKey) cls.push('sel');
        if (m.recommended) cls.push('rec');
        cls.push('clickable');
        return '<tr class="' + cls.join(' ') + '" data-key="' + m.key + '" tabindex="0" role="button" ' +
          'aria-pressed="' + (m.key === selKey) + '" aria-label="Use ' + esc(m.name) + '">' +
          '<td><strong>' + esc(m.name) + '</strong>' + (m.recommended ? ' <span class="pill good">Default</span>' : '') +
            '<div class="foot" style="white-space:normal;max-width:30ch">' + esc(m.basis) + '</div></td>' +
          '<td class="n">' + m.cl.toFixed(1) + '</td>' +
          '<td class="n">' + m.vss.toFixed(1) + '</td>' +
          '<td class="n">' + halfLife(m.cl, m.vss).toFixed(1) + '</td>' +
          '<td class="n">' + m.clGmfe.toFixed(2) + '&times; / ' + m.vssGmfe.toFixed(2) + '&times;</td>' +
          '<td class="n">' + esc(m.within) + '</td>' +
          '</tr>';
      }).join('');
    }

    function renderStrip() {
      var track = document.getElementById('strip-track');
      if (!track) return;
      var MAX = 12;
      track.innerHTML = '<div class="base"></div>' + METHODS.map(function (m, i) {
        var pct = Math.min(100, (m.cl / MAX) * 100);
        var isSel = m.key === selKey;
        var cls = 'tick' + (isSel ? ' is-sel' : '') + (m.recommended && !isSel ? ' is-rec' : '');
        return '<div class="' + cls + '" style="left:' + pct.toFixed(2) + '%"></div>' +
          '<div class="lab ' + (i % 2 === 0 ? 'up' : 'down') + (isSel ? ' is-sel' : '') +
          '" style="left:' + pct.toFixed(2) + '%">' + esc(m.short) + '</div>';
      }).join('');
    }

    function renderSelected() {
      var m = find(selKey);
      var set = function (id, v) { var el = document.getElementById(id); if (el) el.innerHTML = v; };
      set('p-cl', m.cl.toFixed(1));
      set('p-vss', m.vss.toFixed(1));
      set('p-thalf', halfLife(m.cl, m.vss).toFixed(1));
      set('p-cl-ci', band(m.cl, m.clGmfe) + ' mL/min/kg');
      set('p-vss-ci', band(m.vss, m.vssGmfe) + ' L/kg');
      set('p-thalf-ci', 'from the same interval');
      set('p-method', esc(m.name));

      var ov = document.getElementById('override');
      if (ov) {
        if (m.key === DEFAULT_KEY) {
          ov.hidden = true;
        } else {
          ov.hidden = false;
          var d = find(DEFAULT_KEY);
          document.getElementById('ov-text').innerHTML =
            'You have selected <strong>' + esc(m.name) + '</strong> over the default (' + esc(d.name) +
            ', ' + d.cl.toFixed(1) + ' mL/min/kg). Sign-off will require a written justification, ' +
            'and the change is recorded in the audit log against your user.';
        }
      }

      var fwd = document.getElementById('carry-forward');
      if (fwd) fwd.textContent = 'Carry ' + m.short + ' forward to dose projection';
    }

    function pick(key) {
      selKey = key;
      renderMethods();
      renderStrip();
      renderSelected();
    }

    methodBody.addEventListener('click', function (ev) {
      var tr = ev.target.closest('tr[data-key]');
      if (tr) pick(tr.getAttribute('data-key'));
    });
    methodBody.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var tr = ev.target.closest('tr[data-key]');
      if (tr) { ev.preventDefault(); pick(tr.getAttribute('data-key')); }
    });

    pick(DEFAULT_KEY);
  }

  /* ---------------- screen 3: first-in-human dose ---------------- */

  var cohortBody = document.getElementById('cohort-rows');
  if (cohortBody) {
    var MIN_HED = 4.84;      // mg/kg, monkey — the most sensitive species
    var BODY_WEIGHT = 60;    // kg, reference adult
    var AUC_PER_MG = 29.07;  // ng.h/mL per mg, from CL/F = 0.573 L/h/kg
    var TARGET_AUC = 2000;   // ng.h/mL
    var NOAEL_AUC = 14880;   // ng.h/mL at the monkey NOAEL
    var EFFICACIOUS = 69;    // mg

    var sfEl = document.getElementById('d-sf');
    var startEl = document.getElementById('d-start');

    function render() {
      var sf = parseFloat(sfEl.value);
      var start = parseFloat(startEl.value);
      var mrsd = (MIN_HED / sf) * BODY_WEIGHT;

      var set = function (id, v) { var el = document.getElementById(id); if (el) el.innerHTML = v; };
      set('d-mrsd', mrsd.toFixed(1));
      set('d-mrsd-basis', 'monkey HED ' + MIN_HED.toFixed(2) + ' mg/kg ÷ ' + sf + ' × ' + BODY_WEIGHT + ' kg');
      set('d-ratio', (EFFICACIOUS / mrsd).toFixed(1));

      var over = document.getElementById('d-over');
      if (over) {
        over.hidden = start <= mrsd;
        if (!over.hidden) {
          document.getElementById('d-over-text').innerHTML =
            'The selected starting dose of <strong>' + start + ' mg</strong> is above the safety-limited ' +
            'maximum recommended starting dose of <strong>' + mrsd.toFixed(1) + ' mg</strong>. ' +
            'This cannot be filed without a documented rationale and, in most cases, a protocol amendment.';
        }
      }

      var rows = [];
      for (var i = 0; i < 6; i += 1) {
        var dose = start * Math.pow(2, i);
        var auc = dose * AUC_PER_MG;
        var frac = auc / TARGET_AUC;
        var margin = NOAEL_AUC / auc;
        var atTarget = frac >= 1;
        var thinMargin = margin < 10;
        var note, cls = '';
        if (atTarget && thinMargin) { note = 'At target, margin under 10-fold'; cls = 'stop'; }
        else if (thinMargin)        { note = 'Margin under 10-fold';           cls = 'stop'; }
        else if (atTarget)          { note = 'At or above target exposure';    cls = 'good'; }
        else                        { note = 'Below target exposure';          cls = 'plain'; }
        rows.push(
          '<tr>' +
          '<td class="n">' + (i + 1) + '</td>' +
          '<td class="n">' + (dose % 1 === 0 ? dose : dose.toFixed(1)) + '</td>' +
          '<td class="n">' + Math.round(auc).toLocaleString('en-US') + '</td>' +
          '<td class="n">' + (frac * 100).toFixed(0) + '%</td>' +
          '<td class="n">' + margin.toFixed(1) + '&times;</td>' +
          '<td><span class="pill ' + cls + '">' + note + '</span></td>' +
          '</tr>'
        );
      }
      cohortBody.innerHTML = rows.join('');
    }

    sfEl.addEventListener('change', render);
    startEl.addEventListener('change', render);
    render();
  }

  /* ---------------- screen 4: model card bars ---------------- */

  document.querySelectorAll('[data-bar]').forEach(function (el) {
    var pct = parseFloat(el.getAttribute('data-bar'));
    var max = parseFloat(el.getAttribute('data-bar-max') || '100');
    var fill = el.querySelector('.fl');
    if (fill) fill.style.width = Math.max(0, Math.min(100, (pct / max) * 100)).toFixed(2) + '%';
  });
}());
