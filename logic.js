/* Level Scout - the math: distance, compass, when to take a picture. No screen code here. */
(function (root) {
  'use strict';
  const D = Math.PI / 180, FT = 0.3048;
  const norm = a => ((a % 360) + 360) % 360;
  const diff = (a, b) => ((a - b + 540) % 360 + 360) % 360 - 180;      // a minus b, -180..180
  const NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const dirName = d => d == null ? '?' : NAMES[Math.round(norm(d) / 45) % 8];

  function dist(a, b) {                                                  // meters
    const x = Math.sin((b.lat - a.lat) * D / 2), y = Math.sin((b.lon - a.lon) * D / 2);
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(a.lat * D) * Math.cos(b.lat * D) * y * y)));
  }
  function bearing(a, b) {
    const dl = (b.lon - a.lon) * D, p = a.lat * D, q = b.lat * D;
    return norm(Math.atan2(Math.sin(dl) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(dl)) / D);
  }
  function move(p, deg, m) {
    return { lat: p.lat + m * Math.cos(deg * D) / 111195, lon: p.lon + m * Math.sin(deg * D) / (111195 * Math.cos(p.lat * D)) };
  }

  // One entry per mode. feet = distance between pictures.
  const MODES = {
    walk: { name: 'Walk', icon: '🚶', feet: 25, turnM: 3, minSpeed: 0.4, countdown: 0, forward: false },
    run: { name: 'Run', icon: '🏃', feet: 25, turnM: 4, minSpeed: 0.8, countdown: 10, forward: true },
    bike: { name: 'Bike', icon: '🚴', feet: 50, turnM: 6, minSpeed: 1, countdown: 10, forward: true },
    car: { name: 'Car passenger', icon: '🚗', feet: 100, turnM: 8, minSpeed: 1.3, countdown: 0, forward: false }
  };

  // Compass needles point to magnetic north. This table (World Magnetic Model, 2027, tenths of a degree,
  // every 10 degrees from 80S 180W) turns that into true north.
  const DECL = [[1284,1162,1052,951,857,769,685,605,526,449,373,297,223,148,73,-2,-79,-158,-239,-323,-409,-497,-588,-681,-777,-876,-979,-1086,-1201,-1323,-1454,-1594,-1741,1708,1559,1416],
[859,779,713,658,607,559,510,459,404,345,284,221,160,100,42,-16,-75,-139,-209,-284,-364,-447,-531,-614,-696,-778,-860,-946,-1040,-1152,-1301,-1525,1735,1371,1121,965],
[489,474,456,439,424,408,390,364,327,280,222,158,95,38,-11,-53,-95,-144,-203,-274,-352,-432,-508,-578,-639,-690,-730,-758,-767,-741,-615,-172,307,453,493,498],
[319,321,317,311,306,303,300,292,271,232,173,99,24,-41,-88,-117,-139,-166,-209,-272,-347,-422,-487,-538,-570,-581,-568,-521,-432,-294,-127,30,150,230,280,308],
[230,235,235,232,228,226,226,224,213,180,120,36,-52,-124,-169,-191,-199,-203,-218,-259,-321,-384,-433,-461,-463,-437,-383,-301,-203,-107,-25,44,103,153,191,216],
[173,178,179,178,174,170,166,164,155,125,63,-26,-117,-184,-222,-238,-239,-226,-205,-203,-232,-276,-312,-327,-315,-277,-220,-151,-83,-31,6,39,75,110,140,161],
[135,138,139,138,136,130,124,120,110,78,14,-73,-156,-212,-238,-240,-226,-193,-146,-107,-99,-122,-157,-179,-177,-153,-115,-69,-26,0,13,29,54,83,108,126],
[112,112,110,110,108,103,97,92,80,45,-19,-99,-170,-213,-223,-206,-171,-127,-80,-41,-18,-23,-51,-77,-86,-78,-59,-31,-4,8,9,16,38,64,88,106],
[100,97,94,93,92,89,83,76,60,22,-41,-112,-169,-198,-193,-161,-116,-73,-38,-9,13,17,-1,-24,-36,-38,-31,-16,0,3,-2,1,21,48,73,93],
[92,91,89,89,91,88,81,71,48,4,-56,-117,-162,-177,-161,-124,-79,-40,-13,8,25,32,21,3,-9,-14,-15,-10,-4,-8,-18,-18,-1,27,56,80],
[80,88,91,96,101,100,91,74,42,-8,-69,-122,-153,-156,-134,-98,-58,-22,2,19,33,40,33,19,9,3,-2,-5,-10,-22,-38,-42,-28,-2,30,60],
[61,81,96,109,118,119,109,85,43,-17,-80,-128,-149,-143,-118,-85,-47,-13,12,28,40,47,45,37,29,22,13,1,-15,-38,-60,-70,-60,-36,-3,32],
[39,72,100,122,137,140,128,98,46,-23,-92,-139,-155,-145,-118,-84,-47,-12,16,36,50,60,65,64,60,51,35,12,-20,-55,-85,-99,-93,-69,-35,2],
[20,62,101,133,154,161,149,113,49,-34,-112,-161,-177,-165,-136,-100,-59,-20,14,41,64,83,98,108,108,97,70,29,-23,-75,-113,-129,-122,-97,-63,-22],
[5,53,99,139,168,181,170,127,45,-61,-154,-208,-222,-207,-175,-133,-86,-39,6,48,87,122,152,173,181,169,130,64,-18,-92,-141,-158,-149,-123,-85,-42],
[-15,37,87,133,168,185,174,116,2,-138,-243,-291,-294,-269,-227,-175,-118,-58,3,63,121,175,224,263,287,287,249,160,30,-91,-165,-190,-183,-154,-114,-67],
[-82,-30,17,55,77,70,16,-96,-238,-346,-394,-395,-366,-319,-260,-195,-124,-51,23,99,173,246,317,383,441,486,507,482,361,107,-126,-225,-243,-222,-182,-134]];
  function declination(lat, lon) {
    const y = Math.max(0, Math.min(15.999, (lat + 80) / 10)), x = norm(lon + 180) / 10;
    const i = Math.floor(y), j = Math.floor(x) % 36, k = (j + 1) % 36, fy = y - i, fx = x - Math.floor(x);
    const mix = (a, b, f) => a + diff(b, a) * f, v = (r, c) => DECL[r][c] / 10;
    return mix(mix(v(i, j), v(i, k), fx), mix(v(i + 1, j), v(i + 1, k), fx), fy);
  }

  /* Camera direction.
     iPhone gives: alpha/beta/gamma (how the phone is turned, but with a random "north") and
     webkitCompassHeading (real north, but measured from the TOP EDGE of the phone).
     We work out how far the random north is from real north, then aim along the camera itself.
     That works upright, sideways, and tilted. */
  class Compass {
    constructor() { this.reset(); this.decl = 0; }
    reset() { this.offset = null; this.n = 0; this.spread = 0; this.goodAt = 0; this.upAt = 0; this.sideIsCam = false; this.cam = null; this.angle = 0; this.last = null; this.tilt = null; this.seen = 0; }
    update(e, now) {
      if (!isFinite(e.alpha || 0) || !isFinite(e.beta ?? NaN) || !isFinite(e.gamma ?? NaN)) return;
      const a = (e.alpha || 0) * D, b = e.beta * D, g = e.gamma * D;
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
      const camE = -(ca * sg + sa * sb * cg), camN = -(sa * sg - ca * sb * cg), camU = -(cb * cg);
      const topE = -sa * cb, topN = ca * cb;
      const rightE = ca * cg - sa * sb * sg, rightN = sa * cg + ca * sb * sg;
      const upX = -cb * sg, upY = sb;                                    // which edge of the phone is up
      if (Math.max(Math.abs(upX), Math.abs(upY)) > 0.4) {                // lying flat: keep the last answer
        const wasSide = Math.abs(this.angle) === 90, side = Math.abs(upX) > Math.abs(upY) * (wasSide ? 0.75 : 1.33);
        this.angle = side ? (upX > 0 ? 90 : -90) : (upY > 0 ? 0 : 180);
      }
      const H = (E, N) => norm(Math.atan2(E, N) / D);
      const camH = Math.hypot(camE, camN), topH = Math.hypot(topE, topN), sideways = Math.abs(this.angle) === 90;
      const camA = H(camE, camN), topA = H(topE, topN);
      this.tilt = Math.asin(Math.max(-1, Math.min(1, camU))) / D;
      this.cam = camH > 0.25 ? camA : sideways ? H(rightE * Math.sign(this.angle), rightN * Math.sign(this.angle)) : topA;
      this.seen = now;
      const dt = this.last ? Math.max(1, now - this.last.t) : 1e9, spin = this.last ? Math.abs(diff(this.cam, this.last.c)) / dt * 1000 : 0;
      this.last = { t: now, c: this.cam };

      if (e.webkitCompassHeading == null) {
        if (e.absolute) { this.offset = 0; this.goodAt = now; this.n = 99; this.spread = 0; }
        return;
      }
      if (!(e.webkitCompassAccuracy >= 0 && e.webkitCompassAccuracy <= 45) || spin > 40) return;
      const real = e.webkitCompassHeading + this.decl;
      let ref;
      if (sideways) {
        if (topH < 0.5) return;
        if (now - this.upAt < 60000 && this.offset != null && this.spread < 20 &&
            Math.abs(diff(real - topA, this.offset)) > 60 && Math.abs(diff(real - camA, this.offset)) < 30) this.sideIsCam = true;
        ref = this.sideIsCam ? camA : topA;
      } else if (topH >= 0.6 && camU <= 0) ref = topA;
      else if (camH >= 0.5) ref = camA;
      else return;
      const sample = norm(real - ref);
      if (this.offset == null || now - this.goodAt > 20000) { this.offset = sample; this.n = 1; this.spread = 0; }
      else {
        const d = diff(sample, this.offset), k = Math.max(0.01, 1 / (++this.n));
        this.offset = norm(this.offset + d * k);
        this.spread += (Math.abs(d) - this.spread) * 0.02;
      }
      this.goodAt = now; if (!sideways) this.upAt = now;
    }
    // null when the compass can't be trusted
    heading(now) {
      if (this.offset == null || this.cam == null || now - this.goodAt > 15000 || now - this.seen > 3000 || this.spread > 35) return null;
      return norm(this.cam + this.offset);
    }
  }

  /* Follows the GPS: am I moving, how far, which way, and is it time for a picture? */
  class Tracker {
    constructor(mode) { this.m = MODES[mode]; this.fix = null; this.course = null; this.courseAt = 0; this.moving = false; this.total = 0; this.anchor = null; this.hist = []; this.shotAt = null; this.shotCourse = null; this.turnHits = 0; this.offSince = 0; }
    add(f) {                                                             // f: t lat lon acc spd hdg
      const prev = this.fix; this.fix = f;
      this.hist.push(f); while (this.hist.length > 1 && f.t - this.hist[0].t > 8000) this.hist.shift();
      const old = this.hist[0], span = (f.t - old.t) / 1000, gone = dist(old, f);
      const spd = f.spd != null ? f.spd : span >= 3 ? gone / span : 0;
      this.speed = spd;
      this.moving = f.acc <= 65 && spd >= this.m.minSpeed && (f.spd != null || gone > Math.max(6, f.acc));
      if (this.moving) {
        let c = null;
        if (f.hdg != null && spd >= 0.6) c = f.hdg;
        else for (let i = this.hist.length - 2; i >= 0; i--) if (dist(this.hist[i], f) >= 6) { c = bearing(this.hist[i], f); break; }
        if (c != null) { this.course = norm(c); this.courseAt = f.t; }
      }
      if (!this.anchor || !this.moving) this.anchor = f;
      else if (f.spd != null && prev && f.t - prev.t <= 5000) { this.total += f.spd * (f.t - prev.t) / 1000; this.anchor = f; }   // GPS speed is steadier than GPS dots
      else { const d = dist(this.anchor, f); if (d >= 3) { this.total += d; this.anchor = f; } }
      if (this.moving && this.course != null) {
        if (this.shotCourse == null) this.shotCourse = this.course;
        this.turnHits = Math.abs(diff(this.course, this.shotCourse)) >= 40 ? this.turnHits + 1 : 0;
      }
      return prev;
    }
    resume() { this.anchor = null; this.hist = []; this.shotAt = null; this.shotCourse = null; this.turnHits = 0; }
    live(now) {                                                          // distance so far, guessing between GPS updates
      if (!this.fix || !this.moving) return this.total;
      return this.total + dist(this.anchor, this.fix) + this.speed * Math.min(1.5, Math.max(0, now - this.fix.t) / 1000);
    }
    where(now) {                                                         // best guess of the exact spot right now
      if (!this.moving || this.course == null) return { lat: this.fix.lat, lon: this.fix.lon };
      return move(this.fix, this.course, this.speed * Math.min(1.5, Math.max(0, now - this.fix.t) / 1000));
    }
    due(now) {                                                           // 'start' | 'distance' | 'turn' | null
      if (!this.fix) return null;
      if (this.shotAt == null) return 'start';
      if (!this.moving || now - this.fix.t > 4000) return null;
      const d = this.live(now) - this.shotAt;
      if (d >= this.m.feet * FT) return this.turnHits ? 'turn' : 'distance';
      if (this.turnHits >= 2 && d >= this.m.turnM) return 'turn';
      return null;
    }
    shot(now) {
      const l = this.live(now), step = this.m.feet * FT, over = this.shotAt == null ? 9 : (l - this.shotAt) / step;
      this.shotAt = over >= 1 && over < 1.5 ? this.shotAt + step : l;      // stay on an even rhythm
      if (this.course != null) this.shotCourse = this.course; this.turnHits = 0; }
    // Which way is the camera pointing, and how do we know?
    camera(compass, now) {
      const h = compass.heading(now), fresh = this.course != null && now - this.courseAt < 10000;
      if (h != null) {
        // Bike mounts and chest straps face forward. If the compass strongly disagrees for 5 seconds, it's wrong.
        if (this.m.forward && fresh && this.moving && Math.abs(diff(h, this.course)) > 60) {
          if (!this.offSince) this.offSince = now;
          if (now - this.offSince > 5000) return { deg: this.course, src: 'travel' };
        } else this.offSince = 0;
        return { deg: h, src: 'compass' };
      }
      return fresh ? { deg: this.course, src: 'travel' } : { deg: null, src: 'none' };
    }
  }

  const PRIVATE_M = 500 * FT;
  // extra: GPS error + 3 seconds of travel, so saving stops BEFORE the circle
  function inPrivate(spots, p, extra) { return spots.some(s => dist(s, p) < PRIVATE_M + (extra || 0)); }

  // How many degrees to turn a camera frame (clockwise) so it is the right way up.
  // On iOS 26 home screen apps the camera may not turn with the phone, so we compare shapes.
  function frameTurn(w, h, screenWide, phoneAngle) {
    const screenAngle = screenWide ? (Math.abs(phoneAngle) === 90 ? phoneAngle : 90) : 0;
    const frameAngle = w > h ? (screenWide ? screenAngle : 90) : 0;
    const phone = phoneAngle === 180 ? 0 : phoneAngle;
    return { still: norm(frameAngle - phone), view: norm(frameAngle - screenAngle) };
  }

  const api = { FT, norm, diff, dirName, dist, bearing, move, MODES, declination, Compass, Tracker, PRIVATE_M, inPrivate, frameTurn };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(this);
