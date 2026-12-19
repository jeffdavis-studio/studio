let R, w, h, unit, size, du, dv, turn, flipu, flipv, opp, sl, bow, lines;
let c, k, cx, cy, r, lpts, rpts, side, stepped, span, full, n, step, shapes;
let gw = 54;
let gh = 54;
let cap = 4;
let marginx = 9;
let marginy = 9;
let rise = 2;
let sizes = [[24, 24], [28, 20], [20, 28], [32, 18], [18, 32], [36, 16], [16, 36]];
let grid = false;

function setup() {
  R = new Random(tokenData.hash);
  w = min(windowWidth, windowHeight * gw / gh);
  h = w * gh / gw;
  unit = w / gw;
  createCanvas(w, h);
  noFill();
  strokeCap(SQUARE);
  strokeJoin(MITER);

  // base rectangle; turned, the top and bottom are the sides that change
  size = R.random_choice(sizes);
  turn = R.random_bool(0.5);
  du = size[0];
  dv = size[1];
  if (turn) {
    [du, dv] = [dv, du];
  }
  flipu = R.random_bool(0.5);
  flipv = R.random_bool(0.5);

  // opposite side: 0 untouched, 1 parallel, 2 mirrored
  opp = R.random_int(0, 2);

  // largest slant: a third of the width or 8 units; with both sides slanted, (du - slant) * dv stays above 432
  let most = min(4, floor(du / 6));
  if (opp > 0) {
    most = min(most, ceil((du - 432 / dv) / 2) - 1);
  }

  // dividing lines, bow and slant; drawn again while all three are absent
  lines = 0;
  bow = false;
  sl = 0;
  while (lines === 0 && !bow && sl === 0) {
    if (R.random_bool(2 / 3)) {
      lines = R.random_int(1, cap - 1);
    }
    bow = R.random_bool(0.4);
    // no bow into the margin
    if (du / 2 + rise > (turn ? gh / 2 - marginy : gw / 2 - marginx)) {
      bow = false;
    }
    if (R.random_bool(0.5)) {
      sl = 2 * R.random_int(1, most);
    }
  }

  // changed side as points: the slant, or an arc that rises from it, its center k side lengths from the middle
  lpts = [[0, 0], [sl, dv]];
  if (bow) {
    c = dist(0, 0, sl, dv);
    k = (c * c / 4 - rise * rise) / (2 * rise * c);
    cx = sl / 2 + k * dv;
    cy = dv / 2 - k * sl;
    r = dist(0, 0, cx, cy);
    let a0 = atan2(0 - cy, 0 - cx);
    let da = atan2(dv - cy, sl - cx) - a0;
    if (da > PI) {
      da -= TWO_PI;
    }
    lpts = [];
    for (let i = 0; i <= 48; i++) {
      lpts.push([cx + r * cos(a0 + da * i / 48), cy + r * sin(a0 + da * i / 48)]);
    }
  }

  // opposite side, always a line: one curve at most
  rpts = [[du, 0], [du, dv]];
  if (opp === 1) {
    rpts = [[du - sl, 0], [du, dv]];
  }
  if (opp === 2) {
    rpts = [[du, 0], [du - sl, dv]];
  }

  // side that slides into the form: 0 changed, 1 opposite, 2 and 3 the other two; a bow does not slide
  side = R.random_int(0, 3);
  if (bow && side === 0) {
    side = R.random_int(1, 3);
  }
  stepped = R.random_bool(0.5);

  // sliding distance, along the short edge when the form slants
  span = dv;
  full = dv;
  if (side < 2) {
    full = du;
    span = du - sl;
    if (opp === 2) {
      span = du - 2 * sl;
    }
  }

  // equal pieces in whole units, 4 or more unless the side is 16: thirds try quarters, quarters try thirds, then halves
  n = lines + 1;
  if (n > 2 && (span % n !== 0 || (span / n < 4 && full > 16))) {
    n = 7 - n;
  }
  if (span % n !== 0 || (span / n < 4 && full > 16)) {
    n = 2;
  }

  // steps of 4 units, up to the halfway mark
  step = 4;
  if (lines > 0 && stepped) {
    lines = min(lines, floor(span / step / 2));
  }
  if (lines > 0 && !stepped) {
    step = span / n;
    lines = n - 1;
  }

  // pieces as closed shapes; the first two points of each are its dividing line
  shapes = [];
  for (let j = 0; j <= lines; j++) {
    let pts = [];
    if (side === 0) {
      pts.push([lpts[0][0] + j * step, 0]);
      pts.push([lpts[1][0] + j * step, dv]);
      if (j < lines) {
        pts.push([lpts[1][0] + (j + 1) * step, dv]);
        pts.push([lpts[0][0] + (j + 1) * step, 0]);
      } else {
        pts.push([rpts[1][0], dv]);
        pts.push([rpts[0][0], 0]);
      }
    }
    if (side === 1) {
      pts.push([rpts[0][0] - j * step, 0]);
      pts.push([rpts[1][0] - j * step, dv]);
      if (j < lines) {
        pts.push([rpts[1][0] - (j + 1) * step, dv]);
        pts.push([rpts[0][0] - (j + 1) * step, 0]);
      } else {
        for (let i = lpts.length - 1; i >= 0; i--) {
          pts.push(lpts[i]);
        }
      }
    }
    // a band from height v0 to v1
    if (side > 1) {
      let v0 = j * step;
      let v1 = (j + 1) * step;
      if (j === lines) {
        v1 = dv;
      }
      if (side === 3) {
        v0 = dv - v0;
        v1 = dv - v1;
      }
      let x0 = rpts[0][0] + (rpts[1][0] - rpts[0][0]) * v0 / dv;
      let x1 = rpts[0][0] + (rpts[1][0] - rpts[0][0]) * v1 / dv;
      if (bow) {
        let a0 = PI - asin((v0 - cy) / r);
        let a1 = PI - asin((v1 - cy) / r);
        pts.push([cx + r * cos(a0), v0]);
        pts.push([x0, v0]);
        pts.push([x1, v1]);
        for (let i = 0; i < 48; i++) {
          pts.push([cx + r * cos(a1 + (a0 - a1) * i / 48), cy + r * sin(a1 + (a0 - a1) * i / 48)]);
        }
      } else {
        pts.push([sl * v0 / dv, v0]);
        pts.push([x0, v0]);
        pts.push([x1, v1]);
        pts.push([sl * v1 / dv, v1]);
      }
    }
    shapes.push(pts);
  }
  window.$features = {
    'Date': new Date(Date.UTC(2027, 0, 1 + Number(tokenData.tokenId) % 1000000)).toLocaleDateString('en-US',
      { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })
  };
}

