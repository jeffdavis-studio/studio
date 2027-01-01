let R, w, unit, dx, dy, turn, flipx, flipy, oppstyle, sl, bow, maxslant, shape;
let c, k, cx, cy, r, a0, a1, da, lpts, rpts, pts, x0, x1, y0, y1, divside, stepped, span, n, step, shapes;
let basecol, kind, type, split, blank, numcolors, comp;
let colors, lowcol, highcol, fills;
let palette = [[2, 89, 94], [13, 100, 99], [21, 100, 99], [28, 100, 98], [34, 100, 99], [40, 100, 100], [45, 100, 100], [51, 100, 100], [56, 100, 100], [72, 100, 97], [81, 100, 92], [91, 100, 85], [130, 84, 80], [155, 80, 83], [182, 86, 88], [190, 100, 96], [195, 94, 94], [200, 93, 91], [203, 100, 86], [208, 100, 83], [213, 100, 78], [230, 73, 69], [249, 57, 70], [269, 57, 69], [286, 56, 68], [309, 64, 70], [324, 74, 83]];
let paper = [36, 2, 98];
let opacity = 0.9;
let grid = 54;
let margin = 9;
let rise = 2;
let sizes = [[24, 24], [28, 20], [20, 28], [32, 18], [18, 32], [36, 16], [16, 36]];
let shapeweights = [3, 8, 9, 10];
let monoweights = [1, 6, 5, 3];
let similarweights = [0, 5, 1, 5];
let contrastweights = [0, 20, 20, 7];
let blankprob = 0.2;
let baseprob = 0.7;

