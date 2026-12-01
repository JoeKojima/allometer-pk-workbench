/* Allometer — cross-species translation screen.
   Every accuracy figure comes from assets/cross-species-data.js, which
   eval/cross_species.py generates from the public PKSmart table. Constants
   below that the eval also uses are checked against it by eval/test_evaluate.py. */

(function () {
  'use strict';

  var inputBody = document.getElementById('tx-inputs');
  if (!inputBody) return;

  var A = window.Allometer;
  var esc = A.esc;
  var MEASURED = window.ALLOMETER_CROSS_SPECIES || {};
  var REFERENCE = window.ALLOMETER_REFERENCE || [];
  var $ = function (id) { return document.getElementById(id); };
  var num = function (id) {
    var el = $(id);
    if (!el) return null;
    var v = parseFloat(el.value);
    return isFinite(v) && v > 0 ? v : null;
  };

  /* ---------------- species ---------------- */

  // Body weight (kg); hepatic blood flow (mL/min/kg, Davies & Morris 1993);
  // FDA Km factor (2005 starting-dose guidance, Table 1); brain weight (kg,
  // Davies & Morris 1993) for the rule of exponents; `data` names the species
  // in the PKSmart table where there is one; `pma` is post-menstrual age in
  // weeks for children.
  var TX = [
    { key: 'mouse',     label: 'Mouse',      bw: 0.02, q: 90.0, km: 3,    brain: null,   data: null },
    { key: 'hamster',   label: 'Hamster',    bw: 0.08, q: null, km: 5,    brain: null,   data: null },
    { key: 'rat',       label: 'Rat',        bw: 0.25, q: 55.2, km: 6,    brain: 0.0018, data: 'rat' },
    { key: 'ferret',    label: 'Ferret',     bw: 0.3,  q: null, km: 7,    brain: null,   data: null },
    { key: 'marmoset',  label: 'Marmoset',   bw: 0.35, q: null, km: 6,    brain: null,   data: null },
    { key: 'guineapig', label: 'Guinea pig', bw: 0.4,  q: null, km: 8,    brain: null,   data: null },
    { key: 'rabbit',    label: 'Rabbit',     bw: 2.5,  q: 70.5, km: 12,   brain: null,   data: null },
    { key: 'monkey',    label: 'Monkey',     bw: 5,    q: 43.6, km: 12,   brain: 0.090,  data: 'monkey' },
    { key: 'dog',       label: 'Dog',        bw: 10,   q: 30.9, km: 20,   brain: 0.072,  data: 'dog' },
    { key: 'minipig',   label: 'Minipig',    bw: 20,   q: null, km: 27,   brain: null,   data: null },
    { key: 'human',     label: 'Human',      bw: 70,   q: 20.7, km: 37,   brain: 1.45,   data: 'human' },
    { key: 'child10',   label: 'Child, 10 y',  bw: 32,  q: null, km: null, brain: null, data: null, pma: 560 },
    { key: 'child2',    label: 'Child, 2 y',   bw: 12,  q: null, km: null, brain: null, data: null, pma: 144 },
    { key: 'infant',    label: 'Infant, 6 mo', bw: 7.5, q: null, km: null, brain: null, data: null, pma: 66 },
    { key: 'neonate',   label: 'Neonate',      bw: 3.5, q: null, km: null, brain: null, data: null, pma: 40 }
  ];
  // Order eval/cross_species.py keys scenarios by.
  var DATA_ORDER = ['rat', 'dog', 'monkey', 'human'];
  var byKey = {};
  TX.forEach(function (s) { byKey[s.key] = s; });

  /* ---------------- number formatting ---------------- */

  var fmt = function (v) {
    if (v == null || !isFinite(v)) return '—';
    var a = Math.abs(v);
    if (a >= 100) return v.toFixed(0);
    if (a >= 10) return v.toFixed(1);
    if (a >= 1) return v.toFixed(2);
    return v.toPrecision(2);
  };
  var tick = function (v) { return String(Number(v.toPrecision(3))); };
  var pct = function (v) { return v == null || !isFinite(v) ? '—' : (v * 100).toFixed(0) + '%'; };

  /* ---------------- maths ---------------- */

  function geoMean(a) {
    var t = 0;
    for (var i = 0; i < a.length; i += 1) t += Math.log(a[i]);
    return Math.exp(t / a.length);
  }
  // Least-squares fit of log10(total) = log10(a) + b log10(W).
  function fitPower(ws, totals) {
    var n = ws.length, sx = 0, sy = 0, sxy = 0, sxx = 0, i;
    var xs = ws.map(Math.log10), ys = totals.map(Math.log10);
    for (i = 0; i < n; i += 1) { sx += xs[i]; sy += ys[i]; }
    var mx = sx / n, my = sy / n;
    for (i = 0; i < n; i += 1) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    if (sxx === 0) return null;
    var b = sxy / sxx;
    return { a: Math.pow(10, my - b * mx), b: b };
  }
  // Sacher's maximum life-span potential, years.
  function mlp(brain, bw) { return 185.4 * Math.pow(brain, 0.636) * Math.pow(bw, -0.225); }
  // GFR maturation, Rhodin et al. 2009: PMA^3.4 / (47.7^3.4 + PMA^3.4).
  function maturation(s, mode) {
    if (!s.pma || mode === 'none') return 1;
    var h = Math.pow(s.pma, 3.4);
    return h / (Math.pow(47.7, 3.4) + h);
  }
  // Oie-Tozer with human per-kg body-water volumes (Oie & Tozer 1979).
  var OT = { vp: 0.0436, ve: 0.151, vr: 0.380, rei: 1.4 };
  function oieTozer(vss, fuS, fuT) {
    var fixed = function (fu) { return OT.vp * (1 + OT.rei) + fu * OT.vp * (OT.ve / OT.vp - OT.rei); };
    var room = vss - fixed(fuS);
    if (room <= 0) return vss;
    var fut = OT.vr * fuS / room;
    return fixed(fuT) + OT.vr * fuT / fut;
  }
  // Small seeded generator so the sampled figures do not flicker between renders.
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  // Draw from 21 quantiles (0, 5, ... 100%) by linear interpolation.
  function fromQuantiles(q, u) {
    var x = u * (q.length - 1), i = Math.min(q.length - 2, Math.floor(x));
    return q[i] + (q[i + 1] - q[i]) * (x - i);
  }
  function quantile(sorted, p) {
    if (!sorted.length) return null;
    var x = p * (sorted.length - 1), i = Math.floor(x);
    return i + 1 < sorted.length ? sorted[i] + (sorted[i + 1] - sorted[i]) * (x - i) : sorted[i];
  }
  function nelderMead(f, x0, step, iters) {
    var n = x0.length, i, j;
    var pts = [x0.slice()];
    for (i = 0; i < n; i += 1) { var p = x0.slice(); p[i] += step; pts.push(p); }
    var vals = pts.map(f);
    for (var it = 0; it < iters; it += 1) {
      var order = vals.map(function (v, k) { return k; }).sort(function (a, b) { return vals[a] - vals[b]; });
      pts = order.map(function (k) { return pts[k]; }); vals = order.map(function (k) { return vals[k]; });
      var c = new Array(n).fill(0);
      for (i = 0; i < n; i += 1) for (j = 0; j < n; j += 1) c[j] += pts[i][j] / n;
      var w = pts[n];
      var at = function (t) { return c.map(function (cj, k) { return cj + t * (w[k] - cj); }); };
      var xr = at(-1), fr = f(xr);
      if (fr < vals[0]) {
        var xe = at(-2), fe = f(xe);
        if (fe < fr) { pts[n] = xe; vals[n] = fe; } else { pts[n] = xr; vals[n] = fr; }
      } else if (fr < vals[n - 1]) {
        pts[n] = xr; vals[n] = fr;
      } else {
        var xc = at(0.5), fc = f(xc);
        if (fc < vals[n]) { pts[n] = xc; vals[n] = fc; }
        else {
          for (i = 1; i <= n; i += 1) {
            pts[i] = pts[i].map(function (v, k) { return pts[0][k] + 0.5 * (v - pts[0][k]); });
            vals[i] = f(pts[i]);
          }
        }
      }
    }
    var best = 0;
    for (i = 1; i <= n; i += 1) if (vals[i] < vals[best]) best = i;
    return { x: pts[best], f: vals[best] };
  }

  /* ---------------- build the inputs ---------------- */

  inputBody.innerHTML = TX.map(function (s) {
    var cell = function (f, step, label, value) {
      return '<td class="n"><input class="cell" id="tx-' + s.key + '-' + f + '" type="number" step="' + step +
        '" min="0" inputmode="decimal" placeholder="&mdash;"' + (value ? ' value="' + value + '"' : '') +
        ' aria-label="' + s.label + ' ' + label + '"></td>';
    };
    return '<tr' + (s.pma ? ' class="child"' : '') + '><td><label for="tx-' + s.key + '-cl">' + s.label + '</label>' +
        (s.data ? '' : ' <span class="pill plain" title="Not in the public PKSmart table">unscored</span>') + '</td>' +
      cell('bw', 'any', 'body weight', s.bw) +
      cell('cl', '0.1', 'clearance') +
      cell('vss', '0.1', 'volume of distribution') +
      cell('fu', '0.01', 'fraction unbound in plasma') +
      cell('f', '0.05', 'oral bioavailability') +
      '</tr>';
  }).join('');

  var options = TX.map(function (s) { return '<option value="' + s.key + '">' + s.label + '</option>'; }).join('');
  ['tx-target', 'pd-species', 'de-species', 'nca-species'].forEach(function (id) { $(id).innerHTML = options; });
  $('tx-target').value = 'human';
  $('pd-species').value = 'mouse';
  $('de-species').value = 'rat';
  $('nca-species').value = 'rat';

  var SM_DEFAULT = ['rat', 'dog', 'monkey'];
  $('sm-inputs').innerHTML = SM_DEFAULT.map(function (k, i) {
    var cell = function (f, label) {
      return '<td class="n"><input class="cell" id="sm-' + f + '-' + i + '" type="number" min="0" step="any" inputmode="decimal" placeholder="&mdash;" aria-label="' + label + '"></td>';
    };
    return '<tr><td><select id="sm-sp-' + i + '" aria-label="Tox species ' + (i + 1) + '">' + options + '</select></td>' +
      cell('noael', 'NOAEL') + cell('auc', 'AUC at NOAEL') + cell('cmax', 'Cmax at NOAEL') + '</tr>';
  }).join('');
  SM_DEFAULT.forEach(function (k, i) { $('sm-sp-' + i).value = k; });

  /* ---------------- reading the screen ---------------- */

  function readSpecies() {
    return TX.map(function (s) {
      var o = {};
      Object.keys(s).forEach(function (k) { o[k] = s[k]; });
      o.bw = num('tx-' + s.key + '-bw') || s.bw;
      o.cl = num('tx-' + s.key + '-cl');
      o.vss = num('tx-' + s.key + '-vss');
      o.fu = num('tx-' + s.key + '-fu');
      o.f = num('tx-' + s.key + '-f');
      if (o.fu !== null && o.fu > 1) o.fu = null;
      if (o.f !== null && o.f > 1) o.f = null;
      return o;
    });
  }

  /* ---------------- projection ---------------- */

  var NAMES = {
    allometry: 'allometry b = 0.75', flow: 'fraction of liver blood flow', unbound: 'unbound',
    per_kg: 'per kg', oie_tozer: 'Øie-Tozer'
  };

  // Every method the entered data supports for one endpoint and target, each
  // with the measured accuracy of that exact direction where there is one.
  function project(sp, tgt, ep, opts) {
    var field = ep === 'cl' ? 'cl' : 'vss';
    var unit = ep === 'cl' ? ' mL/min/kg' : ' L/kg';
    var sources = sp.filter(function (x) { return x.key !== tgt.key && x[field] !== null; });
    var rows = [];
    var res = { rows: rows, best: null, sources: sources, scenario: null };
    if (!sources.length) return res;

    var meas = sources.filter(function (x) { return x.data; });
    var allMeasured = meas.length === sources.length;
    if (tgt.data && meas.length) {
      var key = DATA_ORDER.filter(function (d) {
        return meas.some(function (x) { return x.data === d; });
      }).join('+') + '>' + tgt.data;
      res.scenario = MEASURED[key] && MEASURED[key][ep] ? MEASURED[key][ep] : null;
    }
    var sc = res.scenario;
    var matT = ep === 'cl' ? maturation(tgt, opts.mat) : 1;
    var matNote = matT !== 1 ? ' × maturation ' + fmt(matT) : '';

    function add(r) {
      if (!isFinite(r.raw) || r.raw <= 0) return;
      r.fig = null;
      if (sc && (r.src ? r.src.data : allMeasured)) r.fig = (r.unbound ? sc.unbound : sc.methods)[r.key] || null;
      var bc = opts.bias && r.fig && r.fig.bc && r.fig.bc.ratio_hi < 1;
      r.corrected = !!bc;
      r.value = bc ? r.raw / r.fig.bias : r.raw;
      r.acc = r.fig ? (bc ? r.fig.bc : r.fig) : null;
      if (bc) r.working += '; ÷ ' + r.fig.bias.toFixed(2) + ' measured bias = ' + fmt(r.value) + unit;
      rows.push(r);
    }

    var plainVals = [], ubVals = [];
    sources.forEach(function (x) {
      var x0 = x[field], id = x.key + ':';
      var m = ep === 'cl' ? matT / maturation(x, opts.mat) : 1;
      var w = Math.pow(x.bw / tgt.bw, 0.25);
      if (ep === 'cl') {
        var allo = x0 * w * m;
        plainVals.push(allo);
        add({ key: id + 'allometry', src: x, name: x.label + ', ' + NAMES.allometry, raw: allo,
              working: fmt(x0) + ' × (' + x.bw + ' / ' + tgt.bw + ')^0.25' + matNote + ' = ' + fmt(allo) + unit });
        if (x.q && tgt.q) {
          var fl = x0 * tgt.q / x.q * m;
          add({ key: id + 'flow', src: x, name: x.label + ', ' + NAMES.flow, raw: fl,
                working: fmt(x0) + ' × ' + tgt.q + ' / ' + x.q + ' (liver blood flow)' + matNote + ' = ' + fmt(fl) + unit });
        }
        if (x.fu && tgt.fu) {
          var ub = x0 / x.fu * tgt.fu * w * m;
          ubVals.push(ub);
          add({ key: id + 'unbound', src: x, unbound: true, name: x.label + ', unbound', raw: ub,
                working: fmt(x0) + ' ÷ ' + x.fu + ' × ' + tgt.fu + ' × (' + x.bw + ' / ' + tgt.bw + ')^0.25' + matNote + ' = ' + fmt(ub) + unit });
        }
      } else {
        plainVals.push(x0);
        add({ key: id + 'per_kg', src: x, name: x.label + ', ' + NAMES.per_kg, raw: x0,
              working: x.label.toLowerCase() + ' VDss carried over per kg = ' + fmt(x0) + unit });
        if (x.fu && tgt.fu) {
          var vu = x0 * tgt.fu / x.fu;
          ubVals.push(vu);
          add({ key: id + 'unbound', src: x, unbound: true, name: x.label + ', unbound', raw: vu,
                working: fmt(x0) + ' × ' + tgt.fu + ' / ' + x.fu + ' = ' + fmt(vu) + unit });
          var ot = oieTozer(x0, x.fu, tgt.fu);
          add({ key: id + 'oie_tozer', src: x, unbound: true, name: x.label + ', ' + NAMES.oie_tozer, raw: ot,
                working: 'Øie-Tozer from ' + x.label.toLowerCase() + ' VDss ' + fmt(x0) + ', fu ' + x.fu + ' to fu ' + tgt.fu + ' = ' + fmt(ot) + unit });
        }
      }
    });

    if (sources.length >= 2) {
      var pooled = geoMean(plainVals);
      add({ key: 'pooled', name: 'Pooled, ' + sources.length + ' species', raw: pooled,
            working: 'geometric mean of the ' + sources.length + ' single-species values = ' + fmt(pooled) + unit });
      if (ubVals.length === sources.length) {
        var pu = geoMean(ubVals);
        add({ key: 'pooled_unbound', unbound: true, name: 'Pooled, unbound', raw: pu,
              working: 'geometric mean of the ' + sources.length + ' unbound single-species values = ' + fmt(pu) + unit });
      }
    }
    if (ep === 'cl' && sources.length >= 3 && tgt.brain && sources.every(function (x) { return x.brain; })) {
      var ws = sources.map(function (x) { return x.bw; });
      var tot = sources.map(function (x) { return x.cl * x.bw; });
      var f0 = fitPower(ws, tot);
      if (f0) {
        var how, v;
        if (f0.b <= 0.70) { how = 'simple'; v = f0.a * Math.pow(tgt.bw, f0.b) / tgt.bw; }
        else if (f0.b <= 1.0) {
          how = 'with MLP';
          var f1 = fitPower(ws, tot.map(function (t, i) { return t * mlp(sources[i].brain, sources[i].bw); }));
          v = f1.a * Math.pow(tgt.bw, f1.b) / mlp(tgt.brain, tgt.bw) / tgt.bw;
        } else {
          how = 'with brain weight';
          var f2 = fitPower(ws, tot.map(function (t, i) { return t * sources[i].brain; }));
          v = f2.a * Math.pow(tgt.bw, f2.b) / tgt.brain / tgt.bw;
        }
        add({ key: 'rule_of_exponents', name: 'Rule of exponents (b = ' + f0.b.toFixed(2) + ', ' + how + ')', raw: v * matT,
              working: 'simple exponent b = ' + f0.b.toFixed(2) + ', so fitted ' + how + ' (Mahmood & Balian 1996) = ' + fmt(v * matT) + unit });
      }
    }
    var rat = sources.filter(function (x) { return x.key === 'rat'; })[0];
    if (ep === 'cl' && tgt.key === 'human' && rat && rat.fu && tgt.fu && sources.length >= 2) {
      var ft = fitPower(sources.map(function (x) { return x.bw; }), sources.map(function (x) { return x.cl * x.bw; }));
      if (ft) {
        var tv = 33.35 * Math.pow(ft.a / (rat.fu / tgt.fu), 0.77) / tgt.bw;
        add({ key: 'tang', unbound: true, name: 'Tang-Mayersohn', raw: tv,
              working: '33.35 × (' + fmt(ft.a) + ' / (' + rat.fu + ' / ' + tgt.fu + '))^0.77 / ' + tgt.bw + ' = ' + fmt(tv) + unit });
      }
    }

    // Lowest measured error among the methods that need no binding data, then
    // a binding-corrected method only where it measurably beat that one.
    var best = null;
    rows.forEach(function (r) {
      if (!r.unbound && r.acc && (!best || r.acc.gmfe < best.acc.gmfe)) best = r;
    });
    if (best) {
      rows.forEach(function (r) {
        if (r.unbound && r.acc && r.fig.replaces === best.key && r.fig.ratio_hi < 1 &&
            (!best.unbound || r.acc.gmfe < best.acc.gmfe)) best = r;
      });
    }
    if (!best) best = rows.filter(function (r) { return r.key === 'pooled'; })[0] || rows.filter(function (r) { return !r.unbound; })[0] || rows[0];
    rows.forEach(function (r) { r.rec = r === best; });
    res.best = best || null;
    return res;
  }

  // Oral bioavailability: FaFg from every species with F, times the target's
  // hepatic availability. Blood-to-plasma ratio of 1 assumed.
  function translateF(sp, tgt, clT) {
    if (!tgt.q || clT == null) return null;
    var src = sp.filter(function (x) { return x.key !== tgt.key && x.f && x.cl && x.q; });
    if (!src.length) return null;
    var fafg = src.map(function (x) { return Math.min(1, x.f / (1 - Math.min(x.cl / x.q, 0.95))); });
    var mean = fafg.reduce(function (a, b) { return a + b; }, 0) / fafg.length;
    var eh = Math.min(clT / tgt.q, 0.95);
    return { value: mean * (1 - eh), fafg: mean, eh: eh, n: src.length };
  }

  var cache = {};
  function pkFor(sp, s, opts) {
    if (cache[s.key]) return cache[s.key];
    var cl = project(sp, s, 'cl', opts), vss = project(sp, s, 'vdss', opts);
    var out = {
      cl: s.cl !== null ? s.cl : (cl.best ? cl.best.value : null),
      vss: s.vss !== null ? s.vss : (vss.best ? vss.best.value : null),
      clMeasured: s.cl !== null, vssMeasured: s.vss !== null,
      clRow: cl.best, vssRow: vss.best, proj: { cl: cl, vss: vss }
    };
    var ft = translateF(sp, s, out.cl);
    out.f = s.f !== null ? s.f : (ft ? ft.value : null);
    out.fMeasured = s.f !== null;
    out.fTrans = ft;
    // Sampling distributions for whatever was projected rather than measured.
    out.clQ = !out.clMeasured && cl.best && cl.best.acc ? cl.best.acc.q : null;
    out.vssQ = !out.vssMeasured && vss.best && vss.best.acc ? vss.best.acc.q : null;
    cache[s.key] = out;
    return out;
  }

  /* ---------------- charts ---------------- */

  function niceStep(span, n) {
    var raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    return (m >= 5 ? 10 : m >= 2 ? 5 : m >= 1 ? 2 : 1) * p;
  }

  // One series (or a few) over x, optional shaded band around the first,
  // optional horizontal reference lines, crosshair tooltip.
  function lineChart(fig, spec) {
    var host = fig.querySelector('.pkchart-plot'), tip = fig.querySelector('.pkchart-tip');
    var W = 560, H = 230, L = 50, R = 70, T = 12, B = 28;
    var ys = [];
    spec.series.forEach(function (s) { s.pts.forEach(function (p) { ys.push(p[1]); }); });
    if (spec.band) ys = ys.concat(spec.band.lo, spec.band.hi);
    (spec.refs || []).forEach(function (r) { ys.push(r[1]); });
    var lo, hi, y, ticks = [];
    if (spec.log) {
      ys = ys.filter(function (v) { return v > 0 && isFinite(v); });
      lo = Math.floor(Math.log10(Math.min.apply(null, ys)) * 2) / 2;
      hi = Math.ceil(Math.log10(Math.max.apply(null, ys)) * 2) / 2;
      if (hi - lo < 1) { lo -= 0.5; hi += 0.5; }
      y = function (v) { return T + (1 - (Math.log10(Math.max(v, 1e-12)) - lo) / (hi - lo)) * (H - T - B); };
      for (var d = Math.ceil(lo); d <= Math.floor(hi); d += 1) {
        [1, 2, 5].forEach(function (m) {
          var v = m * Math.pow(10, d);
          if (Math.log10(v) <= hi && (m === 1 || hi - lo <= 2.5)) ticks.push(v);
        });
      }
    } else {
      lo = spec.yMin != null ? spec.yMin : 0;
      hi = Math.max.apply(null, ys.filter(isFinite)) * 1.08;
      if (hi <= lo) hi = lo + 1;
      var st = niceStep(hi - lo, 4);
      for (var t0 = Math.ceil(lo / st) * st; t0 <= hi; t0 += st) ticks.push(t0);
      y = function (v) { return T + (1 - (v - lo) / (hi - lo)) * (H - T - B); };
    }
    var x = function (v) { return L + (v / spec.xMax) * (W - L - R); };
    var xs = niceStep(spec.xMax, 5), xt = [];
    for (var t1 = 0; t1 <= spec.xMax + 1e-9; t1 += xs) xt.push(t1);

    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(spec.aria) + '">';
    ticks.forEach(function (v) {
      svg += '<line class="grid-line" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/>' +
        '<text class="axis-text" x="' + (L - 6) + '" y="' + (y(v) + 3).toFixed(1) + '" text-anchor="end">' + tick(v) + '</text>';
    });
    xt.forEach(function (v, i) {
      svg += '<text class="axis-text" x="' + x(v).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + tick(v) +
        (i === xt.length - 1 ? ' ' + spec.xUnit : '') + '</text>';
    });
    (spec.refs || []).forEach(function (r) {
      if (!(r[1] > 0) && spec.log) return;
      svg += '<line class="ref-line" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(r[1]).toFixed(1) + '" y2="' + y(r[1]).toFixed(1) + '"/>' +
        '<text class="ref-text" x="' + (W - R + 6) + '" y="' + (y(r[1]) + 3.5).toFixed(1) + '">' + esc(r[0]) + '</text>';
    });
    if (spec.band) {
      var bx = spec.series[0].pts.map(function (p) { return p[0]; });
      var top = bx.map(function (v, i) { return x(v).toFixed(1) + ' ' + y(spec.band.hi[i]).toFixed(1); });
      var bot = bx.map(function (v, i) { return x(v).toFixed(1) + ' ' + y(spec.band.lo[i]).toFixed(1); }).reverse();
      svg += '<path class="band" d="M' + top.join(' L') + ' L' + bot.join(' L') + ' Z"/>';
    }
    spec.series.forEach(function (s) {
      var dpath = s.pts.map(function (p, i) { return (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1); }).join(' ');
      svg += '<path class="' + (s.cls || 'conc') + '" d="' + dpath + '"/>';
    });
    svg += '<line class="cross" y1="' + T + '" y2="' + (H - B) + '" x1="0" x2="0" visibility="hidden"/>';
    spec.series.forEach(function () { svg += '<circle class="dot" r="4" cx="0" cy="0" visibility="hidden"/>'; });
    svg += '</svg>';

    var legend = spec.series.length > 1
      ? '<div class="pkchart-legend">' + spec.series.map(function (s) {
          return '<span><i class="sw ' + (s.cls || 'conc') + '"></i>' + esc(s.label) + '</span>';
        }).join('') + '</div>'
      : '';
    host.innerHTML = legend + svg;
    host._chart = { spec: spec, x: x, y: y, W: W, tip: tip, fig: fig };
    if (!host._wired) {
      host._wired = true;
      host.addEventListener('pointermove', function (ev) { hover(host, ev); });
      host.addEventListener('pointerleave', function () {
        host.querySelectorAll('.cross, .dot').forEach(function (el) { el.setAttribute('visibility', 'hidden'); });
        host._chart.tip.hidden = true;
      });
    }
  }

  function hover(host, ev) {
    var c = host._chart, svg = host.querySelector('svg');
    if (!c || !svg) return;
    var box = svg.getBoundingClientRect();
    var sx = (ev.clientX - box.left) / box.width * c.W;
    var pts = c.spec.series[0].pts, idx = 0, bestD = Infinity;
    for (var i = 0; i < pts.length; i += 1) {
      var d = Math.abs(c.x(pts[i][0]) - sx);
      if (d < bestD) { bestD = d; idx = i; }
    }
    var px = c.x(pts[idx][0]);
    var cross = svg.querySelector('.cross');
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    var dots = svg.querySelectorAll('.dot');
    var lines = [tick(pts[idx][0]) + ' ' + c.spec.xUnit];
    c.spec.series.forEach(function (s, k) {
      var p = s.pts[Math.min(idx, s.pts.length - 1)];
      dots[k].setAttribute('cx', c.x(p[0])); dots[k].setAttribute('cy', c.y(p[1])); dots[k].setAttribute('visibility', 'visible');
      lines.push((c.spec.series.length > 1 ? s.label + ': ' : '') + fmt(p[1]) + ' ' + c.spec.yUnit);
    });
    if (c.spec.band) lines.push('80% band ' + fmt(c.spec.band.lo[idx]) + ' – ' + fmt(c.spec.band.hi[idx]));
    var tip = c.tip;
    tip.hidden = false;
    tip.textContent = lines.join(' · ');
    var scale = box.width / c.W, figBox = c.fig.getBoundingClientRect();
    var left = box.left - figBox.left + px * scale + 12;
    if (left + tip.offsetWidth > figBox.width) left = box.left - figBox.left + px * scale - tip.offsetWidth - 12;
    tip.style.left = Math.max(0, left) + 'px';
    tip.style.top = (box.top - figBox.top + 4) + 'px';
  }

  /* ---------------- concentration ---------------- */

  // Concentrations in ng/mL; dose mg/kg over V L/kg is mg/L, x1000 is ng/mL.
  function regimenOf(pk, dose, tau, route, f, ka) {
    var o = { dose: dose, tau: tau, route: route, f: route === 'iv' ? 1 : f, ka: ka, v: pk.vss, cl: pk.cl };
    o.k = pk.cl * 0.06 / pk.vss;
    if (Math.abs(o.ka - o.k) < 1e-6) o.ka = o.k * 1.0001;
    return o;
  }
  function ssConc(t, o) {
    var c0 = o.dose / o.v * 1000, k = o.k, tau = o.tau;
    if (o.route === 'iv') return c0 * Math.exp(-k * t) / (1 - Math.exp(-k * tau));
    return o.f * c0 * o.ka / (o.ka - k) *
      (Math.exp(-k * t) / (1 - Math.exp(-k * tau)) - Math.exp(-o.ka * t) / (1 - Math.exp(-o.ka * tau)));
  }
  // From the first dose, by superposition in closed form.
  function mdConc(t, o) {
    var n = Math.floor(t / o.tau) + 1, tp = t - (n - 1) * o.tau, c0 = o.dose / o.v * 1000, k = o.k, tau = o.tau;
    var acc = function (r) { return (1 - Math.exp(-n * r * tau)) / (1 - Math.exp(-r * tau)); };
    if (o.route === 'iv') return c0 * Math.exp(-k * tp) * acc(k);
    return o.f * c0 * o.ka / (o.ka - k) * (Math.exp(-k * tp) * acc(k) - Math.exp(-o.ka * tp) * acc(o.ka));
  }
  function cavgOf(o) { return o.f * o.dose * 1000 / (o.cl * 0.06 * o.tau); }
  function emaxAt(c, pd) {
    if (pd.ec50 === null) return null;
    var ch = Math.pow(c, pd.hill);
    return ch / (Math.pow(pd.ec50, pd.hill) + ch);
  }
  // Unbound molar concentration over (that plus Kd).
  function occAt(c, pd) {
    if (!pd.kd || !pd.mw || !pd.fuT) return null;
    var cuNm = c * pd.fuT / pd.mw * 1000;
    return cuNm / (cuNm + pd.kd);
  }

  /* ---------------- rendering ---------------- */

  var state = { target: 'human' };
  var last = {};

  function callout(list) {
    return list.map(function (x) {
      var cls = x[0] === 'plain' ? 'callout' : 'callout ' + x[0];
      return '<div class="' + cls + '" style="margin-top:0.6rem"><span class="ttl">' + esc(x[1]) + '</span><p>' + esc(x[2]) + '</p></div>';
    }).join('');
  }
  function rangeText(r, unit) {
    if (!r.acc) return '<span class="foot">not measured</span>';
    return fmt(r.value / r.acc.f80) + ' – ' + fmt(r.value * r.acc.f80) + (unit ? ' ' + unit : '');
  }
  function methodRows(p) {
    if (!p.rows.length) return '<tr><td colspan="3"><div class="empty" style="padding:0.5rem 0">No other species has this entered.</div></td></tr>';
    return p.rows.map(function (r) {
      var meta = r.acc
        ? 'GMFE ' + r.acc.gmfe.toFixed(2) + '&times;, ' + r.acc.w2.toFixed(0) + '% within 2-fold, n = ' + r.acc.n +
          (r.corrected ? ', bias-corrected (÷ ' + r.fig.bias.toFixed(2) + ')' : '') +
          (r.fig && r.fig.ratio != null ? ', ' + r.fig.ratio.toFixed(2) + '&times; the error of the plain method' : '')
        : '';
      return '<tr class="' + (r.rec ? 'sel rec' : '') + '">' +
        '<td style="white-space:normal"><strong>' + esc(r.name) + '</strong>' + (r.rec ? ' <span class="pill good">Recommended</span>' : '') +
          (meta ? '<div class="foot">' + meta + '</div>' : '') + '</td>' +
        '<td class="n">' + fmt(r.value) + '</td>' +
        '<td class="n">' + rangeText(r) + '</td></tr>';
    }).join('');
  }

  function renderPK(sp, tgt, opts) {
    var k = pkFor(sp, tgt, opts), p = k.proj;
    $('tx-cl-rows').innerHTML = methodRows(p.cl);
    $('tx-vss-rows').innerHTML = methodRows(p.vss);
    var bc = p.cl.best, bv = p.vss.best;
    $('tx-empty').hidden = !!(bc || bv);
    $('tx-result').hidden = !(bc || bv);
    if (!(bc || bv)) { $('tx-method').textContent = ''; return; }

    $('tx-method').innerHTML = 'via <span class="mono">' + esc(bc ? bc.name : bv.name) + '</span>';
    $('tx-cl').textContent = bc ? fmt(bc.value) : '—';
    $('tx-cl-ci').innerHTML = bc ? (bc.acc ? '80%: ' + rangeText(bc, 'mL/min/kg') : 'accuracy not measured') : 'no clearance entered';
    $('tx-vss').textContent = bv ? fmt(bv.value) : '—';
    $('tx-vss-ci').innerHTML = bv ? (bv.acc ? '80%: ' + rangeText(bv, 'L/kg') : 'accuracy not measured') : 'no volume entered';
    if (bc && bv) {
      $('tx-thalf').textContent = fmt(0.693 * bv.value * 1000 / bc.value / 60);
      $('tx-mrt').textContent = 'MRT ' + fmt(bv.value * 1000 / bc.value / 60) + ' h';
    } else {
      $('tx-thalf').textContent = '—';
      $('tx-mrt').textContent = 'needs CL and VDss';
    }
    var ft = bc ? translateF(sp, tgt, bc.value) : null;
    $('tx-f').textContent = ft ? fmt(ft.value) : '—';
    $('tx-f-ci').textContent = ft
      ? 'FaFg ' + fmt(ft.fafg) + ' from ' + ft.n + ' species × (1 − ' + fmt(ft.eh) + ')'
      : (tgt.q ? 'enter F for a species with clearance' : 'no liver blood flow for ' + tgt.label.toLowerCase());
    $('tx-working').innerHTML = 'Working: ' +
      [bc ? 'CL ' + esc(bc.working) : null, bv ? 'VDss ' + esc(bv.working) : null].filter(Boolean).join('; ') +
      '. The 80% range held the measured value for 80% of compounds in this same direction on the public table.';

    var flags = [];
    if (!tgt.data) {
      flags.push(['warn', tgt.label + ' is not in the public table',
        'No projection to ' + tgt.label.toLowerCase() + ' has measured accuracy, so no range is shown and target attainment below is a point estimate.']);
    } else if ((bc && !bc.acc) || (bv && !bv.acc)) {
      flags.push(['warn', 'Recommended method has no measured accuracy',
        'At least one species you entered is not in the public table, so the pooled projection that includes it has never been scored.']);
    }
    if (tgt.pma && $('tx-maturation').value === 'gfr') {
      flags.push(['plain', 'Clearance matured like GFR',
        'At ' + tgt.pma + ' weeks post-menstrual age, GFR maturation is ' + pct(maturation(tgt, 'gfr')) + ' of adult. Enzyme-specific maturation can be faster or much slower; switch it off above to see weight alone.']);
    }
    if (bc && tgt.q && bc.value > tgt.q) {
      flags.push(['stop', 'Clearance above ' + tgt.label.toLowerCase() + ' liver blood flow',
        'The projection, ' + fmt(bc.value) + ' mL/min/kg, exceeds hepatic blood flow (' + tgt.q + ' mL/min/kg). Either clearance is substantially extrahepatic, or a measured value is off.']);
    }
    if (bc && bc.fig && !bc.corrected && bc.fig.bias > 1.25) {
      flags.push(['warn', 'This direction over-projects clearance',
        'On the public table it projected ' + bc.fig.bias.toFixed(2) + '× the measured clearance on average, and correcting for that did not measurably help. Higher projected clearance means lower projected exposure — the unsafe direction for a starting dose.']);
    }
    var mt = sp.filter(function (x) { return x.key === tgt.key; })[0];
    if (mt.cl !== null || mt.vss !== null) {
      var bits = [];
      if (mt.cl !== null && bc) bits.push('clearance ' + fmt(bc.value) + ' against ' + fmt(mt.cl) + ' measured (' + fmt(Math.max(bc.value / mt.cl, mt.cl / bc.value)) + '-fold)');
      if (mt.vss !== null && bv) bits.push('volume ' + fmt(bv.value) + ' against ' + fmt(mt.vss) + ' measured (' + fmt(Math.max(bv.value / mt.vss, mt.vss / bv.value)) + '-fold)');
      if (bits.length) flags.push(['good', 'Check against what you measured in ' + tgt.label.toLowerCase(),
        'The projection leaves out the ' + tgt.label.toLowerCase() + ' values you entered: ' + bits.join('; ') + '. Everything below uses the measured values.']);
    }
    $('tx-flags').innerHTML = callout(flags);

    var dl = $('tx-dose');
    if (tgt.key === 'human' && k.cl) {
      dl.hidden = false;
      dl.href = A.doseHref({
        id: ($('tx-id').value || '').trim() || 'Untitled compound',
        cl: k.cl.toFixed(1), vss: k.vss == null ? null : k.vss.toFixed(1),
        method: k.clMeasured ? 'Measured in human' : 'Cross-species: ' + bc.name
      });
    } else {
      dl.hidden = true;
    }
  }

  function renderMatrix(sp, opts) {
    $('tx-matrix').innerHTML = sp.map(function (s) {
      var k = pkFor(sp, s, opts);
      var src;
      if (k.clMeasured && k.vssMeasured) src = '<span class="pill good">Measured</span>';
      else if (k.cl === null && k.vss === null) src = '<span class="foot">nothing to project from</span>';
      else {
        var via = !k.clMeasured ? k.clRow : k.vssRow;
        src = (k.clMeasured || k.vssMeasured ? '<span class="pill good">Part measured</span> ' : '') +
          (via ? '<span class="foot">' + esc(via.name) + (via.acc ? ', ÷× ' + via.acc.f80.toFixed(1) : ', unscored') + '</span>' : '');
      }
      var sel = s.key === state.target;
      return '<tr class="clickable' + (sel ? ' sel' : '') + '" data-key="' + s.key + '" tabindex="0" role="button" aria-pressed="' + sel + '">' +
        '<td style="white-space:normal"><strong>' + esc(s.label) + '</strong> <span class="foot">' + s.bw + ' kg</span><div>' + src + '</div></td>' +
        '<td class="n">' + fmt(k.cl) + '</td><td class="n">' + fmt(k.vss) + '</td>' +
        '<td class="n">' + (k.cl && k.vss ? fmt(0.693 * k.vss * 1000 / k.cl / 60) : '—') + '</td>' +
        '<td class="n">' + (k.f == null ? '—' : fmt(k.f) + (k.fMeasured ? '' : '*')) + '</td></tr>';
    }).join('');
  }

  /* --- pharmacodynamics --- */

  function renderPD(sp, tgt) {
    var src = sp.filter(function (x) { return x.key === $('pd-species').value; })[0];
    var t = sp.filter(function (x) { return x.key === tgt.key; })[0];
    var ec50 = num('pd-ec50');
    var hill = num('pd-hill') || 1;
    var emax = num('pd-emax');
    if (emax === null) emax = 100;
    var ratio = src.key === t.key ? 1 : (num('pd-ratio') || 1);
    var pd = { src: src, ec50: null, ec90: null, hill: hill, emax: emax, ratio: ratio, fuS: src.fu, fuT: t.fu,
               kd: num('pd-kd'), mw: num('tx-mw'), turnT: null };
    var out = [], flags = [];
    if (ec50 !== null) {
      var ec50t;
      if (src.fu && t.fu) {
        var u = ec50 * src.fu;
        ec50t = u * ratio / t.fu;
        out.push(['Unbound EC50, ' + src.label.toLowerCase(), fmt(u) + ' ng/mL = ' + fmt(ec50) + ' × ' + src.fu]);
        out.push(['Unbound EC50, ' + t.label.toLowerCase(), fmt(u * ratio) + ' ng/mL' + (ratio !== 1 ? ' = ' + fmt(u) + ' × ' + ratio : ', assumed the same')]);
        out.push(['Total EC50, ' + t.label.toLowerCase(), fmt(ec50t) + ' ng/mL = ' + fmt(u * ratio) + ' ÷ ' + t.fu]);
      } else {
        ec50t = ec50 * ratio;
        out.push(['Total EC50, ' + t.label.toLowerCase(), fmt(ec50t) + ' ng/mL' + (ratio !== 1 ? ' = ' + fmt(ec50) + ' × ' + ratio : '')]);
        if (src.key !== t.key) flags.push(['warn', 'Binding not corrected',
          'Enter fu for ' + src.label.toLowerCase() + ' and ' + t.label.toLowerCase() + ' in the PK table. Without both, total potency is carried over as if binding were the same.']);
      }
      pd.ec50 = ec50t;
      pd.ec90 = ec50t * Math.pow(9, 1 / hill);
      out.push(['Total EC90, ' + t.label.toLowerCase(), fmt(pd.ec90) + ' ng/mL = EC50 × 9^(1/' + hill + ')']);
    }
    if (pd.kd) {
      if (pd.mw && pd.fuT) {
        var occ90 = 9 * pd.kd * pd.mw / 1000 / pd.fuT;
        out.push(['90% occupancy, ' + t.label.toLowerCase(), fmt(occ90) + ' ng/mL total = 9 × ' + pd.kd + ' nM × ' + pd.mw + ' g/mol ÷ ' + pd.fuT]);
      } else {
        flags.push(['plain', 'Occupancy needs more', 'Enter the molecular weight above and fu for ' + t.label.toLowerCase() + ' to turn Kd into an occupancy.']);
      }
    }
    var turn = num('idr-turnover');
    if (turn !== null) {
      pd.turnT = turn * Math.pow(t.bw / src.bw, 0.25);
      out.push(['Turnover half-life, ' + t.label.toLowerCase(), fmt(pd.turnT) + ' h = ' + fmt(turn) + ' × (' + t.bw + ' / ' + src.bw + ')^0.25']);
    }
    if (!out.length) out.push(['Nothing yet', 'enter an EC50 to translate potency']);
    $('pd-out').innerHTML = out.map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('');
    $('pd-flags').innerHTML = callout(flags);
    return pd;
  }

  /* --- tumor parameters, carried to the target unbound --- */

  function tumorParams(pd) {
    var l0 = num('tg-l0'), l1 = num('tg-l1'), k2 = num('tg-k2'), k1 = num('tg-k1');
    if (!(l0 && l1 && k2 && k1)) return null;
    var k2t = (pd.fuS && pd.fuT ? k2 * pd.fuT / pd.fuS : k2) / pd.ratio;
    return { l0: l0, l1: l1, k1: k1, k2: k2t, k2src: k2, w0: num('tg-w0') || 150, stasis: l0 / k2t };
  }

  /* --- regimen and target attainment --- */

  function goalOf(pd, tp) {
    var g = $('rg-goal').value;
    if (g === 'trough_ec90') return { label: 'trough ≥ EC90', metric: 'trough', thr: pd.ec90, need: 'an EC50' };
    if (g === 'trough_ec50') return { label: 'trough ≥ EC50', metric: 'trough', thr: pd.ec50, need: 'an EC50' };
    if (g === 'avg_ec50') return { label: 'average ≥ EC50', metric: 'avg', thr: pd.ec50, need: 'an EC50' };
    if (g === 'avg_stasis') return { label: 'average ≥ tumor stasis', metric: 'avg', thr: tp ? tp.stasis : null, need: 'tumor growth parameters' };
    var occ = pd.kd && pd.mw && pd.fuT ? 9 * pd.kd * pd.mw / 1000 / pd.fuT : null;
    return { label: 'trough occupancy ≥ 90%', metric: 'trough', thr: occ, need: 'Kd, molecular weight and target fu' };
  }

  function renderRegimen(sp, tgt, opts, pd, tp) {
    var t = sp.filter(function (x) { return x.key === tgt.key; })[0];
    var k = pkFor(sp, t, opts);
    var route = $('rg-route').value;
    $('rg-f').disabled = route === 'iv';
    $('rg-ka').disabled = route === 'iv';
    $('rg-f').placeholder = k.f != null ? fmt(k.f) + ' translated' : 'assumed 1';
    var ok = k.cl !== null && k.vss !== null;
    $('rg-empty').hidden = ok;
    $('rg-result').hidden = !ok;
    if (!ok) return null;

    var dose = num('rg-dose') || 1, tau = num('rg-tau') || 24;
    var fIn = num('rg-f');
    var F = fIn !== null ? Math.min(1, fIn) : (k.f != null ? k.f : 1);
    var o = regimenOf(k, dose, tau, route, F, num('rg-ka') || 1);
    $('rg-tau-echo').textContent = tau;

    var N = 240, pts = [];
    for (var i = 0; i <= 2 * N; i += 1) {
      var tt = (i / N) * tau;
      pts.push([tt, ssConc(tt - (i > N ? tau : 0), o)]);
    }
    var one = pts.slice(0, N + 1).map(function (p) { return p[1]; });
    var cmax = Math.max.apply(null, one), cmin = ssConc(tau, o), cavg = cavgOf(o);

    // Sample clearance and volume errors for this direction.
    var draws = [], R = rng(20261130), D = 1000;
    var uncertain = !!(k.clQ || k.vssQ);
    for (var d = 0; d < (uncertain ? D : 1); d += 1) {
      var cl = k.clQ ? k.cl / Math.pow(10, fromQuantiles(k.clQ, R())) : k.cl;
      var v = k.vssQ ? k.vss / Math.pow(10, fromQuantiles(k.vssQ, R())) : k.vss;
      var od = regimenOf({ cl: cl, vss: v }, dose, tau, route, F, o.ka);
      draws.push({ o: od, trough: ssConc(tau, od), avg: cavgOf(od) });
    }
    var band = null;
    if (uncertain) {
      band = { lo: [], hi: [] };
      for (i = 0; i < pts.length; i += 2) {
        var col = draws.map(function (dr) { return ssConc(pts[i][0] - (i > N ? tau : 0), dr.o); }).sort(function (a, b) { return a - b; });
        band.lo.push(quantile(col, 0.1)); band.hi.push(quantile(col, 0.9));
      }
    }
    var chartPts = pts.filter(function (p, j) { return j % 2 === 0; });

    var goal = goalOf(pd, tp);
    var pta = null, finder = [];
    if (goal.thr) {
      var hit = draws.filter(function (dr) { return dr[goal.metric] >= goal.thr; }).length;
      pta = hit / draws.length;
      var req = draws.map(function (dr) { return dose * goal.thr / dr[goal.metric]; }).sort(function (a, b) { return a - b; });
      var acc = 1 / (1 - Math.exp(-o.k * tau));
      [0.5, 0.8, 0.9].forEach(function (p) {
        var dd = quantile(req, p);
        finder.push({ p: p, dose: dd, mg: dd * t.bw, load: route === 'iv' || o.ka > 3 * o.k ? dd * acc : null });
      });
    }

    var refs = [];
    if (pd.ec50 !== null) refs.push(['EC50', pd.ec50], ['EC90', pd.ec90]);
    if (goal.thr && refs.every(function (r) { return Math.abs(r[1] - goal.thr) > 1e-9; })) refs.push(['Target', goal.thr]);
    lineChart($('rg-chart').parentNode, {
      xMax: 2 * tau, xUnit: 'h', yUnit: 'ng/mL', log: true, aria: 'Steady-state plasma concentration over two dosing intervals',
      series: [{ label: 'Projected', pts: chartPts }], band: band, refs: refs
    });
    $('rg-caption').textContent = 'Total plasma concentration over two intervals at steady state, ' + dose + ' mg/kg ' +
      (route === 'iv' ? 'IV' : 'oral') + ' every ' + tau + ' h. Log scale.' +
      (uncertain ? ' Shaded: 10th–90th percentile across the measured error for this direction.' : '');

    $('rg-rows').innerHTML = [['C<sub>max</sub>', cmax], ['C<sub>avg</sub>', cavg], ['C<sub>min</sub> (trough)', cmin]].map(function (r) {
      var e = emaxAt(r[1], pd), oc = occAt(r[1], pd);
      return '<tr><td>' + r[0] + '</td><td class="n">' + fmt(r[1]) + '</td>' +
        '<td class="n">' + (pd.fuT ? fmt(r[1] * pd.fuT) : '—') + '</td>' +
        '<td class="n">' + (e === null ? '—' : (e * 100).toFixed(0)) + '</td>' +
        '<td class="n">' + (oc === null ? '—' : (oc * 100).toFixed(0)) + '</td></tr>';
    }).join('');

    var thalf = 0.693 / o.k;
    var tiles = [
      [pta === null ? '—' : pct(pta), 'Chance of ' + goal.label + ' at this dose', pta === null ? 'set ' + goal.need : (uncertain ? 'over the measured error' : 'point estimate only'), pta !== null && pta < 0.5 ? 'flag' : ''],
      [fmt(cavg), 'Average concentration, ng/mL', 'C<sub>avg</sub> at steady state', ''],
      [fmt(thalf), 'Half-life, h', '90% of steady state by ' + fmt(3.32 * thalf) + ' h', ''],
      [fmt(1 / (1 - Math.exp(-o.k * tau))), 'Accumulation ratio', 'steady state over first dose', '']
    ];
    $('rg-tiles').innerHTML = tiles.map(function (x) {
      return '<div class="tile ' + x[3] + '"><span class="v">' + x[0] + '</span><span class="k">' + x[1] + '</span><span class="foot">' + x[2] + '</span></div>';
    }).join('');

    $('rg-finder').innerHTML = finder.length
      ? finder.map(function (f) {
          return '<tr><td>' + (uncertain ? pct(f.p) + ' chance of ' : 'Point estimate, ') + esc(goal.label) + '</td>' +
            '<td class="n">' + fmt(f.dose) + '</td><td class="n">' + fmt(f.mg) + '</td>' +
            '<td class="n">' + (f.load == null ? '—' : fmt(f.load)) + '</td></tr>';
        }).join('')
      : '<tr><td colspan="4"><div class="empty" style="padding:0.5rem 0">Set ' + esc(goal.need) + ' to find a dose.</div></td></tr>';

    var above = function (thr) {
      var n = 0;
      for (var j = 0; j < one.length - 1; j += 1) if (one[j] >= thr) n += 1;
      return n / (one.length - 1);
    };
    var src = (k.clMeasured ? 'measured' : 'projected') + ' CL ' + fmt(k.cl) + ' mL/min/kg, ' +
      (k.vssMeasured ? 'measured' : 'projected') + ' VDss ' + fmt(k.vss) + ' L/kg' +
      (route === 'iv' ? '' : ', F ' + fmt(F) + (fIn !== null ? ' entered' : k.f != null ? (k.fMeasured ? ' measured' : ' translated') : ' assumed'));
    var out = [
      ['PK used', src],
      ['Elimination', 'k = ' + fmt(o.k) + ' /h'],
      ['AUC', fmt(cavg * tau) + ' ng·h/mL per interval, ' + fmt(cavg * 24) + ' per day']
    ];
    if (pd.ec50 !== null) {
      out.push(['Time above EC50', pct(above(pd.ec50)) + ' of the interval']);
      out.push(['Time above EC90', pct(above(pd.ec90)) + ' of the interval']);
    }
    $('rg-out').innerHTML = out.map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('');

    return { o: o, cmax: cmax, cmin: cmin, cavg: cavg, pta: pta, goal: goal, finder: finder, dose: dose, tau: tau, pk: k, F: F, uncertain: uncertain };
  }

  /* --- indirect response --- */

  function renderIDR(pd, reg) {
    var ok = reg && pd.ec50 !== null && pd.turnT;
    $('idr-empty').hidden = !!ok;
    $('idr-result').hidden = !ok;
    if (!ok) return null;
    var type = $('idr-type').value;
    var days = Math.min(60, num('idr-days') || 14), Th = days * 24;
    var kout = Math.LN2 / pd.turnT, R0 = 100, kin = kout * R0;
    var max = type === '1' || type === '2' ? Math.min(pd.emax / 100, 1) : pd.emax / 100;
    var drug = function (t) {
      var c = mdConc(t, reg.o), ch = Math.pow(c, pd.hill);
      return max * ch / (Math.pow(pd.ec50, pd.hill) + ch);
    };
    var dR = function (t, r) {
      var e = drug(t);
      if (type === '1') return kin * (1 - e) - kout * r;
      if (type === '2') return kin - kout * (1 - e) * r;
      if (type === '3') return kin * (1 + e) - kout * r;
      return kin - kout * (1 + e) * r;
    };
    var steps = 3000, dt = Th / steps, r = R0, pts = [[0, R0]], ext = R0, extT = 0;
    for (var i = 0; i < steps; i += 1) {
      var t = i * dt;
      var k1 = dR(t, r), k2 = dR(t + dt / 2, r + dt * k1 / 2), k3 = dR(t + dt / 2, r + dt * k2 / 2), k4 = dR(t + dt, r + dt * k3);
      r += dt * (k1 + 2 * k2 + 2 * k3 + k4) / 6;
      if (Math.abs(r - R0) > Math.abs(ext - R0)) { ext = r; extT = t + dt; }
      if ((i + 1) % 10 === 0) pts.push([(t + dt) / 24, r]);
    }
    lineChart($('idr-chart').parentNode, {
      xMax: days, xUnit: 'd', yUnit: '% of baseline', log: false, yMin: 0, aria: 'Response as a percentage of baseline over time',
      series: [{ label: 'Response', pts: pts }], refs: [['Baseline', 100]]
    });
    var names = { 1: 'inhibition of production', 2: 'inhibition of loss', 3: 'stimulation of production', 4: 'stimulation of loss' };
    $('idr-caption').textContent = 'Response from the first dose, ' + names[type] + ', turnover half-life ' + fmt(pd.turnT) + ' h, ' +
      reg.dose + ' mg/kg every ' + reg.tau + ' h.';
    $('idr-out').innerHTML = [
      ['Largest change', fmt(ext - R0) + '% of baseline, at day ' + fmt(extT / 24)],
      ['At day ' + days, fmt(r) + '% of baseline'],
      ['Effect lag', 'response settles over about ' + fmt(4 * pd.turnT) + ' h (four turnover half-lives)']
    ].map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('');
    return { extreme: ext, end: r };
  }

  /* --- tumor growth --- */

  // Simeoni et al. 2004, psi = 20, with three damage transit compartments.
  function simeoni(p, conc, days, sampleAt) {
    var psi = 20;
    var f = function (t, x) {
      var w = x[0] + x[1] + x[2] + x[3];
      var z = p.l0 * w / p.l1, g;
      var zp = Math.pow(z, psi);
      g = isFinite(zp) ? p.l0 * x[0] / Math.pow(1 + zp, 1 / psi) : p.l1 * x[0] / w;
      var kill = p.k2 * conc(t) * x[0];
      return [g - kill, kill - p.k1 * x[1], p.k1 * (x[1] - x[2]), p.k1 * (x[2] - x[3])];
    };
    var dt = 0.02, x = [p.w0, 0, 0, 0], out = [[0, p.w0]], n = Math.ceil(days / dt), si = 0, samples = [];
    sampleAt = sampleAt || [];
    while (si < sampleAt.length && sampleAt[si] <= 0) { samples.push(p.w0); si += 1; }
    for (var i = 0; i < n; i += 1) {
      var t = i * dt;
      var add = function (a, b, h) { return a.map(function (v, j) { return v + h * b[j]; }); };
      var a1 = f(t, x), a2 = f(t + dt / 2, add(x, a1, dt / 2)), a3 = f(t + dt / 2, add(x, a2, dt / 2)), a4 = f(t + dt, add(x, a3, dt));
      x = x.map(function (v, j) { return Math.max(0, v + dt * (a1[j] + 2 * a2[j] + 2 * a3[j] + a4[j]) / 6); });
      var w = x[0] + x[1] + x[2] + x[3];
      while (si < sampleAt.length && sampleAt[si] <= t + dt + 1e-9) { samples.push(w); si += 1; }
      if ((i + 1) % 10 === 0) out.push([t + dt, w]);
    }
    return { pts: out, samples: samples };
  }

  function renderTumor(tp, reg, tgt) {
    var ok = tp && reg;
    $('tg-empty').hidden = !!ok;
    $('tg-result').hidden = !ok;
    if (!ok) return null;
    var days = Math.min(90, num('tg-days') || 21);
    var treated = simeoni(tp, function (t) { return mdConc(t * 24, reg.o); }, days);
    var control = simeoni(tp, function () { return 0; }, days);
    lineChart($('tg-chart').parentNode, {
      xMax: days, xUnit: 'd', yUnit: 'mm³', log: false, aria: 'Tumor volume over time, untreated and treated',
      series: [{ label: 'Treated', pts: treated.pts }, { label: 'Untreated', pts: control.pts, cls: 'conc-alt' }]
    });
    var endT = treated.pts[treated.pts.length - 1][1], endC = control.pts[control.pts.length - 1][1];
    var tgi = 1 - (endT - tp.w0) / (endC - tp.w0);
    $('tg-caption').textContent = 'Tumor volume in ' + tgt.label.toLowerCase() + ' at ' + reg.dose + ' mg/kg every ' + reg.tau + ' h, against no treatment.';
    $('tg-out').innerHTML = [
      ['Stasis concentration', fmt(tp.stasis) + ' ng/mL total = λ0 ÷ k2, with k2 carried over unbound (' + fmt(tp.k2src) + ' → ' + fmt(tp.k2) + ')'],
      ['Average concentration', fmt(reg.cavg) + ' ng/mL, ' + (reg.cavg >= tp.stasis ? 'above' : 'below') + ' stasis'],
      ['Day ' + days, fmt(endT) + ' mm³ treated, ' + fmt(endC) + ' untreated'],
      ['Growth inhibition', pct(tgi) + ' (1 − Δtreated / Δuntreated)']
    ].map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('');
    return { tgi: tgi, stasis: tp.stasis };
  }

  function fitTumor() {
    var sp = readSpecies(), opts = readOpts();
    cache = {};
    var pdSp = sp.filter(function (x) { return x.key === $('pd-species').value; })[0];
    var rows = ($('tg-fit-data').value || '').split(/\n/).map(function (l) {
      return l.trim().split(/[\s,;\t]+/).map(parseFloat);
    }).filter(function (r) { return r.length >= 2 && r.every(isFinite); });
    var msg = $('tg-fit-out');
    if (rows.length < 4) { msg.textContent = 'Needs at least four rows of day, control volume and treated volume.'; return; }
    var days = rows.map(function (r) { return r[0]; });
    var ctrl = rows.map(function (r) { return r[1]; });
    var trt = rows.map(function (r) { return r[2]; }).filter(isFinite);
    var maxDay = Math.max.apply(null, days);
    var sse = function (pred, obs) {
      var s = 0;
      for (var i = 0; i < obs.length; i += 1) s += Math.pow(Math.log(Math.max(pred[i], 1e-6)) - Math.log(obs[i]), 2);
      return s;
    };
    var c = nelderMead(function (x) {
      var p = { l0: Math.exp(x[0]), l1: Math.exp(x[1]), w0: Math.exp(x[2]), k1: 1, k2: 0 };
      return sse(simeoni(p, function () { return 0; }, maxDay, days).samples, ctrl);
    }, [Math.log(0.2), Math.log(100), Math.log(ctrl[0])], 0.5, 250);
    var l0 = Math.exp(c.x[0]), l1 = Math.exp(c.x[1]), w0 = Math.exp(c.x[2]);
    var text = 'Control: λ0 ' + fmt(l0) + ' /day, λ1 ' + fmt(l1) + ' mm³/day, w0 ' + fmt(w0) + ' mm³.';
    $('tg-l0').value = Number(l0.toPrecision(3));
    $('tg-l1').value = Number(l1.toPrecision(3));
    $('tg-w0').value = Number(w0.toPrecision(3));

    var pk = pkFor(sp, pdSp, opts), dose = num('tg-fit-dose');
    if (trt.length === rows.length && dose && pk.cl && pk.vss) {
      var route = $('tg-fit-route').value;
      var o = regimenOf(pk, dose, num('tg-fit-tau') || 24, route, pk.f != null ? pk.f : 1, num('rg-ka') || 1);
      var conc = function (t) { return mdConc(t * 24, o); };
      var t2 = nelderMead(function (x) {
        var p = { l0: l0, l1: l1, w0: w0, k1: Math.exp(x[0]), k2: Math.exp(x[1]) };
        return sse(simeoni(p, conc, maxDay, days).samples, trt);
      }, [Math.log(1), Math.log(0.001)], 0.7, 250);
      var k1 = Math.exp(t2.x[0]), k2 = Math.exp(t2.x[1]);
      $('tg-k1').value = Number(k1.toPrecision(3));
      $('tg-k2').value = Number(k2.toPrecision(3));
      text += ' Treated: k1 ' + fmt(k1) + ' /day, k2 ' + fmt(k2) + ' mL/ng/day, using ' + pdSp.label.toLowerCase() + ' PK (' +
        (pk.clMeasured ? 'measured' : 'projected') + ' CL ' + fmt(pk.cl) + ', VDss ' + fmt(pk.vss) + ').';
    } else if (trt.length) {
      text += ' Treated arm not fitted: needs the study dose and ' + pdSp.label.toLowerCase() + ' clearance and volume.';
    }
    msg.textContent = text + ' Residuals are on the log scale.';
    schedule();
  }

  /* --- safety margins --- */

  function renderSafety(sp, opts, reg, pd) {
    var rows = [];
    SM_DEFAULT.forEach(function (k, i) {
      var s = sp.filter(function (x) { return x.key === $('sm-sp-' + i).value; })[0];
      var noael = num('sm-noael-' + i), auc = num('sm-auc-' + i), cmax = num('sm-cmax-' + i);
      if (!noael && !auc) return;
      var est = false;
      if (!auc && noael) {
        var pk = pkFor(sp, s, opts);
        if (pk.cl) { auc = noael * (pk.f != null ? pk.f : 1) * 1000 / (pk.cl * 0.06); est = true; }
      }
      rows.push({ s: s, auc: auc, cmax: cmax, est: est });
    });
    var cell = function (v) {
      if (v == null || !isFinite(v)) return '<td class="n">—</td>';
      return '<td class="n">' + (v < 10 ? '<span class="pill stop">' + fmt(v) + '&times;</span>' : fmt(v) + '&times;') + '</td>';
    };
    if (!reg || !rows.length) {
      $('sm-rows').innerHTML = '<tr><td colspan="5"><div class="empty" style="padding:0.5rem 0">' +
        (!reg ? 'Needs a regimen in the target.' : 'Enter a NOAEL or the exposure at it.') + '</div></td></tr>';
      return [];
    }
    var aucDay = reg.cavg * 24;
    var d80 = reg.finder.length ? reg.finder[1].dose : null;
    $('sm-rows').innerHTML = rows.map(function (r) {
      var unb = r.s.fu && pd.fuT ? (r.auc * r.s.fu) / (aucDay * pd.fuT) : null;
      r.margin = r.auc / aucDay;
      return '<tr><td>' + esc(r.s.label) + (r.est ? ' <span class="foot">AUC estimated</span>' : '') + '</td>' +
        cell(r.margin) + cell(unb) + cell(r.cmax ? r.cmax / reg.cmax : null) +
        cell(d80 ? r.auc / (aucDay * d80 / reg.dose) : null) + '</tr>';
    }).join('');
    return rows;
  }

  /* --- dose equivalents --- */

  function renderEquivalents(sp, opts) {
    var dose = num('de-dose');
    var g = sp.filter(function (x) { return x.key === $('de-species').value; })[0];
    var gk = pkFor(sp, g, opts);
    $('de-rows').innerHTML = sp.map(function (s) {
      var sk = pkFor(sp, s, opts);
      var bsa = dose !== null && g.km && s.km ? dose * g.km / s.km : null;
      var useF = gk.f != null && sk.f != null;
      var expo = dose !== null && gk.cl && sk.cl ? dose * (sk.cl / (useF ? sk.f : 1)) / (gk.cl / (useF ? gk.f : 1)) : null;
      return '<tr class="' + (s.key === g.key ? 'sel' : '') + '"><td>' + esc(s.label) +
          (s.km ? ' <span class="foot">K<sub>m</sub> ' + s.km + '</span>' : '') + '</td>' +
        '<td class="n">' + fmt(bsa) + '</td><td class="n">' + fmt(expo) + '</td>' +
        '<td class="n">' + (expo === null ? '—' : fmt(expo * s.bw)) + '</td></tr>';
    }).join('');
  }

  /* --- non-compartmental analysis --- */

  function nca(text, dose, route) {
    var pts = text.split(/\n/).map(function (l) { return l.trim().split(/[\s,;\t]+/).map(parseFloat); })
      .filter(function (r) { return r.length >= 2 && isFinite(r[0]) && isFinite(r[1]) && r[0] >= 0 && r[1] >= 0; })
      .sort(function (a, b) { return a[0] - b[0]; });
    if (pts.length < 3) return { error: 'Needs at least three time and concentration pairs.' };
    var t = pts.map(function (p) { return p[0]; }), c = pts.map(function (p) { return p[1]; });
    var note = '';
    if (t[0] > 0) {
      if (route === 'iv') {
        var c0 = c[1] > 0 && c[0] > c[1] ? c[0] * Math.pow(c[0] / c[1], t[0] / (t[1] - t[0])) : c[0];
        t.unshift(0); c.unshift(c0);
        note = 'C0 back-extrapolated to ' + fmt(c0) + ' ng/mL. ';
      } else { t.unshift(0); c.unshift(0); }
    }
    var auc = 0, aumc = 0;
    for (var i = 1; i < t.length; i += 1) {
      var dt = t[i] - t[i - 1], c1 = c[i - 1], c2 = c[i];
      if (c2 < c1 && c2 > 0) {
        var kk = Math.log(c1 / c2) / dt;
        auc += (c1 - c2) / kk;
        aumc += (t[i - 1] * c1 - t[i] * c2) / kk + (c1 - c2) / (kk * kk);
      } else {
        auc += dt * (c1 + c2) / 2;
        aumc += dt * (t[i - 1] * c1 + t[i] * c2) / 2;
      }
    }
    var imax = 0;
    for (i = 1; i < c.length; i += 1) if (c[i] > c[imax]) imax = i;
    var best = null;
    var avail = c.length - imax - 1;
    for (var m = 3; m <= avail; m += 1) {
      var xs = t.slice(-m), ys = c.slice(-m);
      if (ys.some(function (v) { return v <= 0; })) break;
      var ly = ys.map(Math.log), n = m;
      var mx = xs.reduce(function (a, b) { return a + b; }, 0) / n, my = ly.reduce(function (a, b) { return a + b; }, 0) / n;
      var sxy = 0, sxx = 0, syy = 0;
      for (var j = 0; j < n; j += 1) { sxy += (xs[j] - mx) * (ly[j] - my); sxx += (xs[j] - mx) * (xs[j] - mx); syy += (ly[j] - my) * (ly[j] - my); }
      var slope = sxy / sxx;
      if (!(slope < 0)) continue;
      var r2 = syy ? sxy * sxy / (sxx * syy) : 1;
      var adj = 1 - (1 - r2) * (n - 1) / (n - 2);
      if (!best || adj > best.adj + 1e-4 || (Math.abs(adj - best.adj) <= 1e-4 && n > best.n)) best = { lz: -slope, adj: adj, n: n, r2: r2 };
    }
    if (!best) return { error: 'No declining terminal phase to fit.' };
    var tl = t[t.length - 1], cl = c[c.length - 1];
    var aucInf = auc + cl / best.lz, aumcInf = aumc + tl * cl / best.lz + cl / (best.lz * best.lz);
    var res = { auc: aucInf, aucLast: auc, lz: best.lz, thalf: Math.LN2 / best.lz, n: best.n, r2: best.r2,
                extrap: (aucInf - auc) / aucInf, cmax: c[imax], tmax: t[imax], note: note };
    if (route === 'iv' && dose) {
      var clLh = dose * 1000 / aucInf;          // L/h/kg
      res.cl = clLh * 1000 / 60;                 // mL/min/kg
      res.mrt = aumcInf / aucInf;
      res.vss = clLh * res.mrt;
    }
    return res;
  }

  var ncaResult = null;
  function renderNCA() {
    var dose = num('nca-dose'), route = $('nca-route').value, text = $('nca-data').value || '';
    var out = $('nca-out'), use = $('nca-use');
    ncaResult = null;
    use.hidden = true;
    if (!text.trim()) { out.innerHTML = ''; return; }
    var r = nca(text, dose, route);
    if (r.error) { out.innerHTML = '<dt>Not computed</dt><dd class="prose">' + esc(r.error) + '</dd>'; return; }
    var s = byKey[$('nca-species').value];
    var rows = [
      ['AUC0-∞', fmt(r.auc) + ' ng·h/mL (' + pct(r.extrap) + ' extrapolated' + (r.extrap > 0.2 ? ', over 20% — sample later' : '') + ')'],
      ['Terminal phase', 'λz ' + fmt(r.lz) + ' /h from the last ' + r.n + ' points, R² ' + r.r2.toFixed(3) + ', t½ ' + fmt(r.thalf) + ' h']
    ];
    if (route === 'po') rows.push(['Cmax', fmt(r.cmax) + ' ng/mL at ' + fmt(r.tmax) + ' h']);
    if (route === 'iv') {
      if (!dose) rows.push(['CL, VDss', 'enter the dose']);
      else {
        rows.push(['CL', fmt(r.cl) + ' mL/min/kg = dose ÷ AUC']);
        rows.push(['VDss', fmt(r.vss) + ' L/kg = CL × MRT ' + fmt(r.mrt) + ' h']);
        ncaResult = { key: s.key, cl: r.cl, vss: r.vss };
      }
    } else {
      var clS = num('tx-' + s.key + '-cl');
      if (dose && clS) {
        var F = clS * 0.06 * r.auc / 1000 / dose;
        rows.push(['F', fmt(F) + ' = CL × AUC ÷ dose, using ' + s.label.toLowerCase() + ' IV CL ' + fmt(clS)]);
        if (F > 0 && F <= 1.2) ncaResult = { key: s.key, f: Math.min(1, F) };
      } else {
        rows.push(['F', 'needs the dose and ' + s.label.toLowerCase() + ' IV clearance in the table']);
      }
    }
    out.innerHTML = (r.note ? '<dt>Note</dt><dd class="prose">' + esc(r.note) + '</dd>' : '') +
      rows.map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('');
    if (ncaResult) {
      use.hidden = false;
      use.textContent = 'Use for ' + s.label.toLowerCase() + (ncaResult.f != null ? ' F' : ' CL and VDss');
    }
  }
  $('nca-use').addEventListener('click', function () {
    if (!ncaResult) return;
    var k = ncaResult.key;
    if (ncaResult.cl != null) {
      $('tx-' + k + '-cl').value = Number(ncaResult.cl.toPrecision(3));
      $('tx-' + k + '-vss').value = Number(ncaResult.vss.toPrecision(3));
    }
    if (ncaResult.f != null) $('tx-' + k + '-f').value = Number(ncaResult.f.toFixed(2));
    schedule();
  });

  /* --- similar compounds --- */

  var RDKIT_URL = 'https://cdn.jsdelivr.net/npm/@rdkit/rdkit@2026.3.6/dist/';
  var rdkitPromise = null, refFps = null;
  function loadRDKit() {
    if (rdkitPromise) return rdkitPromise;
    rdkitPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = RDKIT_URL + 'RDKit_minimal.js';
      s.onload = function () {
        window.initRDKitModule({ locateFile: function () { return RDKIT_URL + 'RDKit_minimal.wasm'; } }).then(resolve, reject);
      };
      s.onerror = function () { reject(new Error('could not load RDKit')); };
      document.head.appendChild(s);
    });
    rdkitPromise.catch(function () { rdkitPromise = null; });
    return rdkitPromise;
  }
  var FP = JSON.stringify({ radius: 2, nBits: 2048 });
  function onBits(RD, smiles) {
    var mol = RD.get_mol(smiles);
    if (!mol || !mol.is_valid()) { if (mol) mol.delete(); return null; }
    var bits = mol.get_morgan_fp(FP), on = [];
    for (var i = 0; i < bits.length; i += 1) if (bits.charCodeAt(i) === 49) on.push(i);
    var desc = null;
    try { desc = JSON.parse(mol.get_descriptors()); } catch (e) { /* older builds */ }
    mol.delete();
    return { on: on, mw: desc ? desc.amw : null };
  }
  function tanimoto(q, on) {
    var both = 0;
    for (var i = 0; i < on.length; i += 1) if (q[on[i]]) both += 1;
    return both / (q.count + on.length - both);
  }

  function runSimilar() {
    var smiles = ($('tx-smiles').value || '').trim();
    var status = $('sim-status');
    if (!smiles) { status.textContent = 'Enter a SMILES structure in the compound panel first.'; return; }
    status.textContent = 'Loading RDKit…';
    loadRDKit().then(function (RD) {
      status.textContent = 'Comparing against ' + REFERENCE.length + ' compounds…';
      var qb = onBits(RD, smiles);
      if (!qb) { status.textContent = 'RDKit could not read that SMILES.'; return; }
      if (!num('tx-mw') && qb.mw) { $('tx-mw').value = qb.mw.toFixed(1); }
      if (!refFps) refFps = REFERENCE.map(function (r) { var b = onBits(RD, r.smiles); return b ? b.on : null; });
      var q = new Uint8Array(2048);
      qb.on.forEach(function (i) { q[i] = 1; });
      q.count = qb.on.length;
      var scored = REFERENCE.map(function (r, i) { return { r: r, sim: refFps[i] ? tanimoto(q, refFps[i]) : 0 }; })
        .sort(function (a, b) { return b.sim - a.sim; }).slice(0, 10);
      last.similar = scored;
      status.textContent = 'Done. Nearest ' + scored.length + ' by Morgan fingerprint (radius 2, 2048 bits).';
      renderSimilar();
    }, function (e) {
      status.textContent = 'RDKit did not load (' + e.message + '). The similarity check needs a network connection the first time.';
    });
  }

  function renderSimilar() {
    var scored = last.similar;
    if (!scored) return;
    var sp = readSpecies(), opts = readOpts(), tgt = byKey[state.target];
    var sources = sp.filter(function (x) { return x.key !== tgt.key && x.cl !== null && x.data; }).map(function (x) { return x.key; });
    var folds = [];
    $('sim-rows').innerHTML = scored.map(function (n) {
      var pk = n.r.pk, have = Object.keys(pk).filter(function (k) { return pk[k][0] != null; });
      var pred = null, obs = tgt.data && pk[tgt.data] ? pk[tgt.data][0] : null;
      var use = sources.filter(function (k) { return pk[k] && pk[k][0] != null; });
      if (obs && use.length) {
        var nsp = TX.map(function (s) {
          var o = {};
          Object.keys(s).forEach(function (k) { o[k] = s[k]; });
          var row = pk[s.key];
          var keep = row && (use.indexOf(s.key) !== -1 || s.key === tgt.key);
          o.cl = keep && row[0] != null ? row[0] : null;
          o.vss = keep && row[1] != null ? row[1] : null;
          o.fu = keep && row[2] != null ? row[2] : null;
          o.f = null;
          if (s.key === tgt.key) { o.cl = null; o.vss = null; }
          return o;
        });
        var t = nsp.filter(function (x) { return x.key === tgt.key; })[0];
        var pr = project(nsp, t, 'cl', opts);
        pred = pr.best ? pr.best.value : null;
      }
      var fold = pred && obs ? Math.max(pred / obs, obs / pred) : null;
      if (fold) folds.push(fold);
      return '<tr><td>' + esc(n.r.name) + '</td><td class="n">' + n.sim.toFixed(2) + '</td>' +
        '<td>' + have.map(esc).join(', ') + '</td>' +
        '<td class="n">' + fmt(pred) + '</td><td class="n">' + fmt(obs) + '</td>' +
        '<td class="n">' + (fold ? (fold > 3 ? '<span class="pill stop">' + fmt(fold) + '&times;</span>' : fmt(fold) + '&times;') : '—') + '</td></tr>';
    }).join('');
    var top = scored[0] ? scored[0].sim : 0;
    var flags = [];
    if (top < 0.35) flags.push(['warn', 'No close analogue in the public table',
      'The nearest compound has a similarity of ' + top.toFixed(2) + '. The measured accuracy on this screen comes from compounds unlike this one.']);
    if (folds.length) {
      folds.sort(function (a, b) { return a - b; });
      var gm = Math.exp(folds.reduce(function (a, b) { return a + Math.log(b); }, 0) / folds.length);
      var dir = pkFor(sp, sp.filter(function (x) { return x.key === tgt.key; })[0], opts).clRow;
      flags.push([gm > (dir && dir.acc ? dir.acc.gmfe * 1.25 : 99) ? 'warn' : 'plain', 'This direction on the nearest neighbours',
        'Clearance projected the same way missed by ' + fmt(gm) + '× on average across ' + folds.length + ' neighbours with data' +
        (dir && dir.acc ? ', against ' + dir.acc.gmfe.toFixed(2) + '× across the whole table' : '') + '.']);
    } else if (!tgt.data) {
      flags.push(['plain', 'Neighbours cannot be scored for ' + tgt.label.toLowerCase(), 'The public table has rat, dog, monkey and human only.']);
    } else {
      flags.push(['plain', 'Neighbours not scored', 'None of the nearest compounds has both the species you entered and a measured ' + tgt.label.toLowerCase() + ' clearance.']);
    }
    $('sim-summary').innerHTML = callout(flags);
  }
  $('sim-run').addEventListener('click', runSimilar);

  /* --- save, compare, share --- */

  var SAVE_KEY = 'allometer-translations';
  function loadTranslations() {
    try { var a = JSON.parse(localStorage.getItem(SAVE_KEY) || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function storeTranslations(list) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
  }
  function collectState() {
    var f = {};
    document.querySelectorAll('main input[id], main select[id], main textarea[id]').forEach(function (el) {
      if (el.type === 'checkbox') f[el.id] = el.checked ? 1 : 0;
      else if (el.value !== '') f[el.id] = el.value;
    });
    return { v: 1, f: f };
  }
  function applyState(st) {
    if (!st || !st.f) return;
    document.querySelectorAll('main input[id], main textarea[id]').forEach(function (el) {
      if (el.type === 'checkbox') return;
      if (/-bw$/.test(el.id)) return;
      el.value = '';
    });
    Object.keys(st.f).forEach(function (id) {
      var el = $(id);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = !!st.f[id];
      else el.value = st.f[id];
    });
    state.target = st.f['tx-target'] || 'human';
    $('tx-target').value = state.target;
    last.similar = null;
    schedule();
  }
  function encodeState(st) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(st)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeState(s) {
    try {
      s = s.replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      return JSON.parse(decodeURIComponent(escape(atob(s))));
    } catch (e) { return null; }
  }

  function renderSaved() {
    var list = loadTranslations();
    $('sv-rows').innerHTML = list.length
      ? list.map(function (x, i) {
          return '<tr><td>' + esc(x.id) + '</td><td>' + esc(x.target) + '</td>' +
            '<td class="n">' + fmt(x.cl) + '</td><td class="n">' + fmt(x.vss) + '</td><td class="n">' + fmt(x.thalf) + '</td>' +
            '<td class="n">' + fmt(x.d80) + '</td><td>' + esc(x.at) + '</td>' +
            '<td class="nowrap"><button class="btn ghost sm" type="button" data-load="' + i + '">Load</button> ' +
            '<button class="btn ghost sm" type="button" data-del="' + i + '">Delete</button></td></tr>';
        }).join('')
      : '<tr><td colspan="8"><div class="empty" style="padding:0.5rem 0">Nothing saved yet. Saved translations are listed here side by side.</div></td></tr>';
  }
  $('sv-rows').addEventListener('click', function (ev) {
    var b = ev.target.closest('button');
    if (!b) return;
    var list = loadTranslations();
    if (b.hasAttribute('data-load')) applyState(list[+b.getAttribute('data-load')].state);
    if (b.hasAttribute('data-del')) { list.splice(+b.getAttribute('data-del'), 1); storeTranslations(list); renderSaved(); }
  });
  function message(html, bad) {
    $('sv-msg').innerHTML = '<p class="' + (bad ? 'foot' : 'saved') + '"' + (bad ? ' style="color:var(--stop)"' : '') + '>' + html + '</p>';
  }
  $('sv-save').addEventListener('click', function () {
    var k = last.pk, tgt = byKey[state.target];
    if (!k || (k.cl == null && k.vss == null)) { message('Nothing to save yet.', true); return; }
    var id = ($('tx-id').value || '').trim() || 'Untitled compound';
    var list = loadTranslations();
    list.unshift({
      id: id, target: tgt.label, cl: k.cl, vss: k.vss,
      thalf: k.cl && k.vss ? 0.693 * k.vss * 1000 / k.cl / 60 : null,
      d80: last.reg && last.reg.finder.length ? last.reg.finder[1].dose : null,
      at: new Date().toISOString().slice(0, 16).replace('T', ' '),
      state: collectState()
    });
    message(storeTranslations(list.slice(0, 50)) ? 'Saved ' + esc(id) + ' to ' + esc(tgt.label.toLowerCase()) + '.' : 'This browser is blocking local storage.', false);
    renderSaved();
  });
  $('sv-series').addEventListener('click', function () {
    var k = last.pk;
    if (!k || !k.cl) return;
    var sp = readSpecies();
    var has = function (key) { return sp.filter(function (x) { return x.key === key; })[0].cl !== null; };
    var id = ($('tx-id').value || '').trim() || 'Untitled compound';
    var entry = {
      id: id, chemotype: 'Unspecified', rat: has('rat'), dog: has('dog'), monkey: has('monkey'),
      cl: Number(k.cl.toFixed(1)), vss: k.vss == null ? null : Number(k.vss.toFixed(1)),
      method: k.clMeasured ? 'Measured in human' : 'Cross-species: ' + k.clRow.name,
      gmfe: k.clRow && k.clRow.acc ? k.clRow.acc.gmfe : null,
      domain: 'Domain not checked', review: 'Needs review', href: null, mine: true
    };
    var list = A.loadSaved().filter(function (c) { return c.id !== id; });
    list.unshift(entry);
    message(A.saveAll(list) ? 'Added ' + esc(id) + ' to the <a href="index.html">compounds screen</a>.' : 'This browser is blocking local storage.', false);
  });
  $('sv-link').addEventListener('click', function () {
    var url = location.origin + location.pathname + '#s=' + encodeState(collectState());
    var done = function () { message('Link copied. It carries every input on this page, so anyone who opens it sees the same translation.', false); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, function () { history.replaceState(null, '', url); message('Copy the address bar: the link is there.', false); });
    } else {
      history.replaceState(null, '', url);
      message('Copy the address bar: the link is there.', false);
    }
  });
  $('sv-csv').addEventListener('click', function () {
    var sp = readSpecies(), opts = readOpts();
    cache = {};
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = [['section', 'item', 'value', 'unit', 'basis'].join(',')];
    var add = function (a) { lines.push(a.map(q).join(',')); };
    add(['compound', 'id', ($('tx-id').value || '').trim(), '', '']);
    add(['compound', 'target', byKey[state.target].label, '', '']);
    sp.forEach(function (s) {
      var k = pkFor(sp, s, opts);
      add(['species', s.label + ' CL', k.cl == null ? '' : k.cl.toPrecision(3), 'mL/min/kg', k.clMeasured ? 'measured' : (k.clRow ? k.clRow.name : '')]);
      add(['species', s.label + ' VDss', k.vss == null ? '' : k.vss.toPrecision(3), 'L/kg', k.vssMeasured ? 'measured' : (k.vssRow ? k.vssRow.name : '')]);
      add(['species', s.label + ' F', k.f == null ? '' : k.f.toPrecision(2), '', k.fMeasured ? 'measured' : (k.f == null ? '' : 'translated')]);
    });
    var r = last.reg;
    if (r) {
      add(['regimen', 'dose', r.dose, 'mg/kg', 'every ' + r.tau + ' h']);
      add(['regimen', 'Cmax', r.cmax.toPrecision(3), 'ng/mL', '']);
      add(['regimen', 'Cavg', r.cavg.toPrecision(3), 'ng/mL', '']);
      add(['regimen', 'Cmin', r.cmin.toPrecision(3), 'ng/mL', '']);
      if (r.pta != null) add(['regimen', 'chance of ' + r.goal.label, (r.pta * 100).toFixed(0), '%', r.uncertain ? 'sampled' : 'point estimate']);
      r.finder.forEach(function (f, i) { add(['dose finder', ['50%', '80%', '90%'][i] + ' chance', f.dose.toPrecision(3), 'mg/kg', r.goal.label]); });
    }
    (last.margins || []).forEach(function (m) { add(['safety', m.s.label + ' AUC margin', m.margin.toPrecision(3), 'x', m.est ? 'AUC estimated' : 'AUC entered']); });
    var blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (($('tx-id').value || 'translation').trim().replace(/[^\w.-]+/g, '_')) + '-' + state.target + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  $('sv-print').addEventListener('click', function () { window.print(); });

  /* ---------------- render all ---------------- */

  function readOpts() { return { bias: $('tx-bias').checked, mat: $('tx-maturation').value }; }

  function renderAll() {
    cache = {};
    var sp = readSpecies(), opts = readOpts();
    var tgt = sp.filter(function (x) { return x.key === state.target; })[0];
    document.querySelectorAll('[data-tgt-name]').forEach(function (el) { el.textContent = tgt.label.toLowerCase(); });
    renderPK(sp, tgt, opts);
    renderMatrix(sp, opts);
    var pd = renderPD(sp, tgt);
    var tp = tumorParams(pd);
    var reg = renderRegimen(sp, tgt, opts, pd, tp);
    renderIDR(pd, reg);
    renderTumor(tp, reg, tgt);
    last.margins = renderSafety(sp, opts, reg, pd);
    renderEquivalents(sp, opts);
    if (last.similar) renderSimilar();
    last.pk = pkFor(sp, tgt, opts);
    last.reg = reg;
    $('sv-series').hidden = !(tgt.key === 'human' && last.pk.cl);
  }

  var pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; renderAll(); });
  }

  function setTarget(key) {
    state.target = key;
    $('tx-target').value = key;
    schedule();
  }
  $('tx-target').addEventListener('change', function () { setTarget(this.value); });
  $('tx-matrix').addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr[data-key]');
    if (tr) setTarget(tr.getAttribute('data-key'));
  });
  $('tx-matrix').addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    var tr = ev.target.closest('tr[data-key]');
    if (tr) { ev.preventDefault(); setTarget(tr.getAttribute('data-key')); }
  });
  ['input', 'change'].forEach(function (type) {
    document.querySelector('main').addEventListener(type, function (ev) {
      var id = ev.target.id || '';
      if (id === 'tx-target' || id === 'tg-fit-data' || /^tg-fit-/.test(id)) return;
      if (/^nca-/.test(id)) { renderNCA(); return; }
      if (ev.target.matches('input, select')) {
        if (/^tx-[a-z0-9]+-cl$/.test(id)) renderNCA();
        schedule();
      }
    });
  });
  $('tg-fit').addEventListener('click', fitTumor);

  /* ---------------- worked example ---------------- */

  var EXAMPLE = {
    'tx-id': 'BTX-4417', 'tx-mw': '367.4', 'tx-smiles': 'CN1CCN(CC1)c1ccc(Nc2ncc(F)c(n2)-c2cnn(C)c2)cc1',
    'tx-mouse-cl': '52', 'tx-mouse-vss': '2.4', 'tx-mouse-fu': '0.09', 'tx-mouse-f': '0.5',
    'tx-rat-cl': '31.9', 'tx-rat-vss': '2.1', 'tx-rat-fu': '0.12', 'tx-rat-f': '0.45',
    'tx-dog-cl': '11.1', 'tx-dog-vss': '1.8', 'tx-dog-fu': '0.18', 'tx-dog-f': '0.6',
    'tx-monkey-cl': '8.3', 'tx-monkey-vss': '1.6', 'tx-monkey-fu': '0.15', 'tx-monkey-f': '0.3',
    'tx-human-fu': '0.1',
    'pd-species': 'mouse', 'pd-ec50': '420', 'pd-hill': '1.5', 'pd-emax': '90', 'pd-ratio': '1', 'pd-kd': '12',
    'idr-type': '1', 'idr-turnover': '6', 'idr-days': '14',
    'rg-dose': '3', 'rg-tau': '12', 'rg-route': 'po', 'rg-ka': '1', 'rg-goal': 'trough_ec50',
    'tg-l0': '0.18', 'tg-l1': '120', 'tg-k2': '0.00025', 'tg-k1': '0.8', 'tg-w0': '150', 'tg-days': '21',
    'tg-fit-dose': '25', 'tg-fit-tau': '24', 'tg-fit-route': 'po',
    'sm-noael-0': '45', 'sm-auc-0': '98000', 'sm-noael-1': '10', 'sm-auc-1': '41000', 'sm-cmax-1': '5200', 'sm-noael-2': '15',
    'de-dose': '10', 'de-species': 'rat',
    'nca-species': 'rat', 'nca-route': 'iv', 'nca-dose': '2',
    'nca-data': '0.083, 2410\n0.25, 1980\n0.5, 1620\n1, 1180\n2, 690\n4, 260\n8, 41'
  };
  $('tx-example').addEventListener('click', function () {
    var st = { v: 1, f: {} };
    Object.keys(EXAMPLE).forEach(function (k) { st.f[k] = EXAMPLE[k]; });
    st.f['tx-target'] = 'human';
    st.f['tx-bias'] = 1;
    st.f['tx-maturation'] = 'gfr';
    applyState(st);
    renderNCA();
  });
  $('tx-clear').addEventListener('click', function () {
    applyState({ v: 1, f: { 'tx-target': 'human', 'tx-bias': 1, 'tx-maturation': 'gfr', 'rg-dose': '1', 'rg-tau': '24', 'rg-ka': '1',
      'pd-hill': '1', 'pd-emax': '100', 'pd-ratio': '1', 'idr-days': '14', 'tg-w0': '150', 'tg-days': '21', 'tg-fit-tau': '24', 'de-dose': '10' } });
    TX.forEach(function (s) { $('tx-' + s.key + '-bw').value = s.bw; });
    $('sim-rows').innerHTML = '<tr><td colspan="6"><div class="empty" style="padding:0.5rem 0">Not run yet.</div></td></tr>';
    $('sim-summary').innerHTML = '';
    renderNCA();
  });

  renderSaved();
  var fromLink = location.hash.indexOf('#s=') === 0 ? decodeState(location.hash.slice(3)) : null;
  if (fromLink) { applyState(fromLink); renderNCA(); } else renderAll();
}());
