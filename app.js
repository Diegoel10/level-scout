/* Level Scout - screens, camera, recording */
(function () {
  'use strict';
  const VERSION = '1.0';
  const L = window.Logic, $ = id => document.getElementById(id), FT = L.FT;
  const CHUNK_MS = 3000, PIECE_MS = 60000, VIDEO_BPS = 5000000;
  const S = { mode: 'walk', sound: false, tiles: true, turn: 0, spots: [], stream: null, fix: null, on: false, saving: false, why: '', compass: new L.Compass(), track: null, rec: null };
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids); return e; };
  const wait = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- words and numbers ---------- */
  const feet = m => { const f = m / FT; return f < 1000 ? Math.round(f) + ' ft' : (f / 5280).toFixed(2) + ' miles'; };
  const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), z = n => String(n).padStart(2, '0'); return (h ? h + ':' + z(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + z(s % 60); };
  const size = b => b < 1e9 ? Math.max(1, Math.round(b / 1e6)) + ' MB' : (b / 1e9).toFixed(1) + ' GB';
  const nice = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  /* ---------- screens and pop-ups ---------- */
  let leave = null;
  function go(name) {
    if (leave) { leave(); leave = null; }
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('show', s.id === 'scr-' + name));
    if (name === 'main') { idle(); setTimeout(() => map && map.invalidateSize(), 60); }
    if (name === 'list') showList();
    if (name === 'detail') showDetail();
  }
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));

  function ask(body, buttons) {                                            // returns the value of the tapped button
    return new Promise(ok => {
      const d = $('dlg'); let val = null;
      $('dlg-body').replaceChildren(...[].concat(body));
      $('dlg-btns').replaceChildren(...buttons.map(([text, value, cls]) => el('button', { textContent: text, className: cls || '', onclick: () => { val = value; d.close(); } })));
      d.onclose = () => ok(val); d.showModal();
    });
  }
  const say = (title, text) => ask([el('h2', { textContent: title }), el('p', { textContent: text })], [['OK', true, 'big go']]);

  let bannerFor = '';
  function banner(text, bad, key) {
    const b = $('banner'); bannerFor = text ? key || text : ''; b.hidden = !text; b.textContent = text || ''; b.classList.toggle('bad', !!bad);
  }
  const unbanner = key => { if (bannerFor === key) banner(''); };

  /* ---------- beeps ---------- */
  let ac;
  function audioOn() {
    try { if (navigator.audioSession) navigator.audioSession.type = S.sound ? 'play-and-record' : 'playback'; } catch (e) {}  // beep even with the silent switch on
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state !== 'running') ac.resume().catch(() => {});
  }
  const TUNES = { start: [[660, 0], [990, .18]], stop: [[880, 0], [440, .22]], problem: [[1200, 0], [700, .18], [1200, .36], [700, .54]], tick: [[600, 0]], pause: [[520, 0], [520, .25]], photo: [[1500, 0]] };
  function beep(kind) {
    window.__beeps = (window.__beeps || []).concat(kind).slice(-50);
    if (!ac) return;
    if (ac.state !== 'running') ac.resume().catch(() => {});
    for (const [f, at] of TUNES[kind]) {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at + .02;
      o.type = 'square'; o.frequency.value = f; o.connect(g).connect(ac.destination);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(kind === 'photo' ? .15 : .5, t + .01); g.gain.setValueAtTime(kind === 'photo' ? .15 : .5, t + .12); g.gain.linearRampToValueAtTime(0, t + .15);
      o.start(t); o.stop(t + .17);
    }
  }
  const lastProblem = {};
  function problem(key, text) {                                           // same problem beeps at most every 20 seconds
    banner(text, true, key);
    if (Date.now() - (lastProblem[key] || 0) > 20000) { lastProblem[key] = Date.now(); beep('problem'); }
  }

  /* ---------- permissions ---------- */
  const FIX = {
    camera: ['Camera is blocked', ['Open the iPhone Settings app.', 'Tap Apps, then Safari.', 'Scroll down and tap Camera. Pick Ask or Allow.', 'Close Level Scout all the way (swipe it up and away). Open it again.']],
    location: ['Location is blocked', ['Open the iPhone Settings app.', 'Tap Privacy & Security, then Location Services. Turn it on.', 'Scroll down and tap Safari Websites. Pick While Using the App. Turn on Precise Location.', 'Tap back. If you see System Services at the bottom, tap it. Turn on In-App Web Browsing.', 'Close Level Scout all the way (swipe it up and away). Open it again.']],
    motion: ['Compass is blocked', ['Close Level Scout all the way (swipe it up and away).', 'Open it again and tap Start.', 'When it asks for Motion and Orientation, tap Allow.']]
  };
  const fixList = k => [el('b', { textContent: FIX[k][0] }), el('ol', {}, ...FIX[k][1].map(t => el('li', { textContent: t })))];
  const mark = (id, good) => { $('ask-' + id).querySelector('b').textContent = good ? '✅' : '❌'; };

  async function openCamera() {
    if (S.stream) S.stream.getTracks().forEach(t => t.stop());
    S.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
    const t = S.stream.getVideoTracks()[0];
    t.onended = () => cameraLost(t); t.onmute = () => setTimeout(() => t.muted && cameraLost(t), 1500);
    $('video').srcObject = S.stream; await $('video').play().catch(() => {});
  }
  function cameraLost(t) {
    if (!S.stream || t !== S.stream.getVideoTracks()[0]) return;
    if (S.on) stop('The camera was taken away (maybe a phone call).', true);
  }
  const cameraDead = () => { const t = S.stream && S.stream.getVideoTracks()[0]; return !t || t.readyState !== 'live' || t.muted; };

  function watchLocation() {
    return new Promise((ok, no) => {
      if (!navigator.geolocation) return no(new Error('none'));
      navigator.geolocation.watchPosition(p => { onFix(p); ok(); }, e => { if (e.code === 1) no(e); else if (e.code !== 3) ok(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
      setTimeout(ok, 35000);                                               // slow GPS is fine, we keep listening
    });
  }

  $('btn-start').onclick = async () => {
    audioOn();
    const b = $('btn-start'), bad = []; b.disabled = true; $('fix').hidden = true;
    // The compass question must come first: iPhone only allows it right after a tap.
    let motion = true;
    try { if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) motion = await DeviceOrientationEvent.requestPermission() === 'granted'; } catch (e) { motion = false; }
    mark('motion', motion);
    if (motion) { addEventListener('deviceorientation', onTurn); if ('ondeviceorientationabsolute' in window) addEventListener('deviceorientationabsolute', onTurn); }
    try { await openCamera(); mark('camera', true); } catch (e) { bad.push('camera'); mark('camera', false); }
    try { await watchLocation(); mark('location', true); } catch (e) { bad.push('location'); mark('location', false); }
    b.disabled = false;
    if (bad.length) { b.textContent = 'Try again'; $('fix').replaceChildren(...bad.concat(motion ? [] : 'motion').flatMap(fixList)); $('fix').hidden = false; return; }
    if (!motion) await ask([el('h2', { textContent: 'No compass' }), ...fixList('motion'), el('p', { textContent: 'You can still record. I will use your travel direction instead.' })], [['OK', 1, 'big go']]);
    makeMap(); go('main'); if (!S.loop) S.loop = setInterval(tick, 250);
    if (S.rescued) { const n = S.rescued; S.rescued = 0; say('Saved!', n + ' recording was cut off last time. Everything up to that moment was saved.'); }
  };

  /* ---------- sensors ---------- */
  function onTurn(e) {
    if (e.type === 'deviceorientationabsolute' && e.webkitCompassHeading != null) return;
    S.compass.update(e, Date.now());
  }
  function onFix(p) {
    const c = p.coords, now = Date.now(), ok = v => typeof v === 'number' && !isNaN(v) && v >= 0 ? v : null;
    if (now - p.timestamp > 10000) return;                                 // old spot from before
    const f = { t: Math.min(now, p.timestamp), at: now, lat: c.latitude, lon: c.longitude, acc: c.accuracy, spd: ok(c.speed), hdg: ok(c.heading) };
    if (!S.fix) S.compass.decl = L.declination(f.lat, f.lon);
    S.fix = f;
    if (S.track) { const d = S.track.total; S.track.add(f); if (S.on && !S.saving) S.track.total = d; }   // don't count distance inside private spots
    if (S.on) check(now);
    if (S.on && S.saving && S.track.fix === f) addLine(f);
    drawMe();
  }
  function aim(now) {
    const t = S.track || idleTrack; if (!S.track && S.fix && idleTrack.fix !== S.fix) idleTrack.add(S.fix);
    return t.camera(S.compass, now);
  }
  let idleTrack = new L.Tracker('walk');

  /* ---------- live map ---------- */
  let map, me, line, tiles, follow = true;
  const TILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', CREDIT = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  function addTiles(m) {
    if (!S.tiles) return null;
    const t = window.L.tileLayer(TILE, { maxZoom: 19, attribution: CREDIT }).addTo(m);
    t.on('tileerror', () => { if (m === map) $('nomap').hidden = false; }); t.on('tileload', () => { if (m === map) $('nomap').hidden = true; });
    return t;
  }
  function makeMap() {
    if (map) return;
    try {
      const F = window.L;
      map = F.map('map', { zoomControl: false }).setView([26.25, -80.18], 11); map.attributionControl.setPrefix(false);
      tiles = addTiles(map); $('nomap').hidden = !!tiles;
      line = F.polyline([], { color: '#2f7bf6', weight: 6 }).addTo(map);
      map.on('dragstart', () => follow = false);
      new ResizeObserver(() => map.invalidateSize()).observe($('map'));
    } catch (e) { map = null; $('nomap').hidden = false; }
  }
  $('btn-center').onclick = () => { follow = true; drawMe(); };
  function drawMe() {
    if (!map || !S.fix) return;
    const at = [S.fix.lat, S.fix.lon];
    if (!me) {
      const html = '<svg viewBox="0 0 64 64"><path d="M32 1 46 24a17 17 0 0 0-28 0z" fill="#e5322d" stroke="#fff" stroke-width="2"/><circle cx="32" cy="34" r="11" fill="#2f7bf6" stroke="#fff" stroke-width="4"/></svg>';
      me = window.L.marker(at, { interactive: false, icon: window.L.divIcon({ className: 'me', html, iconSize: [64, 64], iconAnchor: [32, 34] }) }).addTo(map);
      map.setView(at, 18);
    }
    me.setLatLng(at); if (follow && $('scr-main').classList.contains('show')) map.panTo(at, { animate: false });
  }
  let lineParts = [], lineT = 0;
  function addLine(f) {
    if (f.t - lineT > 5000 || !lineParts.length) lineParts.push([]);
    lineT = f.t; lineParts[lineParts.length - 1].push([f.lat, f.lon]); if (line) line.setLatLngs(lineParts);
  }

  /* ---------- keep the screen awake ---------- */
  let lock;
  async function awake() {
    try { lock = await navigator.wakeLock.request('screen'); unbanner('awake'); }
    catch (e) { if (S.on && !document.hidden) banner('Screen may turn off. iPhone Settings > Display & Brightness > Auto-Lock > Never.', true, 'awake'); setTimeout(() => unbanner('awake'), 9000); }
  }

  /* ---------- pictures ---------- */
  const sharpC = document.createElement('canvas'); sharpC.width = 400; sharpC.height = 300;
  const sharpG = sharpC.getContext('2d', { willReadFrequently: true });
  function sharpness(v) {                                                  // blurry pictures have weak edges
    const w = v.videoWidth, h = v.videoHeight; sharpG.drawImage(v, (w - 400) / 2, (h - 300) / 2, 400, 300, 0, 0, 400, 300);
    const d = sharpG.getImageData(0, 0, 400, 300).data; let sum = 0;
    for (let y = 1; y < 299; y += 2) for (let x = 1; x < 399; x += 2) { const i = (y * 400 + x) * 4 + 1, e = 4 * d[i] - d[i - 4] - d[i + 4] - d[i - 1600] - d[i + 1600]; sum += e * e; }
    return sum;
  }
  const toJpg = (c, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('no picture')), 'image/jpeg', q));
  const phoneTurn = v => L.frameTurn(v.videoWidth, v.videoHeight, innerWidth > innerHeight, S.compass.angle);
  let busy = false, wantPhoto = false;
  async function snap(why) {
    if (busy) { if (why === 'photo') wantPhoto = true; return; }
    const v = $('video'), rec = S.rec; if (!v.videoWidth || v.readyState < 2) return;
    busy = true;
    try {
      S.track.shot(Date.now());
      // Look at a few frames and keep the sharpest one.
      const best = document.createElement('canvas'), g = best.getContext('2d'); best.width = v.videoWidth; best.height = v.videoHeight;
      let top = -1, info = null, turn = 0;
      for (let i = 0; i < (S.mode === 'car' ? 3 : 4); i++) {
        if (i) await wait(80);
        if (!S.saving || S.rec !== rec) return;
        if (v.videoWidth !== best.width) break;                            // phone just turned
        const s = sharpness(v), now = Date.now(); if (s <= top) continue;
        top = s; g.drawImage(v, 0, 0);
        turn = (phoneTurn(v).still + S.turn) % 360;
        const c = aim(now), w = S.track.where(now);
        info = { t: now, lat: w.lat, lon: w.lon, acc: S.fix.acc, spd: S.fix.spd, trv: S.track.course, cam: c.deg, src: c.src, tilt: S.compass.tilt };
      }
      if (!info) return;
      const side = turn % 180 !== 0; let out = best;
      if (turn) {
        out = document.createElement('canvas'); out.width = side ? best.height : best.width; out.height = side ? best.width : best.height;
        const o = out.getContext('2d'); o.translate(out.width / 2, out.height / 2); o.rotate(turn * Math.PI / 180); o.drawImage(best, -best.width / 2, -best.height / 2);
      }
      const th = document.createElement('canvas'), k = 240 / Math.min(out.width, out.height); th.width = out.width * k; th.height = out.height * k; th.getContext('2d').drawImage(out, 0, 0, th.width, th.height);
      const [blob, thumb] = [await toJpg(out, .85), await toJpg(th, .7)], w = out.width, h = out.height; best.width = out.width = th.width = 0;
      if (!S.saving || S.rec !== rec) return;                              // just entered a private spot
      const n = rec.stills + 1, id = rec.id + '-' + String(n).padStart(5, '0');
      await DB.put(['stills', Object.assign({ id, rec: rec.id, n, mode: rec.mode, why, w, h, thumb, tags: [] }, info)], ['pics', { id, rec: rec.id, blob }]);
      rec.stills = n; rec.bytes += blob.size + thumb.size;
      $('chip-num').textContent = '🖼 ' + n;
      if (why === 'photo') { beep('photo'); const f = $('flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
    } catch (e) { saveFailed(e); }
    finally { busy = false; if (wantPhoto) { wantPhoto = false; if (S.saving) snap('photo'); } }
  }
  $('btn-photo').onclick = () => { if (S.saving) snap('photo'); else beep('pause'); };

  /* ---------- video ---------- */
  const mime = () => window.MediaRecorder && ['video/mp4', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  let vr = null;
  function videoStart() {
    if (vr || !S.saving) return;
    try {
      const type = mime(), tr = [S.stream.getVideoTracks()[0]].concat(S.mic ? S.mic.getAudioTracks() : []);
      const m = new MediaRecorder(new MediaStream(tr), { mimeType: type, videoBitsPerSecond: VIDEO_BPS }), rec = S.rec, now = Date.now();
      const my = vr = { m, n: 0, seg: { id: rec.id + '-v' + now, rec: rec.id, start: now, end: null, mime: type }, writes: DB.put(['segs', { id: rec.id + '-v' + now, rec: rec.id, start: now, end: null, mime: type }]).catch(saveFailed) };
      my.done = new Promise(ok => m.onstop = ok);
      m.ondataavailable = e => {
        if (!e.data || !e.data.size) return;
        const i = my.n++; rec.bytes += e.data.size;
        my.writes = Promise.all([my.writes, DB.put(['chunks', { rec: rec.id, seg: my.seg.id, i, blob: e.data }]).catch(saveFailed)]);
      };
      m.onerror = () => { if (vr === my) { vr = null; problem('video', 'Video stopped. Pictures and location still saving.'); } };
      m.start(CHUNK_MS);
    } catch (e) { vr = null; problem('video', 'Video is not working. Pictures and location still saving.'); S.noVideo = true; }
  }
  async function videoStop() {
    const my = vr; if (!my) return; vr = null; my.seg.end = Date.now();
    try { if (my.m.state !== 'inactive') my.m.stop(); } catch (e) {}
    await Promise.race([my.done, wait(3000)]); await my.writes;
    await DB.put(['segs', my.seg]).catch(saveFailed);
  }
  let turnTimer;
  $('video').addEventListener('resize', () => { fitPreview(); if (vr) { clearTimeout(turnTimer); turnTimer = setTimeout(() => { if (vr) { videoStop(); videoStart(); } }, 400); } });  // phone was turned: start a new video piece
  new ResizeObserver(fitPreview).observe($('cam'));
  function fitPreview() {
    const v = $('video'), b = $('cam'); if (!v.videoWidth || !b.clientHeight) return;
    const t = (phoneTurn(v).view + S.turn) % 360, side = t % 180 !== 0;
    v.style.transform = `translate(-50%,-50%) rotate(${t}deg)`;
    v.style.width = side ? b.clientHeight + 'px' : ''; v.style.height = side ? b.clientWidth + 'px' : '';
  }

  /* ---------- recording ---------- */
  function idle() { document.body.classList.toggle('recording', S.on); $('idle').hidden = S.on; $('live').hidden = !S.on; $('chip-num').hidden = !S.on; $('btn-spots').classList.toggle('hint', !S.spots.length); }
  document.querySelectorAll('#modes button').forEach(b => b.onclick = () => { S.mode = b.dataset.mode; showMode(); DB.put(['kv', S.mode, 'mode']); });
  const showMode = () => document.querySelectorAll('#modes button').forEach(b => { const on = b.dataset.mode === S.mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });

  async function room() {
    try { const e = await navigator.storage.estimate(); return Math.max(0, e.quota - e.usage); } catch (e) { return null; }
  }

  $('btn-rec').onclick = async () => {
    audioOn();
    const M = L.MODES[S.mode], left = await room(), li = t => el('li', { textContent: t });
    if (left != null && left < 150e6) return say('Phone is full', 'Delete some old recordings first.');
    const body = [];
    if (S.mode === 'car') body.push(el('h2', { textContent: '🚗 Passengers only' }), el('p', { textContent: 'The driver must never use this.' }));
    else body.push(el('h2', { textContent: M.icon + ' ' + M.name }));
    body.push(el('p', {}, el('b', { textContent: 'Try not to film:' })), el('ul', {}, li('Faces'), li('License plates'), li('House numbers')));
    body.push(el('p', { textContent: 'Keep this app open. If you lock the phone or leave the app, recording stops.' }));
    if (left != null && left < 2e9) body.push(el('p', { className: 'note low', textContent: 'Low space: about ' + size(left) + ' left.' }));
    if (!S.spots.length) body.push(el('p', { className: 'note', textContent: 'No private spots yet. Do you want to mark home first?' }));
    const btns = [[S.mode === 'car' ? 'I am a passenger. Go!' : 'Go!', 'go', 'big go']];
    if (!S.spots.length) btns.push(['Mark a private spot', 'spots']);
    btns.push(['Back', null]);
    const a = await ask(body, btns);
    if (a === 'spots') return showSpots();
    if (a === 'go') begin();
  };

  async function begin() {
    if (S.on) return;
    audioOn();
    try { if (cameraDead()) await openCamera(); } catch (e) { beep('problem'); return say('No camera', 'Close the app all the way and open it again.'); }
    S.mic = null;
    if (S.sound) { try { S.mic = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { banner('No microphone. Recording without sound.', false); } }
    S.on = true; S.saving = false; S.why = ''; S.noVideo = false; S.lowSaid = false; banner(''); idle(); awake();
    $('st-time').textContent = '0:00'; $('st-dist').textContent = '0 ft'; $('chip-num').textContent = '🖼 0';
    lineParts = []; if (line) line.setLatLngs([]); follow = true;
    S.track = new L.Tracker(S.mode); if (S.fix) S.track.add(S.fix);
    S.rec = null;
    for (let i = L.MODES[S.mode].countdown; i > 0 && S.on; i--) { $('count').hidden = false; $('count').textContent = i; beep('tick'); await wait(1000); }
    $('count').hidden = true; if (!S.on) return;
    const now = Date.now();
    S.rec = { id: 'r' + now, name: L.MODES[S.mode].name + ' ' + nice(now), mode: S.mode, startedAt: now, endedAt: now, status: 'recording', dist: 0, stills: 0, bytes: 0, tags: [] };
    try { await DB.put(['recs', S.rec]); } catch (e) { return saveFailed(e); }
    if (S.on) check(now);
  }

  // Decide if it is OK to save right now.
  function check(now) {
    if (!S.on || !S.rec) return;
    const f = S.fix; let why = '';
    if (!f || (f.t < S.rec.startedAt - 5000 && now - f.at > 5000)) why = 'gps';
    else if (S.spots.length && now - f.at > 10000) why = 'gps';
    else {
      const m = (f.spd || 0) * 3 + f.acc + (S.saving ? 0 : 15);
      if (L.inPrivate(S.spots, f, m)) why = 'private';
    }
    if (why === S.why && S.saving === !why) return;
    const was = S.saving; S.why = why; S.saving = !why;
    $('stats').classList.toggle('paused', !S.saving);
    if (S.saving) {
      unbanner('wait'); unbanner('gps'); S.track.resume(); S.track.add(f); beep('start'); if (!S.noVideo) videoStart();
    } else {
      if (was) videoStop();
      if (why === 'private') { banner('Private spot. Not saving. I start again when you leave.', false, 'wait'); if (was || !S.said) beep('pause'); }
      else if (was) problem('gps', 'Lost your location. Not saving until it comes back.');
      else banner('Finding your location. Go where you can see the sky.', false, 'wait');
      S.said = true;
    }
  }

  let lastPoint = 0, lastKeep = 0;
  function tick() {
    const now = Date.now(), c = S.fix ? aim(now) : { deg: S.compass.heading(now), src: 'compass' };
    const dir = $('chip-dir');
    dir.textContent = '🧭 ' + (c.deg == null ? '--' : L.dirName(c.deg) + ' ' + Math.round(c.deg) % 360 + '°' + (c.src === 'travel' ? ' (travel)' : ''));
    dir.classList.toggle('bad', c.deg == null);
    const gps = $('chip-gps'), old = !S.fix || now - S.fix.at > 10000;
    gps.textContent = '📍 ' + (old ? 'waiting' : S.fix.acc <= 15 ? 'good' : S.fix.acc <= 40 ? 'OK' : 'weak'); gps.classList.toggle('bad', old || S.fix.acc > 40);
    if (me) { const s = me.getElement() && me.getElement().firstElementChild; if (s) { s.style.transformOrigin = '32px 34px'; s.style.transform = `rotate(${c.deg || 0}deg)`; s.firstElementChild.style.display = c.deg == null ? 'none' : ''; } }
    if (!S.on || !S.rec) return;
    check(now);
    const r = S.rec; $('st-time').textContent = clock(now - r.startedAt);
    if (!S.saving) return;
    r.dist = S.track.live(now); $('st-dist').textContent = feet(r.dist);
    if (now - S.fix.at > 10000) problem('gps', 'Lost your location. Video is still saving.'); else unbanner('gps');
    if (now - lastPoint >= 980) {
      lastPoint = now; r.endedAt = now;
      const w = now - S.fix.at > 10000 ? null : S.track.where(now);
      if (w) DB.put(['points', { rec: r.id, t: now, lat: w.lat, lon: w.lon, acc: S.fix.acc, spd: S.fix.spd, trv: S.track.course, cam: c.deg, src: c.src }]).catch(saveFailed);
    }
    const due = !busy && S.track.due(now); if (due) snap(due);
    if (vr && now - vr.seg.start > PIECE_MS) { videoStop(); videoStart(); }
    if (now - lastKeep > 5000) {
      lastKeep = now; DB.put(['recs', r]).catch(saveFailed);
      room().then(b => { if (b != null && b < 500e6 && !S.lowSaid && S.on) { S.lowSaid = true; problem('space', 'Almost out of space: about ' + size(b) + ' left.'); } });
    }
  }
  function saveFailed(e) {
    console.error(e); if (!S.on) return;
    stop(e && e.name === 'QuotaExceededError' ? 'The phone is full.' : 'The phone could not save.', true);
  }

  async function stop(reason, bad) {
    if (!S.on) return;
    const r = S.rec; S.on = S.saving = false; $('count').hidden = true; banner('');
    if (r) {
      r.status = 'done'; r.reason = reason || ''; if (S.track) r.dist = S.track.live(Date.now());
      const save = DB.put(['recs', r]).catch(() => {});                    // first, in case iOS freezes us
      await videoStop(); await save; await DB.put(['recs', r]).catch(() => {});
    }
    beep(bad ? 'problem' : 'stop');
    if (S.mic) { S.mic.getTracks().forEach(t => t.stop()); S.mic = null; }
    if (lock) { lock.release().catch(() => {}); lock = null; }
    S.track = null; S.rec = null; S.said = false; idle();
    if (r && !r.stills && !r.dist) { await DB.deleteRec(r.id); if (!bad) banner('Nothing was saved.', false); }
    if (reason) say('Recording stopped', reason + ' Everything before that is saved.');
    else if (r && r.stills) { banner('Saved! Look in My recordings.', false, 'saved'); setTimeout(() => unbanner('saved'), 5000); }
  }

  // Hold to stop
  let holdT; const sb = $('btn-stop');
  const letGo = () => { clearTimeout(holdT); $('hold').classList.remove('on'); };
  sb.addEventListener('pointerdown', e => { e.preventDefault(); $('hold').classList.add('on'); clearTimeout(holdT); holdT = setTimeout(() => { letGo(); stop(); }, 1200); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(k => sb.addEventListener(k, letGo));
  sb.addEventListener('contextmenu', e => e.preventDefault());

  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { if (S.on) stop('You left the app or locked the phone.', true); return; }
    if (!S.loop) return;
    if (ac && ac.state !== 'running') ac.resume().catch(() => {});
    await wait(700);
    if (cameraDead()) { try { await openCamera(); } catch (e) { banner('Camera is off. Close the app all the way and open it again.', true); } } else $('video').play().catch(() => {});
  });
  document.addEventListener('gesturestart', e => { if (!e.target.closest('.leaflet-container')) e.preventDefault(); });

  /* ---------- my recordings ---------- */
  let cur = null;
  async function showList() {
    const recs = (await DB.all('recs')).sort((a, b) => b.startedAt - a.startedAt), left = await room(), sp = $('space');
    sp.textContent = left == null ? 'Your phone will not say how much space is left.' : `About ${size(left)} left for this app. That is about ${left / 40e6 > 120 ? Math.round(left / 40e6 / 60) + ' hours' : Math.round(left / 40e6) + ' minutes'} of video.` + (left < 2e9 ? ' Low! Delete old recordings.' : '');
    sp.classList.toggle('low', left != null && left < 2e9);
    $('recs').replaceChildren(...(recs.length ? recs.map(r => {
      const open = el('button', { textContent: 'Open', className: 'go', onclick: () => { cur = r.id; go('detail'); } }), del = el('button', { textContent: 'Delete', className: 'danger', onclick: async () => { if (await remove(r)) showList(); } });
      return el('div', { className: 'item' }, el('h3', { textContent: r.name }), el('p', { textContent: info(r) }), el('div', { className: 'two' }, open, del));
    }) : [el('p', { className: 'lead', textContent: 'Nothing here yet. Go back and tap Record.' })]));
  }
  const info = r => `${L.MODES[r.mode].icon} ${L.MODES[r.mode].name} · ${nice(r.startedAt)} · ${clock(r.endedAt - r.startedAt)} · ${feet(r.dist)} · ${r.stills} pictures · ${size(r.bytes)}`;
  async function remove(r) {
    if (!await ask([el('h2', { textContent: 'Delete this?' }), el('p', { textContent: r.name + '. You cannot get it back.' })], [['Delete it', true, 'big rec'], ['Keep it', false]])) return false;
    await DB.deleteRec(r.id); return true;
  }

  async function showDetail() {
    const r = await DB.get('recs', cur); if (!r) return go('list');
    $('d-name').textContent = r.name; $('d-info').textContent = info(r);
    const st = (await DB.by('stills', 'rec', r.id)).sort((a, b) => a.n - b.n), urls = [];
    $('d-send').disabled = !st.length;
    $('d-thumbs').replaceChildren(...st.map(s => {
      const u = URL.createObjectURL(s.thumb); urls.push(u);
      return el('button', { onclick: () => big(r, s) }, el('img', { src: u, alt: 'Picture ' + s.n, loading: 'lazy' }), el('span', { textContent: s.n + ' - ' + L.dirName(s.cam) }));
    }));
    leave = () => urls.forEach(u => URL.revokeObjectURL(u));
    $('d-del').onclick = async () => { if (await remove(r)) go('list'); };
    $('d-rename').onclick = async () => {
      const i = el('input', { value: r.name, maxLength: 60 });
      if (await ask([el('h2', { textContent: 'New name' }), i], [['Save', true, 'big go'], ['Back', false]]) && i.value.trim()) { r.name = i.value.trim(); await DB.put(['recs', r]); go('detail'); }
    };
    $('d-send').onclick = () => prep(r, true); $('d-video').onclick = () => prep(r, false);
  }
  async function big(r, s) {
    const p = await DB.get('pics', s.id); if (!p) return; const u = URL.createObjectURL(p.blob);
    const a = await ask([el('h2', { textContent: s.n + ' - ' + L.dirName(s.cam) }), el('img', { src: u, alt: '' })], [['OK', false, 'go'], ['Delete this picture', true, 'danger']]);
    URL.revokeObjectURL(u);
    if (a) { await DB.del(['stills', s.id], ['pics', s.id]); r.bytes -= p.blob.size; r.stills--; await DB.put(['recs', r]); go('detail'); }
  }

  /* ---------- send ---------- */
  let job = 0;
  async function prep(r, claude) {
    go('send'); const my = ++job; leave = () => { job++; };
    $('s-title').textContent = claude ? 'Send to Claude' : 'Save video'; $('s-parts').replaceChildren(); $('s-msg').textContent = 'Getting ready. Keep the app open.';
    const bar = $('s-prog'); bar.hidden = false; bar.value = 0;
    try {
      const parts = claude ? await Export.build(r, { tiles: S.tiles }, v => { if (my === job) bar.value = v; }) : await Export.videos(r);
      if (my !== job) return;
      bar.hidden = true;
      if (!parts.length) { $('s-msg').textContent = claude ? 'There are no pictures to send.' : 'There is no video in this recording.'; return; }
      $('s-msg').textContent = claude ? (parts.length > 1 ? 'Send one part at a time, in order. Put 2 parts in each Claude chat at most.' : 'Ready! Tap the button. Then pick Claude.') : 'Ready! Tap a button. Then tap Save Video.';
      $('s-parts').replaceChildren(...parts.map((p, i) => {
        const mb = size(p.files.reduce((a, f) => a + f.size, 0)), many = parts.length > 1, box = el('div', { className: 'item' });
        const b = el('button', { className: 'big go', textContent: claude ? (many ? `Send part ${i + 1} of ${parts.length}` : 'Send to Claude') : p.from === p.to ? 'Save video ' + p.from : `Save videos ${p.from} to ${p.to}` });
        b.onclick = async () => { if (await share(p.files)) b.textContent = '✅ ' + b.textContent.replace('✅ ', ''); };
        box.append(b, el('p', { textContent: claude ? `Pictures ${p.from} to ${p.to} · ${p.files.length} files · ${mb}` : mb }));
        if (claude) box.append(el('p', { textContent: 'Claude not in the share menu? Send these two one after the other:' }), el('div', { className: 'two' },
          el('button', { textContent: 'Just the pictures', onclick: () => share(p.files.filter(f => f.type === 'image/jpeg')) }), el('button', { textContent: 'Just location', onclick: () => share(p.files.filter(f => f.type !== 'image/jpeg')) })));
        return box;
      }));
    } catch (e) { console.error(e); if (my === job) { bar.hidden = true; $('s-msg').textContent = 'That did not work. Close the app, open it again, and try once more. Your recording is safe.'; } }
  }
  async function share(files) {
    try {
      if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files }); return true; }
      for (const f of files) { const u = URL.createObjectURL(f); el('a', { href: u, download: f.name }).click(); setTimeout(() => URL.revokeObjectURL(u), 60000); await wait(300); }
      return true;
    } catch (e) { if (e.name !== 'AbortError') say('Could not share', 'Try the smaller buttons under it.'); return false; }
  }

  /* ---------- private spots ---------- */
  let sm, smLayer;
  $('btn-spots').onclick = () => showSpots();
  async function showSpots() {
    go('spots');
    if (!sm) { try { sm = window.L.map('spmap', { zoomControl: false }); sm.attributionControl.setPrefix(false); sm.setView(S.fix ? [S.fix.lat, S.fix.lon] : [26.25, -80.18], S.fix ? 16 : 11); addTiles(sm); smLayer = window.L.layerGroup().addTo(sm); } catch (e) { sm = null; $('sp-map').disabled = true; } }
    if (sm) { sm.invalidateSize(); if (S.fix) sm.setView([S.fix.lat, S.fix.lon], 16); }
    drawSpots();
  }
  function drawSpots() {
    if (smLayer) { smLayer.clearLayers(); S.spots.forEach(s => window.L.circle([s.lat, s.lon], { radius: L.PRIVATE_M, color: '#c11', weight: 3 }).addTo(smLayer)); }
    $('spots').replaceChildren(...S.spots.map(s => el('div', { className: 'item' }, el('h3', { textContent: '🏠 ' + s.name }), el('div', { className: 'two' },
      el('button', { textContent: 'Show', onclick: () => sm && sm.setView([s.lat, s.lon], 16) }),
      el('button', { textContent: 'Remove', className: 'danger', onclick: async () => { if (await ask([el('h2', { textContent: 'Remove ' + s.name + '?' }), el('p', { textContent: 'The app will be able to record there again.' })], [['Remove', true, 'big rec'], ['Keep it', false]])) { await DB.del(['spots', s.id]); S.spots = await DB.all('spots'); drawSpots(); } } })))));
  }
  async function addSpot(p) {
    const i = el('input', { value: S.spots.length ? 'Private spot ' + (S.spots.length + 1) : 'Home', maxLength: 30 });
    if (!await ask([el('h2', { textContent: 'Name this spot' }), i], [['Save', true, 'big go'], ['Back', false]])) return;
    const s = { id: 's' + Date.now(), name: i.value.trim() || 'Private spot', lat: p.lat, lon: p.lon };
    await DB.put(['spots', s]); S.spots = await DB.all('spots'); drawSpots();
    // Old recordings that already have this place in them?
    const inside = x => L.dist(s, x) < L.PRIVATE_M, hits = [];
    for (const r of await DB.all('recs')) { const pts = (await DB.by('points', 'rec', r.id)).filter(inside), st = (await DB.by('stills', 'rec', r.id)).filter(inside); if (pts.length || st.length) hits.push([r, pts, st]); }
    if (!hits.length) return;
    const n = hits.reduce((a, h) => a + h[2].length, 0);
    if (!await ask([el('h2', { textContent: 'Clean old recordings?' }), el('p', { textContent: `${hits.length} old recording(s) were made here, with ${n} pictures. Delete just those parts? They will never be sent either way.` })], [['Delete those parts', true, 'big go'], ['Keep them', false]])) return;
    for (const [r, pts, st] of hits) {
      const ids = new Set(st.map(x => x.id)); for (const k of ['stills', 'pics']) await DB.wipe(k, 'rec', r.id, x => ids.has(x.id));
      for (const g of await DB.by('segs', 'rec', r.id)) if (pts.concat(st).some(x => x.t >= g.start - 1500 && x.t <= (g.end || Infinity) + 1500)) { await DB.wipe('chunks', 'seg', g.id); await DB.del(['segs', g.id]); }
      await DB.wipe('points', 'rec', r.id, inside); await tally(r); r.stills = (await DB.by('stills', 'rec', r.id)).length; await DB.put(['recs', r]);
    }
  }
  $('sp-here').onclick = () => S.fix && Date.now() - S.fix.at < 20000 ? addSpot(S.fix) : say('No location yet', 'Wait a few seconds and try again.');
  $('sp-map').onclick = () => { const c = sm.getCenter(); addSpot({ lat: c.lat, lon: c.lng }); };

  /* ---------- settings ---------- */
  $('btn-set').onclick = () => { $('set-sound').checked = S.sound; $('set-map').checked = S.tiles; $('set-turn').textContent = S.turn + '°'; go('set'); };
  $('set-sound').onchange = e => { S.sound = e.target.checked; DB.put(['kv', S.sound, 'sound']); };
  $('set-map').onchange = e => { S.tiles = e.target.checked; DB.put(['kv', S.tiles, 'tiles']); if (map) { if (tiles) tiles.remove(); tiles = addTiles(map); $('nomap').hidden = !!tiles; } if (sm) { sm.remove(); sm = null; } };
  $('set-turn').onclick = () => { S.turn = (S.turn + 90) % 360; $('set-turn').textContent = S.turn + '°'; DB.put(['kv', S.turn, 'turn']); fitPreview(); };
  $('set-beep').onclick = async () => { audioOn(); for (const [k, t] of [['start', 'Start'], ['stop', 'Stop'], ['problem', 'Problem']]) { $('set-beep').textContent = '🔊 ' + t; beep(k); await wait(1200); } $('set-beep').textContent = 'Test the beeps'; };
  $('btn-list').onclick = () => go('list');

  /* ---------- opening the app ---------- */
  async function tally(r) {                                               // count again from what is really saved
    let b = 0; for (const k of ['pics', 'chunks']) for (const x of await DB.by(k, 'rec', r.id)) b += x.blob.size;
    r.bytes = b;
  }
  async function rescue() {                                               // finish recordings that a crash cut off
    for (const r of await DB.all('recs')) if (r.status === 'recording') {
      const pts = await DB.by('points', 'rec', r.id), st = await DB.by('stills', 'rec', r.id);
      if (!pts.length && !st.length) { await DB.deleteRec(r.id); continue; }
      r.endedAt = Math.max(r.endedAt, ...pts.slice(-3).map(p => p.t)); r.stills = Math.max(r.stills, ...st.map(s => s.n)); r.status = 'done'; r.reason = 'cut off';
      for (const g of await DB.by('segs', 'rec', r.id)) if (!g.end) { g.end = r.endedAt + CHUNK_MS; await DB.put(['segs', g]); }
      await tally(r); await DB.put(['recs', r]); S.rescued = (S.rescued || 0) + 1;
    }
  }
  (async () => {
    $('ver').textContent = 'Version ' + VERSION; $('helpfix').replaceChildren(...Object.keys(FIX).flatMap(fixList));
    $('install').hidden = !!(navigator.standalone || matchMedia('(display-mode: standalone)').matches);
    showMode();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    try {
      await DB.open();
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      for (const k of ['mode', 'sound', 'tiles', 'turn']) { const v = await DB.get('kv', k); if (v !== undefined) S[k] = v; }
      S.spots = await DB.all('spots'); showMode(); await rescue();
    } catch (e) { console.error(e); $('btn-start').disabled = true; $('fix').hidden = false; $('fix').textContent = 'This phone is not letting me save. Turn off Private Browsing and open the app from the Home Screen.'; }
  })();
  window.__scout = S;                                                      // for testing only
})();