function setup() {
  R = new Random(tokenData.hash);
  w = min(windowWidth, windowHeight);
  unit = w / grid;
  createCanvas(windowWidth, windowHeight);
  noFill();
  strokeCap(SQUARE);
  strokeJoin(MITER);
  [dx, dy] = R.random_choice(sizes);
  turn = R.random_bool(0.5);
  if (turn) {
    [dx, dy] = [dy, dx];
  }
  flipx = R.random_bool(0.5);
  flipy = R.random_bool(0.5);
  oppstyle = R.random_int(0, 2);
  maxslant = min(4, floor(dx / 6));
  if (oppstyle > 0) {
    maxslant = min(maxslant, ceil((dx - 432 / dy) / 2) - 1);
  }
  n = 1;
  bow = false;
  sl = 0;
  while (n === 1 && !bow && sl === 0) {
    shape = R.random_num(0, shapeweights[0] + shapeweights[1] + shapeweights[2] + shapeweights[3]);
    if (shape >= shapeweights[0]) {
      n = 2;
    }
    if (shape >= shapeweights[0] + shapeweights[1]) {
      n = 3;
    }
    if (shape >= shapeweights[0] + shapeweights[1] + shapeweights[2]) {
      n = 4;
    }
    bow = R.random_bool(0.4);
    if (dx / 2 + rise > grid / 2 - margin) {
      bow = false;
    }
    if (R.random_bool(0.5)) {
      sl = 2 * R.random_int(1, maxslant);
    }
  }
  lpts = [[0, 0], [sl, dy]];
  if (bow) {
    c = dist(0, 0, sl, dy);
    k = (c * c / 4 - rise * rise) / (2 * rise * c);
    cx = sl / 2 + k * dy;
    cy = dy / 2 - k * sl;
    r = dist(0, 0, cx, cy);
    a0 = atan2(0 - cy, 0 - cx);
    da = atan2(dy - cy, sl - cx) - a0;
    if (da > PI) {
      da = da - TWO_PI;
    }
    lpts = [];
    for (let i = 0; i <= 48; i++) {
      lpts.push([cx + r * cos(a0 + da * i / 48), cy + r * sin(a0 + da * i / 48)]);
    }
  }
  rpts = [[dx, 0], [dx, dy]];
  if (oppstyle === 1) {
    rpts = [[dx - sl, 0], [dx, dy]];
  }
  if (oppstyle === 2) {
    rpts = [[dx, 0], [dx - sl, dy]];
  }
  divside = R.random_int(0, 3);
  if (bow && divside === 0) {
    divside = R.random_int(1, 3);
  }
  stepped = R.random_bool(0.5);
  span = dy;
  if (divside < 2) {
    span = dx - sl;
    if (oppstyle === 2) {
      span = dx - 2 * sl;
    }
  }
  step = 4;
  if (n > 1 && stepped) {
    n = min(n, floor(span / step / 2) + 1);
  }
  if (n > 1 && !stepped) {
    if (n > 2 && (span % n !== 0 || (span / n < 4 && (dx > 16 || divside > 1) && (dy > 16 || divside < 2)))) {
      n = 7 - n;
    }
    if (span % n !== 0 || (span / n < 4 && (dx > 16 || divside > 1) && (dy > 16 || divside < 2))) {
      n = 2;
    }
    step = span / n;
  }
  shapes = [];
  for (let j = 0; j < n; j++) {
    pts = [];
    if (divside === 0) {
      pts.push([lpts[0][0] + j * step, 0]);
      pts.push([lpts[1][0] + j * step, dy]);
      if (j < n - 1) {
        pts.push([lpts[1][0] + (j + 1) * step, dy]);
        pts.push([lpts[0][0] + (j + 1) * step, 0]);
      } else {
        pts.push([rpts[1][0], dy]);
        pts.push([rpts[0][0], 0]);
      }
    }
    if (divside === 1) {
      pts.push([rpts[0][0] - j * step, 0]);
      pts.push([rpts[1][0] - j * step, dy]);
      if (j < n - 1) {
        pts.push([rpts[1][0] - (j + 1) * step, dy]);
        pts.push([rpts[0][0] - (j + 1) * step, 0]);
      } else {
        for (let i = lpts.length - 1; i >= 0; i--) {
          pts.push(lpts[i]);
        }
      }
    }
    if (divside > 1) {
      y0 = j * step;
      y1 = (j + 1) * step;
      if (j === n - 1) {
        y1 = dy;
      }
      if (divside === 3) {
        y0 = dy - y0;
        y1 = dy - y1;
      }
      x0 = rpts[0][0] + (rpts[1][0] - rpts[0][0]) * y0 / dy;
      x1 = rpts[0][0] + (rpts[1][0] - rpts[0][0]) * y1 / dy;
      if (bow) {
        a0 = PI - asin((y0 - cy) / r);
        a1 = PI - asin((y1 - cy) / r);
        pts.push([cx + r * cos(a0), y0]);
        pts.push([x0, y0]);
        pts.push([x1, y1]);
        for (let i = 0; i < 48; i++) {
          pts.push([cx + r * cos(a1 + (a0 - a1) * i / 48), cy + r * sin(a1 + (a0 - a1) * i / 48)]);
        }
      } else {
        pts.push([sl * y0 / dy, y0]);
        pts.push([x0, y0]);
        pts.push([x1, y1]);
        pts.push([sl * y1 / dy, y1]);
      }
    }
    shapes.push(pts);
  }
  basecol = R.random_int(1, palette.length);
  type = R.random_num(0, monoweights[n - 1] + similarweights[n - 1] + contrastweights[n - 1]);
  kind = 'similar';
  if (type < monoweights[n - 1]) {
    kind = 'mono';
  }
  if (type >= monoweights[n - 1] + similarweights[n - 1]) {
    kind = 'contrast';
  }
  split = (basecol > 1 && basecol < 8) || (basecol > 15 && basecol < 8 + 14);
  blank = (kind === 'mono' && n > 1) || (kind === 'contrast' && n === 4 && split);
  if (!blank && n > 2) {
    blank = R.random_bool(blankprob);
  }
  numcolors = n;
  if (blank) {
    numcolors = n - 1;
  }
  lowcol = 9;
  highcol = 9 + palette.length;
  if (basecol < 9 || (basecol === 9 && R.random_bool(0.5))) {
    lowcol = 9 - palette.length;
    highcol = 9;
  }
  comp = 0;
  if (basecol <= 8) {
    comp = basecol + 14;
  }
  if (basecol > 14 && basecol <= 8 + 14) {
    comp = basecol - 14;
  }
  if (kind === 'contrast' && ((numcolors === 2 && comp === 0) || (numcolors > 2 && !split))) {
    kind = 'similar';
  }
  colors = [];
  for (let i = 0; i < numcolors; i++) {
    colors.push(basecol);
  }
  if (kind === 'similar' && numcolors === 2) {
    let below = min(6, max(0, basecol - lowcol - 1));
    let above = min(6, max(0, highcol - basecol - 1));
    let choice = R.random_int(1, below + above);
    colors = [basecol, basecol - 1 - choice];
    if (choice > below) {
      colors = [basecol, basecol + 1 + choice - below];
    }
  }
  if (kind === 'similar' && numcolors > 2) {
    let spacing = 2;
    if (numcolors === 4) {
      spacing = 1;
      lowcol = max(lowcol, 1);
      highcol = min(highcol, palette.length);
    }
    let choice = R.random_int(max(0, ceil((basecol + (numcolors - 1) * spacing - highcol) / spacing)), min(numcolors - 1, floor((basecol - lowcol) / spacing)));
    for (let i = 0; i < numcolors; i++) {
      colors[i] = basecol + (i - choice) * spacing;
    }
  }
  if (kind === 'contrast' && numcolors === 2) {
    colors = [basecol, comp];
  }
  if (kind === 'contrast' && numcolors === 3) {
    colors = [basecol, comp - 1, comp + 1];
    if (R.random_bool(0.5)) {
      colors = [comp - 1, comp + 1, basecol];
    }
  }
  for (let i = 0; i < numcolors; i++) {
    colors[i] = (colors[i] + palette.length - 1) % palette.length + 1;
  }
  if (R.random_bool(0.5)) {
    colors.reverse();
  }
  if (blank) {
    let location = 0;
    if (numcolors === 2) {
      location = R.random_int(0, numcolors);
    } else {
      location = numcolors * R.random_int(0, 1);
    }
    if (kind !== 'mono' && R.random_bool(baseprob)) {
      if (numcolors === 3) {
        location = colors.indexOf(basecol);
      }
      colors.splice(location, 0, basecol);
    } else {
      colors.splice(location, 0, 0);
    }
  }
  fills = [];
  for (let j = 0; j < colors.length; j++) {
    fills.push([]);
    if (colors[j] > 0) {
      fills[j] = palette[colors[j] - 1];
    }
  }
  window.$features = {
    'Date': new Date(Date.UTC(2027, 0, 1 + Number(tokenData.tokenId) % 1000000)).toLocaleDateString('en-US',
      { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })
  };
}

