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

  var BASE_COMPOUNDS = [
    { id: 'BTX-4417', chemotype: 'Aminopyrimidine', rat: true,  dog: true,  monkey: true,  cl: 4.3,  vss: 1.6, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Needs review', href: 'prediction.html' },
    { id: 'BTX-4221', chemotype: 'Aminopyrimidine', rat: true,  dog: true,  monkey: true,  cl: 2.1,  vss: 0.9, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Signed off',   href: null },
    { id: 'BTX-4392', chemotype: 'Aminopyrimidine', rat: true,  dog: true,  monkey: false, cl: 7.1,  vss: 2.0, method: 'Rat + dog allometry',   gmfe: 2.31, domain: 'In domain',      review: 'Needs review', href: null },
    { id: 'BTX-4710', chemotype: 'Pyrazolopyridine', rat: true, dog: true,  monkey: true,  cl: 12.6, vss: 3.1, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Signed off',   href: null },
    { id: 'BTX-4508', chemotype: 'Pyrazolopyridine', rat: true, dog: false, monkey: false, cl: 9.8,  vss: 2.4, method: 'Rat single-species',    gmfe: 2.61, domain: 'Edge of domain', review: 'Needs review', href: null },
    { id: 'BTX-4663', chemotype: 'Macrocycle',      rat: false, dog: false, monkey: false, cl: 6.4,  vss: 1.8, method: 'Structure-only QSAR',   gmfe: 1.88, domain: 'Out of domain',  review: 'Blocked',      href: null },
    { id: 'WKN-118',  chemotype: 'Sulfonamide',     rat: true,  dog: true,  monkey: true,  cl: 1.4,  vss: 0.6, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Signed off',   href: null },
    { id: 'WKN-203',  chemotype: 'Sulfonamide',     rat: true,  dog: false, monkey: true,  cl: 5.2,  vss: 1.4, method: 'Monkey single-species', gmfe: 1.87, domain: 'In domain',      review: 'Needs review', href: null }
  ];

  /* ---------------- saved compounds (this browser only) ---------------- */

  var STORE_KEY = 'allometer-compounds';

  function loadSaved() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function saveAll(list) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); return true; }
    catch (e) { return false; }
  }

  var COMPOUNDS = loadSaved().concat(BASE_COMPOUNDS);

  function doseHref(c) {
    return 'dose.html?id=' + encodeURIComponent(c.id) +
      '&cl=' + encodeURIComponent(c.cl) +
      (c.vss == null ? '' : '&vss=' + encodeURIComponent(c.vss)) +
      '&method=' + encodeURIComponent(c.method || '');
  }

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
          var target = c.href || (c.mine ? doseHref(c) : null);
          var name = target
            ? '<a href="' + target + '">' + esc(c.id) + '</a>'
            : '<span class="mono">' + esc(c.id) + '</span>';
          return '<tr>' +
            '<td>' + name + (c.mine ? ' <span class="pill plain">Yours</span>' : '') + '</td>' +
            '<td>' + esc(c.chemotype) + '</td>' +
            '<td><span class="chips">' + chip(c.rat, 'R') + chip(c.dog, 'D') + chip(c.monkey, 'M') + '</span></td>' +
            '<td class="n">' + c.cl.toFixed(1) + '</td>' +
            '<td class="n">' + (c.vss == null ? '\u2014' : c.vss.toFixed(1)) + '</td>' +
            '<td>' + esc(c.method) + '</td>' +
            '<td class="n">' + (c.gmfe == null ? '\u2014' : Number(c.gmfe).toFixed(2) + '&times;') + '</td>' +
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

    var clearSaved = document.getElementById('f-clear-saved');
    if (clearSaved) {
      if (COMPOUNDS.some(function (c) { return c.mine; })) clearSaved.hidden = false;
      clearSaved.addEventListener('click', function () {
        saveAll([]);
        COMPOUNDS = BASE_COMPOUNDS.slice();
        clearSaved.hidden = true;
        render();
      });
    }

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
      { key: 'multifit',   name: 'Multi-species allometry', short: 'Multi b',  basis: 'Three species, exponent fitted on this compound (b = 0.66)', cl: 4.6, vss: 1.8, clGmfe: 2.31, vssGmfe: 2.03, within: '56.2%' },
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
      if (fwd) {
        fwd.textContent = 'Carry ' + m.short + ' forward to dose projection';
        fwd.href = doseHref({ id: 'BTX-4417', cl: m.cl, vss: m.vss, method: m.name });
      }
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
    var $d = function (id) { return document.getElementById(id); };
    var dnum = function (el) {
      if (!el) return null;
      var v = parseFloat(el.value);
      return isFinite(v) && v > 0 ? v : null;
    };
    var dHalfLife = function (cl, vss) { return 0.693 * vss * 1000 / cl / 60; };

    var params = new URLSearchParams(window.location.search);
    var pNum = function (k, dflt) { var v = parseFloat(params.get(k)); return isFinite(v) && v > 0 ? v : dflt; };
    var pStr = function (k, dflt) { var v = params.get(k); return v ? String(v).slice(0, 60) : dflt; };

    var CARRIED = params.has('cl');
    var CL = pNum('cl', 4.3);
    var VSS = pNum('vss', 1.6);
    var CMPD = pStr('id', 'BTX-4417');
    var METHOD = pStr('method', null);

    // Toxicology cannot be derived from pharmacokinetics, so the NOAELs are entered.
    // The defaults belong to the sample compound; a carried-in compound starts blank.
    var TOX = [
      { key: 'rat', label: 'Rat',    factor: 6.2, dflt: 45 },
      { key: 'dog', label: 'Dog',    factor: 1.8, dflt: 10 },
      { key: 'mky', label: 'Monkey', factor: 3.1, dflt: 15 }
    ];

    $d('d-title').textContent = CMPD + ' — starting dose';
    $d('crumb-id').textContent = CMPD;
    $d('d-source').textContent = CARRIED
      ? (METHOD ? 'carried from ' + METHOD : 'carried in from another screen')
      : 'sample compound — projected by monkey single-species scaling';
    $d('d-cl').textContent = CL.toFixed(1);
    $d('d-vss').textContent = VSS.toFixed(1);
    $d('d-thalf').textContent = dHalfLife(CL, VSS).toFixed(1);

    $d('d-hed-rows').innerHTML = TOX.map(function (t) {
      return '<tr data-tox="' + t.key + '">' +
        '<td><label for="d-noael-' + t.key + '">' + t.label + '</label></td>' +
        '<td class="n"><input class="cell" id="d-noael-' + t.key + '" type="number" step="0.1" min="0" ' +
          'inputmode="decimal" placeholder="&mdash;" value="' + (CARRIED ? '' : t.dflt) + '" ' +
          'aria-label="' + t.label + ' NOAEL"></td>' +
        '<td class="n">' + t.factor.toFixed(1) + '</td>' +
        '<td class="n" id="d-hed-' + t.key + '">—</td>' +
        '</tr>';
    }).join('');

    if (CARRIED) $d('d-noael-auc').value = '';

    function render() {
      var bw = dnum($d('d-bw')) || 70;
      var F = dnum($d('d-f')) || 0.45;
      var targetAuc = dnum($d('d-auc'));
      var noaelAuc = dnum($d('d-noael-auc'));
      var sf = parseFloat($d('d-sf').value);

      /* --- Route A: NOAEL -> human equivalent dose -> MRSD --- */
      var governing = null;
      TOX.forEach(function (t) {
        var n = dnum($d('d-noael-' + t.key));
        var cell = $d('d-hed-' + t.key);
        var row = document.querySelector('[data-tox="' + t.key + '"]');
        if (n === null) { cell.textContent = '—'; if (row) row.className = ''; return; }
        var hed = n / t.factor;
        cell.textContent = hed.toFixed(2);
        if (!governing || hed < governing.hed) governing = { label: t.label, hed: hed, key: t.key };
      });
      TOX.forEach(function (t) {
        var row = document.querySelector('[data-tox="' + t.key + '"]');
        if (row) row.className = (governing && governing.key === t.key) ? 'rec' : '';
      });

      var mrsd = governing ? (governing.hed / sf) * bw : null;
      $d('d-mrsd').textContent = mrsd === null ? '—' : mrsd.toFixed(1);
      $d('d-mrsd-basis').textContent = governing
        ? governing.label + ' HED ' + governing.hed.toFixed(2) + ' mg/kg ÷ ' + sf + ' × ' + bw + ' kg'
        : 'enter at least one NOAEL';

      /* --- Route B: target exposure -> dose --- */
      var clF = CL / F;                      // mL/min/kg
      var clFPerKg = clF * 0.06;             // L/h/kg
      var clFTotal = clFPerKg * bw;          // L/h
      var aucPerMg = 1000 / clFTotal;        // ng.h/mL per mg
      var efficacious = targetAuc ? targetAuc / aucPerMg : null;

      $d('d-routeb').innerHTML =
        '<dt>Projected CL</dt><dd>' + CL.toFixed(1) + ' mL/min/kg</dd>' +
        '<dt>CL/F at F = ' + F + '</dt><dd>' + clF.toFixed(2) + ' mL/min/kg = ' + clFPerKg.toFixed(3) + ' L/h/kg</dd>' +
        '<dt>Total CL/F</dt><dd>' + clFTotal.toFixed(1) + ' L/h at ' + bw + ' kg</dd>' +
        '<dt>Exposure per mg</dt><dd>' + aucPerMg.toFixed(2) + ' ng&middot;h/mL</dd>';

      $d('d-efficacious').textContent = efficacious === null ? '—' : efficacious.toFixed(0);
      $d('d-efficacious-basis').textContent = efficacious === null
        ? 'enter a target AUC'
        : (efficacious / bw).toFixed(2) + ' mg/kg × ' + bw + ' kg';

      /* --- which constraint binds --- */
      var bind = $d('d-binding');
      if (mrsd === null || efficacious === null) {
        bind.innerHTML = '<div class="callout"><span class="ttl">Both routes not yet computable</span><p>' +
          (mrsd === null ? 'Enter at least one animal NOAEL to derive the safety-limited dose. ' : '') +
          (efficacious === null ? 'Enter a target AUC to derive the exposure-guided dose. ' : '') +
          'The two are computed independently on purpose &mdash; comparing them is the point.</p></div>';
      } else if (efficacious > mrsd) {
        bind.innerHTML = '<div class="callout warn"><span class="ttl">Toxicology binds before efficacy is reached</span>' +
          '<p>The efficacious dose is <strong>' + (efficacious / mrsd).toFixed(1) + '×</strong> the safety-limited ' +
          'starting dose of ' + mrsd.toFixed(1) + ' mg. The study needs enough escalation steps to cross that gap, and the ' +
          'protocol should say in advance how exposure will be confirmed on the way up. This is the normal case, not an error ' +
          '&mdash; but it is the thing to flag in the investigator’s brochure.</p></div>';
      } else {
        bind.innerHTML = '<div class="callout good"><span class="ttl">Target exposure sits inside the safety limit</span>' +
          '<p>The efficacious dose of ' + efficacious.toFixed(0) + ' mg is below the maximum recommended starting dose of ' +
          mrsd.toFixed(1) + ' mg, with <strong>' + (mrsd / efficacious).toFixed(1) + '×</strong> of headroom. That is ' +
          'unusual and worth double-checking: confirm the NOAEL and the bioavailability assumption before relying on it.</p></div>';
      }

      /* --- escalation --- */
      var start = dnum($d('d-start')) || 1;
      var nCohorts = parseInt($d('d-cohorts').value, 10) || 6;
      var rows = [];
      for (var i = 0; i < nCohorts; i += 1) {
        var dose = start * Math.pow(2, i);
        var auc = dose * aucPerMg;
        var frac = targetAuc ? auc / targetAuc : null;
        var margin = noaelAuc ? noaelAuc / auc : null;
        var atTarget = frac !== null && frac >= 1;
        var thin = margin !== null && margin < 10;
        var note, cls;
        if (atTarget && thin)      { note = 'At target, margin under 10-fold'; cls = 'stop'; }
        else if (thin)             { note = 'Margin under 10-fold';            cls = 'stop'; }
        else if (atTarget)         { note = 'At or above target exposure';     cls = 'good'; }
        else if (frac === null)    { note = 'No target set';                   cls = 'plain'; }
        else                       { note = 'Below target exposure';           cls = 'plain'; }
        rows.push('<tr>' +
          '<td class="n">' + (i + 1) + '</td>' +
          '<td class="n">' + (dose % 1 === 0 ? dose : dose.toFixed(1)) + '</td>' +
          '<td class="n">' + Math.round(auc).toLocaleString('en-US') + '</td>' +
          '<td class="n">' + (frac === null ? '—' : (frac * 100).toFixed(0) + '%') + '</td>' +
          '<td class="n">' + (margin === null ? '—' : margin.toFixed(1) + '&times;') + '</td>' +
          '<td><span class="pill ' + cls + '">' + note + '</span></td>' +
          '</tr>');
      }
      cohortBody.innerHTML = rows.join('');

      var over = $d('d-over');
      over.hidden = !(mrsd !== null && start > mrsd);
      if (!over.hidden) {
        $d('d-over-text').innerHTML = 'The selected starting dose of <strong>' + start + ' mg</strong> is above the ' +
          'safety-limited maximum recommended starting dose of <strong>' + mrsd.toFixed(1) + ' mg</strong>. This cannot be ' +
          'filed without a documented rationale and, in most cases, a protocol amendment.';
      }

      $d('d-margin-note').textContent = noaelAuc
        ? 'Margin is the NOAEL exposure (' + noaelAuc.toLocaleString('en-US') +
          ' ng·h/mL) divided by the predicted human exposure at that dose. Cohorts are flagged below 10-fold.'
        : 'Enter the exposure at the NOAEL above to see safety margins for each cohort.';

      return { mrsd: mrsd };
    }

    var watched = ['d-f', 'd-auc', 'd-bw', 'd-noael-auc', 'd-start', 'd-sf', 'd-cohorts'];
    TOX.forEach(function (t) { watched.push('d-noael-' + t.key); });
    watched.forEach(function (id) {
      var el = $d(id);
      if (!el) return;
      el.addEventListener('input', render);
      el.addEventListener('change', render);
    });

    $d('d-use-mrsd').addEventListener('click', function () {
      var r = render();
      if (r.mrsd === null) return;
      var v = r.mrsd >= 10 ? Math.floor(r.mrsd) : Math.floor(r.mrsd * 10) / 10;
      $d('d-start').value = v;
      render();
    });

    render();
  }

  /* ---------------- new projection: closed-form allometry ---------------- */

  var ncIdEl = document.getElementById('nc-id');
  if (ncIdEl) {
    var $ = function (id) { return document.getElementById(id); };
    var num = function (el) {
      if (!el) return null;
      var v = parseFloat(el.value);
      return isFinite(v) && v > 0 ? v : null;
    };

    var SPECIES = [
      { key: 'rat', label: 'Rat',    cl: 'nc-rat-cl', vss: 'nc-rat-vss', bw: 'nc-rat-bw', gmfeCl: 2.61, gmfeVss: 2.01, r2: '0.034' },
      { key: 'dog', label: 'Dog',    cl: 'nc-dog-cl', vss: 'nc-dog-vss', bw: 'nc-dog-bw', gmfeCl: 2.52, gmfeVss: 1.92, r2: '0.040' },
      { key: 'mky', label: 'Monkey', cl: 'nc-mky-cl', vss: 'nc-mky-vss', bw: 'nc-mky-bw', gmfeCl: 1.87, gmfeVss: 1.59, r2: '0.559' }
    ];

    var ORDER = ['mky', 'multifixed', 'dog', 'rat', 'multifit'];

    function geoMean(a) {
      var t = 0;
      for (var i = 0; i < a.length; i += 1) t += Math.log(a[i]);
      return Math.exp(t / a.length);
    }
    // CL per kg scales as W^(b-1); with b = 0.75 that is (Wa/Wh)^0.25.
    function scalePerKg(perKg, wA, wH, b) { return perKg * Math.pow(wA / wH, 1 - b); }
    function fitPowerLaw(points) {
      var n = points.length, i, sx = 0, sy = 0, sxy = 0, sxx = 0;
      var xs = [], ys = [];
      for (i = 0; i < n; i += 1) { xs.push(Math.log10(points[i].w)); ys.push(Math.log10(points[i].total)); }
      for (i = 0; i < n; i += 1) { sx += xs[i]; sy += ys[i]; }
      var mx = sx / n, my = sy / n;
      for (i = 0; i < n; i += 1) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
      if (sxx === 0) return null;
      var b = sxy / sxx;
      return { b: b, a: Math.pow(10, my - b * mx) };
    }
    function halfLife(cl, vss) { return 0.693 * vss * 1000 / cl / 60; }

    function compute() {
      var wH = num($('nc-human-bw')) || 70;
      var sp = SPECIES.map(function (d) {
        return { def: d, key: d.key, label: d.label,
                 cl: num($(d.cl)), vss: num($(d.vss)), bw: num($(d.bw)) || 1 };
      });
      var withCl = sp.filter(function (x) { return x.cl !== null; });
      var withVss = sp.filter(function (x) { return x.vss !== null; });
      var vssMean = withVss.length ? geoMean(withVss.map(function (x) { return x.vss; })) : null;

      var rows = [];
      sp.forEach(function (x) {
        if (x.cl === null) return;
        var factor = Math.pow(x.bw / wH, 0.25);
        rows.push({
          key: x.key,
          name: x.label + ' single-species',
          basis: 'Exponent 0.75 on measured ' + x.label.toLowerCase() + ' clearance',
          cl: scalePerKg(x.cl, x.bw, wH, 0.75),
          vss: x.vss,
          vssNote: x.vss === null ? 'no ' + x.label.toLowerCase() + ' VDss entered' : null,
          gmfeCl: x.def.gmfeCl,
          gmfeVss: x.def.gmfeVss,
          working: x.cl.toFixed(1) + ' × (' + x.bw + ' / ' + wH + ')^0.25 = ' +
                   x.cl.toFixed(1) + ' × ' + factor.toFixed(3) + ' = ' +
                   scalePerKg(x.cl, x.bw, wH, 0.75).toFixed(1) + ' mL/min/kg'
        });
      });

      if (withCl.length >= 2) {
        var pts = withCl.map(function (x) { return { w: x.bw, total: x.cl * x.bw }; });
        var as = pts.map(function (p) { return p.total / Math.pow(p.w, 0.75); });
        var aGm = geoMean(as);
        var clFixed = aGm * Math.pow(wH, 0.75) / wH;
        rows.push({
          key: 'multifixed',
          name: 'Multi-species, fixed b = 0.75',
          basis: withCl.length + ' species, exponent held at 0.75',
          cl: clFixed, vss: vssMean,
          vssNote: withVss.length ? 'geometric mean of ' + withVss.length + ' species, per kg' : 'no VDss entered',
          gmfeCl: 2.19, gmfeVss: 1.98,
          working: 'a = ' + aGm.toFixed(2) + ' (geometric mean across species), CL = a × ' +
                   wH + '^0.75 / ' + wH + ' = ' + clFixed.toFixed(1) + ' mL/min/kg'
        });
        var f = fitPowerLaw(pts);
        if (f) {
          var clFit = f.a * Math.pow(wH, f.b) / wH;
          rows.push({
            key: 'multifit',
            name: 'Multi-species, fitted b',
            basis: withCl.length + ' species, exponent fitted on this compound (b = ' + f.b.toFixed(2) + ')',
            cl: clFit, vss: vssMean,
            vssNote: withVss.length ? 'geometric mean of ' + withVss.length + ' species, per kg' : 'no VDss entered',
            gmfeCl: 2.31, gmfeVss: 2.03,
            working: 'b = ' + f.b.toFixed(2) + ', a = ' + f.a.toFixed(2) + ', CL = a × ' +
                     wH + '^' + f.b.toFixed(2) + ' / ' + wH + ' = ' + clFit.toFixed(1) + ' mL/min/kg'
          });
        }
      }

      var best = null;
      for (var i = 0; i < ORDER.length && !best; i += 1) {
        for (var j = 0; j < rows.length; j += 1) if (rows[j].key === ORDER[i]) { best = rows[j]; break; }
      }

      return { rows: rows, best: best, sp: sp, withCl: withCl, withVss: withVss, wH: wH,
               hasMonkey: sp.some(function (x) { return x.key === 'mky' && x.cl !== null; }) };
    }

    function renderUnavailable(r) {
      var missing = [];
      r.sp.forEach(function (x) {
        if (x.cl === null) missing.push({ m: x.label + ' single-species', why: 'no ' + x.label.toLowerCase() + ' clearance entered' });
      });
      if (r.withCl.length < 2) missing.push({ m: 'Multi-species allometry', why: 'needs clearance for at least two species' });
      missing.push({ m: 'Structure-only QSAR', why: 'not implemented here — it needs a trained model, not arithmetic' });
      $('nc-unavailable').innerHTML =
        '<div class="foot" style="margin-bottom:0.5rem;font-weight:600">Not available for this compound</div>' +
        '<ul class="unavail">' + missing.map(function (x) {
          return '<li><span class="m">' + esc(x.m) + '</span><span>' + esc(x.why) + '</span></li>';
        }).join('') + '</ul>';
    }

    function renderDomain(r) {
      var mw = num($('nc-mw'));
      var out = [];
      if (!r.withCl.length) {
        out.push(['stop', 'No animal clearance entered',
          'Allometry needs at least one species. With none, only a structure-only model could help, and that is the weakest method on the reference set.']);
      }
      if (mw && (mw < 150 || mw > 700)) {
        out.push(['warn', 'Molecular weight outside 150–700 Da',
          'The reference compounds sit inside that range, so the quoted fold errors may not transfer.']);
      }
      if (r.hasMonkey) {
        out.push(['good', 'Monkey data present',
          'The best-performing method on the reference set is available: R² 0.559 for clearance, 0.770 for volume.']);
      } else if (r.withCl.length) {
        out.push(['warn', 'No monkey data',
          'Monkey single-species scaling is the strongest method and it is unavailable here. This is the common case — monkey PK exists for only 118 of 371 compounds in the public corpus.']);
      }
      out.push(['plain', 'Structure not provided',
        'The chemical-similarity check against the 96 reference compounds was not run, so no in-domain claim is made.']);

      $('nc-domain').innerHTML = out.map(function (x) {
        var cls = x[0] === 'plain' ? 'callout' : 'callout ' + x[0];
        return '<div class="' + cls + '" style="margin-bottom:0.6rem"><span class="ttl">' +
               esc(x[1]) + '</span><p>' + esc(x[2]) + '</p></div>';
      }).join('');
    }

    function render() {
      var r = compute();

      $('nc-rows').innerHTML = r.rows.length
        ? r.rows.map(function (m) {
            var isBest = r.best && m.key === r.best.key;
            return '<tr class="' + (isBest ? 'sel rec' : '') + '">' +
              '<td><strong>' + esc(m.name) + '</strong>' + (isBest ? ' <span class="pill good">Recommended</span>' : '') +
                '<div class="foot" style="white-space:normal;max-width:30ch">' + esc(m.basis) + '</div></td>' +
              '<td class="n">' + m.cl.toFixed(1) + '</td>' +
              '<td class="n">' + (m.vss == null ? '—' : m.vss.toFixed(1)) + '</td>' +
              '<td class="n">' + (m.vss == null ? '—' : halfLife(m.cl, m.vss).toFixed(1)) + '</td>' +
              '<td class="n">' + m.gmfeCl.toFixed(2) + '× / ' + m.gmfeVss.toFixed(2) + '×</td>' +
              '</tr>';
          }).join('')
        : '<tr><td colspan="5"><div class="empty">Nothing to compute yet.</div></td></tr>';

      var hasBest = !!r.best;
      $('nc-empty').hidden = hasBest;
      $('nc-result').hidden = !hasBest;

      if (hasBest) {
        var m = r.best;
        $('nc-method').innerHTML = 'via <span class="mono">' + esc(m.name) + '</span>';
        $('nc-cl').textContent = m.cl.toFixed(1);
        $('nc-cl-ci').textContent = (m.cl / m.gmfeCl).toFixed(1) + ' – ' + (m.cl * m.gmfeCl).toFixed(1) + ' mL/min/kg';
        if (m.vss == null) {
          $('nc-vss').textContent = '—';
          $('nc-vss-ci').textContent = m.vssNote || 'no VDss entered';
          $('nc-thalf').textContent = '—';
        } else {
          $('nc-vss').textContent = m.vss.toFixed(1);
          $('nc-vss-ci').textContent = (m.vss / m.gmfeVss).toFixed(1) + ' – ' + (m.vss * m.gmfeVss).toFixed(1) + ' L/kg';
          $('nc-thalf').textContent = halfLife(m.cl, m.vss).toFixed(1);
        }
        $('nc-working').innerHTML = 'Working: ' + esc(m.working) +
          '. Intervals span one geometric mean fold error from the reference set, not a confidence interval on this compound.';
      } else {
        $('nc-method').textContent = '';
      }

      var dlink = $('nc-dose');
      if (dlink) {
        if (r.best) {
          dlink.hidden = false;
          dlink.href = doseHref({
            id: ($('nc-id').value || '').trim() || 'Untitled compound',
            cl: r.best.cl.toFixed(1),
            vss: r.best.vss == null ? null : r.best.vss.toFixed(1),
            method: r.best.name
          });
        } else {
          dlink.hidden = true;
        }
      }

      renderUnavailable(r);
      renderDomain(r);
      return r;
    }

    var INPUT_IDS = ['nc-id', 'nc-chemotype', 'nc-mw', 'nc-logd', 'nc-human-bw'];
    SPECIES.forEach(function (d) { INPUT_IDS.push(d.cl, d.vss, d.bw); });
    INPUT_IDS.forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('input', render);
    });

    $('nc-example').addEventListener('click', function () {
      var vals = {
        'nc-id': 'BTX-4417', 'nc-chemotype': 'Aminopyrimidine', 'nc-mw': '438', 'nc-logd': '2.8',
        'nc-rat-cl': '31.9', 'nc-rat-vss': '2.1', 'nc-rat-bw': '0.25',
        'nc-dog-cl': '11.1', 'nc-dog-vss': '1.8', 'nc-dog-bw': '10',
        'nc-mky-cl': '8.3', 'nc-mky-vss': '1.6', 'nc-mky-bw': '5',
        'nc-human-bw': '70'
      };
      Object.keys(vals).forEach(function (k) { if ($(k)) $(k).value = vals[k]; });
      $('nc-saved-msg').innerHTML = '';
      render();
    });

    $('nc-clear').addEventListener('click', function () {
      INPUT_IDS.forEach(function (id) { if ($(id)) $(id).value = ''; });
      $('nc-rat-bw').value = '0.25';
      $('nc-dog-bw').value = '10';
      $('nc-mky-bw').value = '5';
      $('nc-human-bw').value = '70';
      $('nc-saved-msg').innerHTML = '';
      render();
    });

    $('nc-save').addEventListener('click', function () {
      var r = render();
      if (!r.best) {
        $('nc-saved-msg').innerHTML = '<p class="foot" style="color:var(--stop)">Enter clearance for at least one species first.</p>';
        return;
      }
      var id = ($('nc-id').value || '').trim() || 'Untitled compound';
      var entry = {
        id: id,
        chemotype: ($('nc-chemotype').value || '').trim() || 'Unspecified',
        rat: r.sp[0].cl !== null,
        dog: r.sp[1].cl !== null,
        monkey: r.sp[2].cl !== null,
        cl: Number(r.best.cl.toFixed(1)),
        vss: r.best.vss == null ? null : Number(r.best.vss.toFixed(1)),
        method: r.best.name,
        gmfe: r.best.gmfeCl,
        domain: 'Domain not checked',
        review: 'Needs review',
        href: null,
        mine: true
      };
      var list = loadSaved();
      list = list.filter(function (c) { return c.id !== entry.id; });
      list.unshift(entry);
      var ok = saveAll(list);
      $('nc-saved-msg').innerHTML = ok
        ? '<p class="saved">Saved. ' + esc(id) + ' now appears on the <a href="index.html">compounds screen</a>.</p>'
        : '<p class="foot" style="color:var(--stop)">This browser is blocking local storage, so the compound could not be saved. The projection above is still valid.</p>';
    });

    render();
  }

  /* ---------------- shared with assets/translate.js ---------------- */

  window.Allometer = { esc: esc, doseHref: doseHref, loadSaved: loadSaved, saveAll: saveAll };

  /* ---------------- screen 4: model card bars ---------------- */

  document.querySelectorAll('[data-bar]').forEach(function (el) {
    var pct = parseFloat(el.getAttribute('data-bar'));
    var max = parseFloat(el.getAttribute('data-bar-max') || '100');
    var fill = el.querySelector('.fl');
    if (fill) fill.style.width = Math.max(0, Math.min(100, (pct / max) * 100)).toFixed(2) + '%';
  });
}());
