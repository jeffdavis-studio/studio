let R, w, h, unit, size, bw, bh, du, dv, turn, flipu, flipv, sl, bow, c, k, rise, opp, side, stepped, span, full, n, step, lines, lpts, cpts, rpts, cx, cy, r, shapes;
let gw = 24;
let gh = 18;
let cap = 4;
let marginx = 4;
let marginy = 3;
let grid = false;

function setup() {
  R = new Random(tokenData.hash);
  w = min(windowWidth, (windowHeight * gw) / gh);
  h = (w * gh) / gw;
  unit = w / gw;
  createCanvas(w, h);
  noFill();
  strokeCap(ROUND);
  strokeJoin(ROUND);

  // base rectangle, whole units: for each short side from 6 to 10, the longest
  // side that keeps the area at 100 or less. No length is used twice.
  // The two that fit tall inside the margin can also stand tall.
  size = R.random_choice([
    [10, 10],
    [11, 9],
    [9, 11],
    [12, 8],
    [8, 12],
    [14, 7],
    [16, 6],
  ]);
  bw = size[0];
  bh = size[1];

  // the pair of sides that can change: left and right, or top and bottom when turned
  turn = R.random_bool(0.5);
  du = bw;
  dv = bh;
  if (turn) {
    du = bh;
    dv = bw;
  }
  flipu = R.random_bool(0.5);
  flipv = R.random_bool(0.5);

  // 0 to 3 dividing lines (none one time in three), and one side: slant and bow,
  // either can be absent.
  // A bow only goes outward. At least one change from the base rectangle:
  // with no line, no bow and no slant, all three are drawn again.
  lines = 0;
  bow = false;
  sl = 0;
  while (lines == 0 && !bow && sl == 0) {
    lines = 0;
    if (R.random_bool(2 / 3)) {
      lines = R.random_int(1, cap - 1);
    }
    bow = R.random_bool(0.4);
    // no curve if it would enter the margin: 4 units left and right
    // (the widest form is 16), 3 units top and bottom
    if (du / 2 + 1 > (turn ? gh / 2 - marginy : gw / 2 - marginx)) {
      bow = false;
    }
    if (R.random_bool(0.5)) {
      sl = R.random_int(1, min(4, floor(du / 3)));
    }
  }
  c = dist(0, 0, sl, dv);
  rise = 0;
  k = 0;
  if (bow) {
    rise = 1;
    k = (c * c / 4 - rise * rise) / (2 * rise * c);
  }

  // opposite side: 0 untouched, 1 parallel (same line shifted), 2 mirrored
  opp = R.random_int(0, 2);

  // the changed side as points, in units. An arc rises a whole number of units
  // from the side; its center is k side lengths from the middle of the side.
  lpts = [];
  if (bow) {
    cx = sl / 2 + k * dv;
    cy = dv / 2 - k * sl;
    let a0 = atan2(0 - cy, 0 - cx);
    let da = atan2(dv - cy, sl - cx) - a0;
    if (da > PI) {
      da -= TWO_PI;
    }
    if (da < -PI) {
      da += TWO_PI;
    }
    r = dist(0, 0, cx, cy);
    for (let i = 0; i <= 48; i++) {
      lpts.push([cx + r * cos(a0 + (da * i) / 48), cy + r * sin(a0 + (da * i) / 48)]);
    }
  } else {
    lpts.push([0, 0]);
    lpts.push([sl, dv]);
  }

  // the opposite side. One curve at most in a drawing:
  // a bowed side is copied across as its straight line.
  cpts = lpts;
  if (bow) {
    cpts = [
      [0, 0],
      [sl, dv],
    ];
  }
  rpts = [];
  if (opp == 0) {
    rpts.push([du, 0]);
    rpts.push([du, dv]);
  }
  for (let i = 0; i < cpts.length; i++) {
    if (opp == 1) {
      rpts.push([cpts[i][0] + du - sl, cpts[i][1]]);
    }
    if (opp == 2) {
      rpts.push([du - cpts[i][0], cpts[i][1]]);
    }
  }

  // subdivision: one side slides into the form, leaving 0 to 3 dividing lines,
  // either equal pieces or steps of 1 or 2 units from that side
  side = R.random_int(0, 3);
  if (bow && side == 0) {
    side = R.random_int(1, 3);
  }
  stepped = R.random_bool(0.5);
  // the distance the sliding side can travel. Across a slanted form it is
  // measured along the short edge, so halves, thirds, quarters and the
  // halfway mark all sit on the short edge.
  span = dv;
  full = dv;
  if (side < 2) {
    full = du;
    span = du - sl;
    if (opp == 2) {
      span = du - 2 * sl;
    }
  }
  // equal pieces: the units have to allow it. Thirds that do not fit try
  // quarters, quarters try thirds, and after that halves.
  n = lines + 1;
  if (n > 2 && (span % n != 0 || (span / n < 2 && full > 8))) {
    n = 7 - n;
  }
  if (span % n != 0 || (span / n < 2 && full > 8)) {
    n = 2;
  }
  // an odd distance has no halves: steps instead
  if (span % n != 0) {
    stepped = true;
  }
  // steps: one unit only when the whole form is 8 units or less in that
  // direction, and they can reach the halfway mark but never cross it
  step = 2;
  if (full <= 8) {
    step = R.random_int(1, 2);
  }
  if (span < 4) {
    step = 1;
  }
  if (lines > 0 && stepped) {
    lines = min(lines, floor(span / step / 2));
  }
  if (lines > 0 && !stepped) {
    step = span / n;
    lines = n - 1;
  }

  // every piece as its own closed shape, in units. Each one starts at the
  // sliding side and its first two points are the edge it shares with the
  // piece before it.
  shapes = [];
  for (let j = 0; j <= lines; j++) {
    let s = [];
    // sliding across: between two copies of the side that slid
    if (side == 0) {
      s.push([lpts[0][0] + j * step, 0]);
      s.push([lpts[1][0] + j * step, dv]);
      if (j < lines) {
        s.push([lpts[1][0] + (j + 1) * step, dv]);
        s.push([lpts[0][0] + (j + 1) * step, 0]);
      } else {
        s.push([rpts[1][0], dv]);
        s.push([rpts[0][0], 0]);
      }
    }
    if (side == 1) {
      s.push([rpts[0][0] - j * step, 0]);
      s.push([rpts[1][0] - j * step, dv]);
      if (j < lines) {
        s.push([rpts[1][0] - (j + 1) * step, dv]);
        s.push([rpts[0][0] - (j + 1) * step, 0]);
      } else {
        for (let i = lpts.length - 1; i >= 0; i--) {
          s.push(lpts[i]);
        }
      }
    }
    // sliding down or up: a band from height v0 to height v1
    if (side > 1) {
      let v0 = j * step;
      let v1 = (j + 1) * step;
      if (j == lines) {
        v1 = dv;
      }
      if (side == 3) {
        v0 = dv - v0;
        v1 = dv - v1;
      }
      // the opposite side at each height
      let x0 = du;
      let x1 = du;
      if (opp == 1) {
        x0 = du - sl + (sl * v0) / dv;
        x1 = du - sl + (sl * v1) / dv;
      }
      if (opp == 2) {
        x0 = du - (sl * v0) / dv;
        x1 = du - (sl * v1) / dv;
      }
      // the changed side between the two heights: the same arc, or the line
      if (bow) {
        let a0 = PI - asin((v0 - cy) / r);
        let a1 = PI - asin((v1 - cy) / r);
        s.push([cx + r * cos(a0), v0]);
        s.push([x0, v0]);
        s.push([x1, v1]);
        for (let i = 0; i < 48; i++) {
          s.push([cx + r * cos(a1 + ((a0 - a1) * i) / 48), cy + r * sin(a1 + ((a0 - a1) * i) / 48)]);
        }
      } else {
        s.push([(sl * v0) / dv, v0]);
        s.push([x0, v0]);
        s.push([x1, v1]);
        s.push([(sl * v1) / dv, v1]);
      }
    }
    shapes.push(s);
  }

  window.$features = {
    Size: bw + ' x ' + bh,
    Slant: sl,
    Bow: rise,
    Opposite: ['Straight', 'Parallel', 'Mirrored'][opp],
    Division: lines == 0 ? 'None' : stepped ? 'Steps' : 'Equal',
    Shapes: lines + 1,
    Date: new Date(Date.UTC(2027, 0, 1 + tokenData.tokenId % 1000000)).toLocaleDateString('en-US', {timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric'}),
  };
}

function draw() {
  background(250);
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
  stroke(70);
  strokeWeight(unit / 12);
  push();
  translate(w / 2, h / 2);
  if (turn) {
    rotate(HALF_PI);
  }
  scale(flipu ? -1 : 1, flipv ? -1 : 1);
  translate((-du * unit) / 2, (-dv * unit) / 2);

  // the dividing lines: the first edge of every shape after the first,
  // held inside the form
  drawingContext.save();
  drawingContext.beginPath();
  for (let i = 0; i < lpts.length; i++) {
    drawingContext.lineTo(lpts[i][0] * unit, lpts[i][1] * unit);
  }
  for (let i = rpts.length - 1; i >= 0; i--) {
    drawingContext.lineTo(rpts[i][0] * unit, rpts[i][1] * unit);
  }
  drawingContext.closePath();
  drawingContext.clip();
  for (let j = 1; j < shapes.length; j++) {
    line(shapes[j][0][0] * unit, shapes[j][0][1] * unit, shapes[j][1][0] * unit, shapes[j][1][1] * unit);
  }
  drawingContext.restore();

  // the form
  beginShape();
  for (let i = 0; i < lpts.length; i++) {
    vertex(lpts[i][0] * unit, lpts[i][1] * unit);
  }
  for (let i = rpts.length - 1; i >= 0; i--) {
    vertex(rpts[i][0] * unit, rpts[i][1] * unit);
  }
  endShape(CLOSE);
  pop();
  noLoop();
}

function keyPressed() {
  if (key === 's') {
    saveCanvas(tokenData.hash, 'png');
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
