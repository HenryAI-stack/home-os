// Admin panel UI (single page, no build step).
// Kept inside String.raw: the page script must not use backticks or "${".

export const ADMIN_PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0b0d10">
<title>home-os · admin</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--bg:#0b0d10;--panel:#14171c;--panel2:#1a1e24;--line:#262b33;--text:#e7e9ec;--muted:#8b949e;--accent:#f5c542;--ok:#3fb950;--bad:#f85149;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 "IBM Plex Sans",system-ui,sans-serif;padding-bottom:48px}
.wrap{max-width:760px;margin:0 auto;padding:16px}
header{display:flex;align-items:center;gap:12px;margin:10px 0 18px}
.glow{width:38px;height:38px;border-radius:50%;flex:none;background:radial-gradient(circle at 50% 40%,#fff6d6,var(--accent) 45%,#b7791f 72%,transparent 74%);box-shadow:0 0 26px rgba(245,197,66,.45)}
h1{font-size:20px;margin:0;font-weight:600}
.sub{color:var(--muted);font:12.5px "IBM Plex Mono",monospace}
section{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px;margin-bottom:16px}
h2{font-size:12px;text-transform:uppercase;letter-spacing:1.4px;color:var(--muted);margin:0 0 10px;font-weight:500}
.row{display:flex;align-items:center;gap:10px;justify-content:space-between;padding:9px 0;border-top:1px solid var(--line)}
.row:first-child{border-top:0}
.row .k{color:var(--muted);font-size:13.5px;flex:none}
.row .v{text-align:right;min-width:0}
.mono{font-family:"IBM Plex Mono",monospace;font-size:12.5px;word-break:break-all}
.ok{color:var(--ok)}.bad{color:var(--bad)}
button{background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:10px;padding:9px 13px;font:inherit;font-size:14px;cursor:pointer}
button:active{transform:translateY(1px)}
button.primary{background:var(--accent);color:#14110a;border-color:transparent;font-weight:600}
button.small{padding:4px 10px;font-size:12.5px}
button:disabled{opacity:.5;cursor:default}
.device{border:1px solid var(--line);border-radius:12px;padding:14px;margin-top:12px;background:var(--panel2)}
.device:first-child{margin-top:0}
.dhead{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.dname{font-weight:600;font-size:16px}
.dmeta{color:var(--muted);font-size:12.5px}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:var(--bad);vertical-align:1px}
.dot.on{background:var(--ok)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 2px}
.chip{font:11.5px "IBM Plex Mono",monospace;padding:2px 8px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
.chip.hot{border-color:rgba(245,197,66,.5);color:var(--accent)}
.ctrl{display:grid;grid-template-columns:86px 1fr;gap:10px;align-items:center;margin-top:12px}
.ctrl label{color:var(--muted);font-size:13px}
input[type=range]{width:100%;accent-color:var(--accent)}
input[type=range].kelvin{accent-color:#ffd9a0}
input[type=color]{width:64px;height:34px;border:1px solid var(--line);border-radius:8px;background:none;padding:2px}
input[type=text],textarea,select{width:100%;background:var(--bg);color:var(--text);border:1px solid var(--line);border-radius:10px;padding:10px;font:13px "IBM Plex Mono",monospace}
textarea{min-height:130px;resize:vertical}
.switch{position:relative;width:52px;height:30px;flex:none;display:inline-block}
.switch input{opacity:0;width:0;height:0}
.slider{position:absolute;inset:0;background:#30363d;border-radius:999px;transition:.2s;cursor:pointer}
.slider:before{content:"";position:absolute;width:24px;height:24px;left:3px;top:3px;background:#fff;border-radius:50%;transition:.2s}
.switch input:checked+.slider{background:var(--accent)}
.switch input:checked+.slider:before{transform:translateX(22px)}
details{margin-top:12px}
summary{cursor:pointer;color:var(--muted);font-size:13px}
table{width:100%;border-collapse:collapse;margin-top:8px}
td{border-top:1px solid var(--line);padding:6px 4px;vertical-align:top}
.hint{color:var(--muted);font-size:13px;margin:8px 0 0}
.stack{display:grid;gap:10px}
.btns{display:flex;gap:8px;flex-wrap:wrap}
.toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#22272e;border:1px solid var(--line);padding:10px 16px;border-radius:10px;font-size:14px;opacity:0;transition:.25s;pointer-events:none;max-width:92vw;z-index:9}
.toast.show{opacity:1}
.err{background:rgba(248,81,73,.1);border:1px solid rgba(248,81,73,.4);color:#ffb4ae;border-radius:10px;padding:10px 12px;font-size:13.5px;margin-top:10px}
.scene{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 0;border-top:1px solid var(--line)}
.scene:first-child{border-top:0}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="glow"></div>
    <div><h1>home-os</h1><div class="sub">tuya → google home bridge</div></div>
    <button id="reload" class="small" style="margin-left:auto">↻ Refresh</button>
  </header>

  <section><h2>Setup</h2><div id="setup">Loading…</div></section>

  <section><h2>Devices</h2><div id="devices">Loading…</div></section>

  <section>
    <h2>Scenes for Google</h2>
    <p class="hint" style="margin-top:0">Set an effect (e.g. Aurora) in the Tuya app, then capture it here. Every saved scene shows up in Google Home — say <b>“Hey Google, activate Aurora”</b>. After adding or deleting scenes, say <b>“Hey Google, sync my devices”</b>.</p>
    <div class="stack" style="margin-top:12px">
      <select id="capDevice"></select>
      <button id="capBtn">Capture current look</button>
      <input id="sceneName" type="text" placeholder="Scene name, e.g. Aurora" maxlength="40">
      <textarea id="sceneCmds" spellcheck="false" placeholder='[{"code":"work_mode","value":"scene"}]'></textarea>
      <div class="btns"><button id="testBtn">Test on lamp</button><button id="saveBtn" class="primary">Save scene</button><button id="clearBtn">Clear</button></div>
    </div>
    <div id="scenes" style="margin-top:14px"></div>
  </section>
</div>
<div id="toast" class="toast"></div>

<script>
var S = { data: null, editId: null };
function $(id) { return document.getElementById(id); }
function el(tag, attrs, kids) {
  var e = document.createElement(tag);
  attrs = attrs || {};
  Object.keys(attrs).forEach(function (k) {
    var v = attrs[k];
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  });
  (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
  return e;
}
function toast(msg, bad) {
  var t = $('toast');
  t.textContent = msg;
  t.style.borderColor = bad ? 'var(--bad)' : 'var(--line)';
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(function () { t.classList.remove('show'); }, 3000);
}
function api(path, opts) {
  opts = opts || {};
  return fetch('/admin/api' + path, {
    method: opts.method || 'GET',
    headers: { 'x-home-os': '1', 'content-type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  }).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      return data;
    });
  });
}
function copy(v) {
  if (navigator.clipboard) navigator.clipboard.writeText(v).then(function () { toast('Copied'); }, function () { toast(v); });
  else toast(v);
}
function hexToHsv(hex) {
  var n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, h = 0;
  if (d) { if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return { hue: Math.round(h), saturation: max ? d / max : 0 };
}
function hsvToHex(h, s) {
  var f = function (n) { var k = (n + h / 60) % 6; return 1 - s * Math.max(0, Math.min(k, 4 - k, 1)); };
  var to = function (x) { return ('0' + Math.round(x * 255).toString(16)).slice(-2); };
  return '#' + to(f(5)) + to(f(3)) + to(f(1));
}

function row(k, v) { return el('div', { class: 'row' }, [el('span', { class: 'k', text: k }), el('span', { class: 'v' }, [v])]); }
function copyRow(k, v) {
  return el('div', { class: 'row' }, [
    el('div', { style: 'min-width:0' }, [el('div', { class: 'k', text: k }), el('div', { class: 'mono', text: v })]),
    el('button', { class: 'small', text: 'Copy', onclick: function () { copy(v); } })
  ]);
}
function mark(ok, yes, no) { return el('span', { class: ok ? 'ok' : 'bad', text: ok ? '✓ ' + (yes || 'ok') : '✗ ' + (no || 'missing') }); }

function renderSetup(d) {
  var c = d.config, box = $('setup');
  box.innerHTML = '';
  box.appendChild(row('Tuya cloud', d.tuyaError ? mark(false, '', 'error') : mark(true, 'connected')));
  if (d.tuyaError) box.appendChild(el('div', { class: 'err', text: d.tuyaError }));
  Object.keys(c.secrets).forEach(function (k) { box.appendChild(row(k, mark(c.secrets[k], 'set'))); });
  box.appendChild(row('Scene storage (KV)', mark(c.kv, 'ready', 'not bound')));
  box.appendChild(row('Tuya endpoint', el('span', { class: 'mono', text: c.tuyaEndpoint })));
  box.appendChild(el('p', { class: 'hint', text: 'Google Home Developer Console → Account linking / Cloud fulfillment:' }));
  box.appendChild(copyRow('Client ID', c.google.clientId));
  box.appendChild(row('Client secret', el('span', { class: 'mono', text: 'your OAUTH_CLIENT_SECRET' })));
  box.appendChild(copyRow('Authorization URL', c.google.authorizationUrl));
  box.appendChild(copyRow('Token URL', c.google.tokenUrl));
  box.appendChild(copyRow('Cloud fulfillment URL', c.google.fulfillmentUrl));
  if (!c.google.projectIdSet) box.appendChild(el('p', { class: 'hint', text: 'Tip: set GOOGLE_PROJECT_ID in wrangler.toml so only your Google project can link.' }));
}

function control(id, body) {
  return api('/devices/' + encodeURIComponent(id) + '/control', { method: 'POST', body: body })
    .then(function () { toast('Sent ✓'); })
    .catch(function (e) { toast(e.message, true); });
}

function toggle(id, on) {
  var inp = el('input', { type: 'checkbox' });
  inp.checked = !!on;
  inp.addEventListener('change', function () { control(id, { on: inp.checked }); });
  return el('label', { class: 'switch' }, [inp, el('span', { class: 'slider' })]);
}

function sliders(id, p, st, kelvin) {
  var out = [];
  if (p.bright || p.colour) {
    var br = el('input', { type: 'range', min: 1, max: 100, value: st.brightness || 100 });
    br.addEventListener('change', function () { control(id, { brightness: Number(br.value) }); });
    out.push(el('div', { class: 'ctrl' }, [el('label', { text: 'Brightness' }), br]));
  }
  if (p.colour) {
    var hsv = st.color && st.color.spectrumHsv;
    var col = el('input', { type: 'color', value: hsv ? hsvToHex(hsv.hue, hsv.saturation) : '#ff8800' });
    col.addEventListener('change', function () { control(id, { hsv: hexToHsv(col.value) }); });
    out.push(el('div', { class: 'ctrl' }, [el('label', { text: 'Colour' }), el('div', {}, [col])]));
  }
  if (p.temp) {
    var kv = (st.color && st.color.temperatureK) || Math.round((kelvin.minK + kelvin.maxK) / 2);
    var kl = el('input', { type: 'range', class: 'kelvin', min: kelvin.minK, max: kelvin.maxK, step: 100, value: kv });
    kl.addEventListener('change', function () { control(id, { kelvin: Number(kl.value) }); });
    out.push(el('div', { class: 'ctrl' }, [el('label', { text: 'White (K)' }), kl]));
  }
  return out;
}

function renderDevice(d, kelvin) {
  var p = d.profile || {}, st = d.state || {}, kids = [];
  kids.push(el('div', { class: 'dhead' }, [
    el('div', {}, [
      el('div', { class: 'dname' }, [el('span', { class: 'dot' + (d.online ? ' on' : '') }), d.name || d.id]),
      el('div', { class: 'dmeta', text: [d.product, d.category, (d.zones && d.zones.length) ? 'master power' : ''].filter(Boolean).join(' · ') })
    ]),
    p.switchCode ? toggle(d.id, st.on) : null
  ]));
  if (d.error) kids.push(el('div', { class: 'err', text: d.error }));

  var chips = [el('span', { class: 'chip' + (d.exposed ? ' hot' : ''), text: d.exposed ? 'in Google Home' : 'not exposed' })];
  ((d.google && d.google.traits) || []).forEach(function (t) { chips.push(el('span', { class: 'chip', text: t.split('.').pop() })); });
  kids.push(el('div', { class: 'chips' }, chips));
  sliders(d.id, p, st, kelvin).forEach(function (x) { kids.push(x); });

  (d.zones || []).forEach(function (z) {
    var zk = [el('div', { class: 'dhead' }, [
      el('div', { class: 'dname', style: 'font-size:15px', text: (d.name || '') + ' ' + z.label }),
      toggle(z.id, z.state && z.state.on)
    ])];
    var zc = (z.google.traits || []).map(function (t) { return el('span', { class: 'chip', text: t.split('.').pop() }); });
    zk.push(el('div', { class: 'chips' }, zc));
    sliders(z.id, z.profile, z.state || {}, kelvin).forEach(function (x) { zk.push(x); });
    kids.push(el('div', { class: 'device', style: 'margin-top:12px;background:var(--panel)' }, zk));
  });

  var rows = (d.status || []).map(function (s) {
    return el('tr', {}, [el('td', { class: 'mono', text: s.code }), el('td', { class: 'mono', text: typeof s.value === 'string' ? s.value : JSON.stringify(s.value) })]);
  });
  var diag = el('textarea', { spellcheck: 'false', readonly: true, style: 'display:none;margin-top:8px' });
  var diagBtn = el('button', {
    class: 'small', text: 'Diagnostics (copy & paste to Claude)', onclick: function () {
      diagBtn.disabled = true;
      api('/devices/' + encodeURIComponent(d.id) + '/diagnostics').then(function (r) {
        diag.value = JSON.stringify(r);
        diag.style.display = 'block';
        diag.focus(); diag.select();
        if (navigator.clipboard) navigator.clipboard.writeText(diag.value).then(function () { toast('Copied — paste it into the chat'); }, function () { toast('Long-press the text box → Select all → Copy'); });
        else toast('Long-press the text box → Select all → Copy');
      }).catch(function (e) { toast(e.message, true); }).then(function () { diagBtn.disabled = false; });
    }
  });
  // Change recorder: polls the lamp and lists every data point that changes.
  var recLog = el('textarea', { spellcheck: 'false', readonly: true, style: 'display:none;margin-top:8px;min-height:180px' });
  var recTimer = null, recPrev = null, recLines = [], recStart = 0;
  function fmtVal(v) { var s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 160 ? s.slice(0, 160) + '…' : s; }
  function recPoll() {
    api('/devices/' + encodeURIComponent(d.id) + '/status').then(function (r) {
      var now = {}, ts = new Date(r.t).toLocaleTimeString();
      r.status.forEach(function (s) { now[s.code] = fmtVal(s.value); });
      if (!recPrev) {
        recLines.push('[' + ts + '] START ' + JSON.stringify(now));
      } else {
        Object.keys(now).forEach(function (k) {
          if (recPrev[k] !== now[k]) recLines.push('[' + ts + '] ' + k + ': ' + recPrev[k] + ' → ' + now[k]);
        });
        Object.keys(recPrev).forEach(function (k) { if (!(k in now)) recLines.push('[' + ts + '] ' + k + ' disappeared'); });
      }
      recPrev = now;
      recLog.value = recLines.join('\n');
      recLog.scrollTop = recLog.scrollHeight;
    }).catch(function (e) { recLines.push('error: ' + e.message); recLog.value = recLines.join('\n'); });
    if (Date.now() - recStart > 180000) recStop();
  }
  function recStop() {
    clearInterval(recTimer); recTimer = null; recBtn.textContent = '● Record changes';
    recLines.push('STOP'); recLog.value = recLines.join('\n');
  }
  var recBtn = el('button', {
    class: 'small', text: '● Record changes', onclick: function () {
      if (recTimer) return recStop();
      recPrev = null; recLines = []; recStart = Date.now();
      recLog.style.display = 'block'; recBtn.textContent = '■ Stop recording';
      recPoll(); recTimer = setInterval(recPoll, 2500);
    }
  });
  var recCopy = el('button', { class: 'small', text: 'Copy log', onclick: function () { recLog.focus(); recLog.select(); copy(recLog.value); } });
  kids.push(el('div', { class: 'btns', style: 'margin-top:12px' }, [diagBtn, recBtn, recCopy]));
  kids.push(diag);
  kids.push(recLog);
  var raw = el('textarea', { spellcheck: 'false', placeholder: '[{"code":"work_mode","value":"scene"}]' });
  kids.push(el('details', {}, [
    el('summary', { text: 'Data points & raw commands (' + (d.status || []).length + ')' }),
    el('table', {}, rows),
    el('p', { class: 'hint', text: 'Send raw Tuya DP commands (JSON array):' }),
    raw,
    el('div', { class: 'btns', style: 'margin-top:8px' }, [el('button', {
      class: 'small', text: 'Send', onclick: function () {
        var cmds;
        try { cmds = JSON.parse(raw.value); } catch (e) { return toast('Invalid JSON', true); }
        api('/devices/' + encodeURIComponent(d.id) + '/raw', { method: 'POST', body: { commands: cmds } })
          .then(function () { toast('Sent ✓'); }).catch(function (e) { toast(e.message, true); });
      }
    })])
  ]));
  return el('div', { class: 'device' }, kids);
}

function renderDevices(d) {
  var box = $('devices');
  box.innerHTML = '';
  if (d.tuyaError) { box.appendChild(el('p', { class: 'hint', text: 'Fix the Tuya connection first (see Setup).' })); return; }
  if (!d.devices.length) {
    box.appendChild(el('p', { class: 'hint', text: 'No devices found. Link your Tuya app account in the Tuya cloud project (Devices → Link App Account) and check that the data center matches.' }));
    return;
  }
  d.devices.forEach(function (dev) { box.appendChild(renderDevice(dev, d.config.kelvin)); });
  var sel = $('capDevice');
  sel.innerHTML = '';
  d.devices.filter(function (x) { return x.exposed; }).forEach(function (x) { sel.appendChild(el('option', { value: x.id, text: x.name })); });
}

function deviceName(id) {
  var d = (S.data.devices || []).filter(function (x) { return x.id === id; })[0];
  return d ? d.name : id;
}

function renderScenes(d) {
  var box = $('scenes');
  box.innerHTML = '';
  if (!d.config.kv) { box.appendChild(el('div', { class: 'err', text: 'Scene storage is not bound (KV binding STORE). See README → Troubleshooting.' })); return; }
  if (!d.scenes.length) { box.appendChild(el('p', { class: 'hint', text: 'No scenes yet.' })); return; }
  d.scenes.forEach(function (s) {
    box.appendChild(el('div', { class: 'scene' }, [
      el('div', {}, [el('div', { text: s.name, style: 'font-weight:600' }), el('div', { class: 'dmeta', text: deviceName(s.deviceId) + ' · ' + s.commands.length + ' DPs' })]),
      el('div', { class: 'btns' }, [
        el('button', { class: 'small', text: '▶ Play', onclick: function () {
          api('/scenes/' + s.id + '/play', { method: 'POST' }).then(function () { toast(s.name + ' ✓'); }).catch(function (e) { toast(e.message, true); });
        } }),
        el('button', { class: 'small', text: 'Edit', onclick: function () {
          S.editId = s.id; $('sceneName').value = s.name; $('capDevice').value = s.deviceId;
          $('sceneCmds').value = JSON.stringify(s.commands, null, 1); $('sceneName').scrollIntoView({ behavior: 'smooth', block: 'center' });
        } }),
        el('button', { class: 'small', text: 'Delete', onclick: function () {
          if (!confirm('Delete scene "' + s.name + '"?')) return;
          api('/scenes/' + s.id, { method: 'DELETE' }).then(function () { toast('Deleted'); load(); }).catch(function (e) { toast(e.message, true); });
        } })
      ])
    ]));
  });
}

function sceneCommands() {
  try { var c = JSON.parse($('sceneCmds').value); if (!Array.isArray(c)) throw 0; return c; }
  catch (e) { toast('Commands must be a JSON array', true); return null; }
}

$('capBtn').addEventListener('click', function () {
  var id = $('capDevice').value;
  if (!id) return toast('No device selected', true);
  api('/devices/' + encodeURIComponent(id) + '/capture').then(function (r) {
    $('sceneCmds').value = JSON.stringify(r.commands, null, 1);
    toast('Captured ' + r.commands.length + ' data points');
  }).catch(function (e) { toast(e.message, true); });
});
$('testBtn').addEventListener('click', function () {
  var cmds = sceneCommands(), id = $('capDevice').value;
  if (!cmds || !id) return;
  api('/devices/' + encodeURIComponent(id) + '/raw', { method: 'POST', body: { commands: cmds } })
    .then(function () { toast('Sent ✓'); }).catch(function (e) { toast(e.message, true); });
});
$('saveBtn').addEventListener('click', function () {
  var cmds = sceneCommands();
  if (!cmds) return;
  api('/scenes', { method: 'POST', body: { id: S.editId, name: $('sceneName').value, deviceId: $('capDevice').value, commands: cmds } })
    .then(function (r) { toast('Saved "' + r.scene.name + '" — now say “Hey Google, sync my devices”'); S.editId = null; $('sceneName').value = ''; $('sceneCmds').value = ''; load(); })
    .catch(function (e) { toast(e.message, true); });
});
$('clearBtn').addEventListener('click', function () { S.editId = null; $('sceneName').value = ''; $('sceneCmds').value = ''; });
$('reload').addEventListener('click', function () { load(true); });

function load(fresh) {
  $('reload').disabled = true;
  return api('/overview' + (fresh ? '?fresh=1' : '')).then(function (d) {
    S.data = d; renderSetup(d); renderDevices(d); renderScenes(d);
  }).catch(function (e) {
    $('setup').innerHTML = ''; $('setup').appendChild(el('div', { class: 'err', text: e.message }));
  }).then(function () { $('reload').disabled = false; });
}
load();
</script>
</body>
</html>`;