function draw() {
  background(255);
  if (grid) {
    stroke(225);
    strokeWeight(1);
    for (let i = 0; i <= gw; i++) {
      line(i * unit, 0, i * unit, h);
    }
    for (let i = 0; i <= gh; i++) {
      line(0, i * unit, w, i * unit);
    }
  }
  // trim marks on the letter page, a quarter inch long
  if (h > w) {
    stroke(0);
    strokeWeight(2);
    line(0, w + 1, 90, w + 1);
    line(w - 90, w + 1, w, w + 1);
  }
  stroke(0);
  strokeWeight(unit / 2);
  push();
  translate(w / 2, w / 2);
  if (turn) {
    rotate(HALF_PI);
  }
  if (flipu) {
    scale(-1, 1);
  }
  if (flipv) {
    scale(1, -1);
  }
  translate(-du * unit / 2, -dv * unit / 2);
  // dividing lines, held inside the form
  push();
  beginClip();
  outline();
  endClip();
  for (let j = 1; j < shapes.length; j++) {
    line(shapes[j][0][0] * unit, shapes[j][0][1] * unit, shapes[j][1][0] * unit, shapes[j][1][1] * unit);
  }
  pop();
  outline();
  pop();
  noLoop();
}

function outline() {
  beginShape();
  for (let i = 0; i < lpts.length; i++) {
    vertex(lpts[i][0] * unit, lpts[i][1] * unit);
  }
  vertex(rpts[1][0] * unit, rpts[1][1] * unit);
  vertex(rpts[0][0] * unit, rpts[0][1] * unit);
  endShape(CLOSE);
}

function keyPressed() {
  // print files at 360 pixels to the inch: s the 8.5 in square, p a letter page with the square at the top
  if (key === 's' || key === 'p') {
    grid = false;
    pixelDensity(1);
    w = 3060;
    h = 3060;
    if (key === 'p') {
      h = 3960;
    }
    unit = w / gw;
    resizeCanvas(w, h);
    redraw();
    saveCanvas(tokenData.hash + (key === 'p' ? '-letter' : ''), 'png');
    pixelDensity(displayDensity());
    w = min(windowWidth, windowHeight * gw / gh);
    h = w * gh / gw;
    unit = w / gw;
    resizeCanvas(w, h);
    redraw();
  }
  if (key === 'g') {
    grid = !grid;
    redraw();
  }
}

class Random {
  constructor(hash) {
    this.useA = false;
    let sfc32 = function (uint128Hex) {
      let a = parseInt(uint128Hex.substr(0, 8), 16);
      let b = parseInt(uint128Hex.substr(8, 8), 16);
      let c = parseInt(uint128Hex.substr(16, 8), 16);
      let d = parseInt(uint128Hex.substr(24, 8), 16);
      return function () {
        a |= 0;
        b |= 0;
        c |= 0;
        d |= 0;
        let t = (((a + b) | 0) + d) | 0;
        d = (d + 1) | 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) | 0;
        c = (c << 21) | (c >>> 11);
        c = (c + t) | 0;
        return (t >>> 0) / 4294967296;
      };
    };
    this.prngA = new sfc32(hash.substr(2, 32));
    this.prngB = new sfc32(hash.substr(34, 32));
    for (let i = 0; i < 1e6; i += 2) {
      this.prngA();
      this.prngB();
    }
  }
  random_dec() {
    this.useA = !this.useA;
    return this.useA ? this.prngA() : this.prngB();
  }
  random_num(a, b) {
    return a + (b - a) * this.random_dec();
  }
  random_int(a, b) {
    return Math.floor(this.random_num(a, b + 1));
  }
  random_bool(p) {
    return this.random_dec() < p;
  }
  random_choice(list) {
    return list[this.random_int(0, list.length - 1)];
  }
}