function draw() {
  colorMode(HSB);
  background(paper);
  translate(floor((width - w) / 2), floor((height - w) / 2));
  strokeWeight(unit / 2);
  translate(w / 2, w / 2);
  if (turn) {
    rotate(HALF_PI);
  }
  if (flipx) {
    scale(-1, 1);
  }
  if (flipy) {
    scale(1, -1);
  }
  translate(-dx * unit / 2, -dy * unit / 2);
  noStroke();
  for (let j = 0; j < shapes.length; j++) {
    if (fills[j].length > 0) {
      fill(fills[j][0], fills[j][1], fills[j][2], opacity);
      beginShape();
      for (let i = 0; i < shapes[j].length; i++) {
        vertex(shapes[j][i][0] * unit, shapes[j][i][1] * unit);
      }
      endShape(CLOSE);
    }
  }
  stroke(0);
  for (let j = 1; j < shapes.length; j++) {
    line(shapes[j][0][0] * unit, shapes[j][0][1] * unit, shapes[j][1][0] * unit, shapes[j][1][1] * unit);
  }
  noFill();
  beginShape();
  for (let i = 0; i < lpts.length; i++) {
    vertex(lpts[i][0] * unit, lpts[i][1] * unit);
  }
  vertex(rpts[1][0] * unit, rpts[1][1] * unit);
  vertex(rpts[0][0] * unit, rpts[0][1] * unit);
  endShape(CLOSE);
  noLoop();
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
