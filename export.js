/* Level Scout - makes the picture sheets, the map image and location.json */
(function () {
  'use strict';
  const L = window.Logic;
  const PER_SHEET = 9, SHEETS_PER_PART = 8;                               // 8 sheets + map + json = 10 files a part
  const F = '-apple-system, system-ui, sans-serif';
  const jpg = (c, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('picture failed')), 'image/jpeg', q));
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const free = c => { c.width = c.height = 0; };                          // iPhones run out of picture memory without this
  const r1 = v => v == null ? null : Math.round(v * 10) / 10, r0 = v => v == null ? null : Math.round(v), r6 = v => Math.round(v * 1e6) / 1e6;
  const deg = v => v == null ? null : Math.round(v) % 360;

  function localTime(t) {
    const d = new Date(t), o = -d.getTimezoneOffset(), z = n => String(Math.floor(Math.abs(n))).padStart(2, '0');
    return new Date(t + o * 60000).toISOString().slice(0, 19) + (o < 0 ? '-' : '+') + z(o / 60) + ':' + z(o % 60);
  }
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'recording';

  function loadImg(src, cors) {
    return new Promise((ok, no) => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error('image')); i.src = src; });
  }

  async function sheet(stills) {
    const tall = stills.filter(s => s.h > s.w).length > stills.length / 2;
    const cw = tall ? 540 : 800, ch = tall ? 960 : 450, bar = 70, gap = 8, per = tall ? 5 : 3, rows = Math.ceil(stills.length / per);   // tall pictures: 5 + 4, wide pictures: 3 x 3
    const cols = Math.min(per, stills.length);
    const c = canvas(cols * (cw + gap) + gap, rows * (ch + bar + gap) + gap), g = c.getContext('2d');
    g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < stills.length; i++) {
      const s = stills[i], x = gap + (i % per) * (cw + gap), y = gap + Math.floor(i / per) * (ch + bar + gap);
      g.fillStyle = '#ffc53d'; g.fillRect(x, y, cw, bar);
      g.fillStyle = '#111'; g.font = '800 54px ' + F; g.textBaseline = 'middle';
      g.fillText(s.n + ' - ' + L.dirName(s.cam), x + 16, y + bar / 2 + 2);
      const row = await DB.get('pics', s.id);
      if (row) {
        const url = URL.createObjectURL(row.blob);
        try {
          const im = await loadImg(url), k = Math.min(cw / im.naturalWidth, ch / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k;
          g.drawImage(im, x + (cw - w) / 2, y + bar + (ch - h) / 2, w, h);
        } catch (e) { g.fillStyle = '#fff'; g.fillText('picture missing', x + 20, y + 200); }
        URL.revokeObjectURL(url);
      }
    }
    const b = await jpg(c, 0.8); free(c); return b;
  }

  const wx = lon => (lon + 180) / 360, wy = lat => { const s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };

  async function mapImage(stills, path, useTiles) {
    const S = 1800, pad = 170, pts = stills.concat(path), c = canvas(S, S), g = c.getContext('2d');
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (const p of pts) { const x = wx(p.lon), y = wy(p.lat); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const z = Math.min(19.9, Math.log2((S - 2 * pad) / 256 / Math.max(x1 - x0, y1 - y0, 1e-9))), size = 256 * 2 ** z;
    const ox = (x0 + x1) / 2 * size - S / 2, oy = (y0 + y1) / 2 * size - S / 2;
    const P = p => [wx(p.lon) * size - ox, wy(p.lat) * size - oy];
    g.fillStyle = '#eef0ea'; g.fillRect(0, 0, S, S);
    let got = 0;
    if (useTiles && navigator.onLine !== false) {
      const tz = Math.max(0, Math.min(19, Math.floor(z))), ts = size / 2 ** tz, n = 2 ** tz, jobs = [];
      for (let tx = Math.floor(ox / ts); tx * ts < ox + S; tx++) for (let ty = Math.floor(oy / ts); ty * ts < oy + S; ty++) {
        if (ty < 0 || ty >= n) continue;
        const u = `https://tile.openstreetmap.org/${tz}/${((tx % n) + n) % n}/${ty}.png`;
        jobs.push(Promise.race([loadImg(u, true), new Promise((_, no) => setTimeout(no, 8000))])
          .then(im => { g.drawImage(im, Math.round(tx * ts - ox), Math.round(ty * ts - oy), Math.ceil(ts) + 1, Math.ceil(ts) + 1); got++; }).catch(() => {}));
      }
      await Promise.all(jobs);
      if (got) { g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(0, 0, S, S); }
    }
    // path, broken where there is a gap in time
    for (const [w, col] of [[14, '#fff'], [7, '#2f7bf6']]) {
      g.lineWidth = w; g.strokeStyle = col; g.lineJoin = g.lineCap = 'round'; g.beginPath();
      path.forEach((p, i) => { const [x, y] = P(p); i && !p.gap ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
    }
    // arrows at the true spot; number labels pushed to a free place next to it
    const boxes = [], hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    const at = stills.map(P); at.forEach(([x, y]) => boxes.push([x - 9, y - 9, x + 9, y + 9]));
    g.font = '800 24px ' + F; g.textAlign = 'center'; g.textBaseline = 'middle';
    const labels = stills.map((s, i) => {
      const [x, y] = at[i], w = g.measureText(String(s.n)).width / 2 + 7, h = 15; let best = null;
      for (let r = 34; r < 260 && !best; r += 14) for (let k = 0; k < 16; k++) {
        const a = ((s.cam || 0) + 90 + k * 22.5 * (k % 2 ? 1 : -1)) * Math.PI / 180, lx = x + r * Math.sin(a), ly = y - r * Math.cos(a), b = [lx - w, ly - h, lx + w, ly + h];
        if (b[0] < 4 || b[1] < 4 || b[2] > S - 4 || b[3] > S - 60 || boxes.some(o => hit(b, o))) continue;
        best = [lx, ly, b]; break;
      }
      best = best || [x, y - 34, [x - w, y - 49, x + w, y - 19]]; boxes.push(best[2]); return best;
    });
    g.lineWidth = 2; g.strokeStyle = '#222';
    labels.forEach(([lx, ly], i) => { g.beginPath(); g.moveTo(at[i][0], at[i][1]); g.lineTo(lx, ly); g.stroke(); });
    stills.forEach((s, i) => {
      const [x, y] = at[i]; g.save(); g.translate(x, y);
      if (s.cam == null) { g.beginPath(); g.arc(0, 0, 8, 0, 7); }
      else { g.rotate(s.cam * Math.PI / 180); g.beginPath(); g.moveTo(0, -26); g.lineTo(12, 10); g.lineTo(0, 4); g.lineTo(-12, 10); g.closePath(); }
      g.fillStyle = '#e5322d'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); g.restore();
    });
    labels.forEach(([lx, ly, b], i) => {
      g.fillStyle = '#111'; g.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      g.fillStyle = '#fff'; g.fillText(String(stills[i].n), lx, ly + 1);
    });
    // footer: scale, north, credit
    const mPerPx = 40075017 * Math.cos(pts[0].lat * Math.PI / 180) / size, nice = [25, 50, 100, 200, 500, 1000, 2000, 5280, 10560, 26400, 52800].filter(f => f * L.FT / mPerPx < 420).pop() || 10, w = nice * L.FT / mPerPx;
    g.fillStyle = 'rgba(17,17,17,.88)'; g.fillRect(0, S - 54, S, 54);
    g.fillStyle = '#fff'; g.fillRect(24, S - 20, w, 6); g.textAlign = 'left'; g.font = '700 24px ' + F;
    g.fillText(nice + ' feet   ↑ North is up   Red arrow = where the camera points', 24, S - 36);
    g.textAlign = 'right'; if (got) g.fillText('© OpenStreetMap contributors', S - 20, S - 27);
    const b = await jpg(c, 0.85); free(c); return b;
  }

  // Keep every point that says something new; skip repeats from standing still.
  function thin(pts) {
    const out = []; let k = null, prev = null;
    for (const p of pts) {
      const gap = prev && p.t - prev.t > 5000;
      if (!k || gap || L.dist(k, p) >= 2 || p.t - k.t >= 10000 || (p.cam != null && k.cam != null && Math.abs(L.diff(p.cam, k.cam)) >= 15)) { k = Object.assign({}, p, { gap: !!gap }); out.push(k); }
      prev = p;
    }
    return out;
  }

  async function build(rec, opts, progress) {
    const spots = await DB.all('spots'), ok = p => !L.inPrivate(spots, p, 0);
    const stills = (await DB.by('stills', 'rec', rec.id)).filter(ok).sort((a, b) => a.n - b.n);
    const path = thin((await DB.by('points', 'rec', rec.id)).filter(ok).sort((a, b) => a.t - b.t));
    if (!stills.length) return [];
    const size = PER_SHEET * SHEETS_PER_PART, n = Math.ceil(stills.length / size), out = [];
    const base = slug(rec.name), steps = Math.ceil(stills.length / PER_SHEET) + n; let did = 0;
    const tick = () => progress && progress(++did / steps);
    for (let i = 0; i < n; i++) {
      const mine = stills.slice(i * size, (i + 1) * size), files = [], tag = n > 1 ? '-part' + (i + 1) : '';
      const from = i ? mine[0].t : -Infinity, to = i < n - 1 ? stills[(i + 1) * size].t : Infinity;
      const mypath = path.filter(p => p.t >= from && p.t <= to), nums = {};
      for (let j = 0; j < mine.length; j += PER_SHEET) {
        const nine = mine.slice(j, j + PER_SHEET), name = `${base}${tag}-pictures-${nine[0].n}-to-${nine[nine.length - 1].n}.jpg`;
        files.push(new File([await sheet(nine)], name, { type: 'image/jpeg' })); nine.forEach(s => nums[s.n] = name); tick();
      }
      files.push(new File([await mapImage(mine, mypath, opts.tiles)], `${base}${tag}-map.jpg`, { type: 'image/jpeg' })); tick();
      const rows = (cols, list) => '[\n' + list.map(r => JSON.stringify(cols(r))).join(',\n') + '\n]';
      const head = {
        app: 'Level Scout', version: 1,
        recording: { name: rec.name, mode: rec.mode, started: localTime(rec.startedAt), ended: localTime(rec.endedAt), distanceFeet: r0(rec.dist / L.FT), part: i + 1, parts: n, stillsInWholeRecording: stills.length },
        howToRead: {
          stills: 'n matches the number on the picture sheets and on the map image.',
          cameraDeg: 'Where the camera points. 0 = true north, 90 = east. Already corrected from magnetic to true north.',
          cameraSource: 'compass = measured. travel = compass was unreliable, so this is only the direction of movement and the camera may really be aimed sideways. none = unknown.',
          travelDeg: 'Direction of movement.', tiltDeg: 'Camera tilt. 0 = level, positive = up, negative = down.', accuracyM: 'The true spot is probably within this many meters.',
          why: 'start, distance, turn (a corner), or photo (the user pressed the Photo button).',
          path: 'Full route. Repeats from standing still are left out. gap = 1 means there is a break just before this point: do not join it to the one before.',
          game: 'This place is a reference for a game level. All real names must be changed.'
        }
      };
      const st = rows(s => ({ n: s.n, time: localTime(s.t), lat: r6(s.lat), lon: r6(s.lon), accuracyM: r0(s.acc), cameraDeg: deg(s.cam), cameraDir: L.dirName(s.cam), cameraSource: s.src, travelDeg: deg(s.trv), speedMph: r1(s.spd == null ? null : s.spd * 2.23694), mode: rec.mode, tiltDeg: r0(s.tilt), why: s.why, tags: s.tags || [], sheet: nums[s.n] }), mine);
      const cols = ['secondsFromStart', 'lat', 'lon', 'accuracyM', 'cameraDeg', 'cameraSource', 'travelDeg', 'speedMph', 'gap'];
      const pa = rows(p => [r0((p.t - rec.startedAt) / 1000), r6(p.lat), r6(p.lon), r0(p.acc), deg(p.cam), p.src, deg(p.trv), r1(p.spd == null ? null : p.spd * 2.23694), p.gap ? 1 : 0], mypath);
      const json = JSON.stringify(head, null, 1).replace(/\n\}$/, `,\n "stills": ${st},\n "pathColumns": ${JSON.stringify(cols)},\n "path": ${pa}\n}`);
      files.push(new File([json], n > 1 ? `location-part${i + 1}.json` : 'location.json', { type: 'application/json' }));
      out.push({ files, from: mine[0].n, to: mine[mine.length - 1].n });
    }
    return out;
  }

  // Video pieces, joined from what was saved every few seconds. Grouped so each share stays under about 250 MB.
  async function videos(rec) {
    const spots = await DB.all('spots'), pts = (await DB.by('points', 'rec', rec.id)).filter(p => L.inPrivate(spots, p, 0));
    const segs = (await DB.by('segs', 'rec', rec.id)).sort((a, b) => a.start - b.start).filter(s => !pts.some(p => p.t >= s.start - 1500 && p.t <= (s.end || Infinity) + 1500));
    const groups = []; let g = null, no = 0;
    for (const s of segs) {
      const ch = (await DB.by('chunks', 'seg', s.id)).sort((a, b) => a.i - b.i); if (!ch.length) continue;
      const type = (s.mime || 'video/mp4').split(';')[0], blob = new Blob(ch.map(c => c.blob), { type }); no++;
      const file = new File([blob], `${slug(rec.name)}-video-${String(no).padStart(2, '0')}.${type.includes('webm') ? 'webm' : 'mp4'}`, { type });
      if (!g || g.bytes + blob.size > 250e6) groups.push(g = { files: [], bytes: 0, from: no });
      g.files.push(file); g.bytes += blob.size; g.to = no;
    }
    return groups;
  }

  window.Export = { build, videos, thin, localTime };
})();
