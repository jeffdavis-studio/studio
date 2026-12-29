let R, w, h, unit, size, du, dv, turn, flipu, flipv, opp, sl, bow, lines;
let c, k, cx, cy, r, lpts, rpts, side, stepped, span, full, n, step, shapes, colors;
let palette = [[0, 86, 93], [13, 100, 99], [21, 100, 99], [28, 100, 98], [34, 100, 99], [40, 100, 100], [45, 100, 100], [51, 100, 100], [56, 100, 100], [72, 100, 97], [81, 100, 92], [91, 100, 85], [130, 84, 80], [155, 80, 83], [182, 86, 88], [190, 100, 96], [195, 94, 94], [200, 93, 91], [203, 100, 86], [208, 100, 83], [213, 100, 78], [230, 73, 69], [249, 57, 70], [269, 57, 69], [286, 56, 68], [309, 64, 70], [324, 74, 83]];
let paper = [249, 247, 244];
let opacity = 0.9;
let gw = 54;
let gh = 54;
let cap = 4;
let marginx = 9;
let marginy = 9;
let rise = 2;
let sizes = [[24, 24], [28, 20], [20, 28], [32, 18], [18, 32], [36, 16], [16, 36]];
let grid = false;
// the number of pieces, a weight for one, two, three and four
let pone = 3;
let ptwo = 8;
let pthree = 9;
let pfour = 10;

function setup() {
  R = new Random(tokenData.hash);
  w = min(windowWidth, windowHeight * gw / gh);
  h = w * gh / gw;
  unit = w / gw;
  createCanvas(windowWidth, windowHeight);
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
    let pick = R.random_num(0, pone + ptwo + pthree + pfour);
    if (pick >= pone) {
      lines = 1;
    }
    if (pick >= pone + ptwo) {
      lines = 2;
    }
    if (pick >= pone + ptwo + pthree) {
      lines = 3;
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

  // a color for each piece, drawn from R after the form so a color rule can never move a form
  // positions 1 to the palette's length along the strip, 0 a blank piece; the base is in every form
  // the odds, each written once: the color type for each number of pieces, a weight for mono, similar and contrast
  let monotwo = 6;
  let similartwo = 5;
  let contrasttwo = 20;
  let monothree = 5;
  let similarthree = 1;
  let contrastthree = 20;
  let monofour = 3;
  let similarfour = 5;
  let contrastfour = 7;
  // how often a form of three or four pieces has a blank piece when its color type has not decided it; mono and four-piece contrast always have one
  let blanks = 0.2;
  // how often a blank piece takes the base color
  let takebase = 0.7;
  let base = R.random_int(1, palette.length);
  // the color type, one pick by the weights for the number of pieces
  let wmono = monotwo;
  let wsimilar = similartwo;
  let wcontrast = contrasttwo;
  if (shapes.length === 3) {
    wmono = monothree;
    wsimilar = similarthree;
    wcontrast = contrastthree;
  }
  if (shapes.length === 4) {
    wmono = monofour;
    wsimilar = similarfour;
    wcontrast = contrastfour;
  }
  let kind = 'one';
  if (shapes.length > 1) {
    let type = R.random_num(0, wmono + wsimilar + wcontrast);
    kind = 'similar';
    if (type < wmono) {
      kind = 'mono';
    }
    if (type >= wmono + wsimilar && wcontrast > 0) {
      kind = 'contrast';
    }
  }
  // a split takes the colors either side of the complement, and both must still have a complement themselves: bases 2 to 7 and 16 to 21
  let split = (base > 1 && base < 8) || (base > 15 && base < 8 + 14);
  // a blank piece: mono always has one, and so does contrast on four pieces where the base has a split; the rest of three or four pieces have one that often, two pieces never
  let blank = kind === 'mono' || (kind === 'contrast' && shapes.length === 4 && split);
  if (!blank && shapes.length > 2) {
    blank = R.random_bool(blanks);
  }
  // the pieces left to color
  let count = shapes.length;
  if (blank) {
    count--;
  }
  // the wall: a run or a neighbor stays on one side of it, and the wall color itself can end one on either side
  let wall = 9;
  let first = 1;
  let last = palette.length;
  if (base < wall) {
    last = wall;
  }
  if (base > wall) {
    first = wall;
  }
  if (base === wall) {
    if (R.random_bool(0.5)) {
      last = wall;
    } else {
      first = wall;
    }
  }
  // round the back: the open end of the base's side carries on past the end of the strip as far as the wall again, counted as if 1 followed 27
  let before = first;
  let after = last;
  if (first === 1) {
    before = wall - palette.length;
  }
  if (last === palette.length) {
    after = wall + palette.length;
  }
  // the complement, your eight pairs: the color 14 along, 1-15 to 8-22; yellow and its old partner, 10 to 14 and 24 on, have none
  let comp = 0;
  if (base <= 8) {
    comp = base + 14;
  }
  if (base > 14 && base <= 8 + 14) {
    comp = base - 14;
  }
  // contrast is the complement on two colors and the split on three, where the base has one; a form that cannot have it is similar
  if (kind === 'contrast' && ((count === 2 && comp === 0) || (count > 2 && !split))) {
    kind = 'similar';
  }
  // the colors: mono and one color are the base on every colored piece
  let picks = [];
  for (let i = 0; i < count; i++) {
    picks.push(base);
  }
  // similar, two colors: a neighbor two to seven steps from the base on its side of the wall, round the back too; one even draw across the places there (up to six below, six above)
  if (kind === 'similar' && count === 2) {
    let below = min(6, max(0, base - before - 1));
    let above = min(6, max(0, after - base - 1));
    let far = R.random_int(1, below + above);
    picks = [base, base - 1 - far];
    if (far > below) {
      picks = [base, base + 1 + far - below];
    }
  }
  // similar, three colors two steps apart, round the back too; four colors at single steps, never round the back, so 27 and 1 are never in one form
  if (kind === 'similar' && count > 2) {
    let apart = 2;
    let low = before;
    let high = after;
    if (count === 4) {
      apart = 1;
      low = first;
      high = last;
    }
    let spot = R.random_int(max(0, ceil((base + (count - 1) * apart - high) / apart)), min(count - 1, floor((base - low) / apart)));
    picks = [];
    for (let i = 0; i < count; i++) {
      picks.push(base + (i - spot) * apart);
    }
  }
  // contrast: the complement, or the split side by side with the base at either end
  if (kind === 'contrast' && count === 2) {
    picks = [base, comp];
  }
  if (kind === 'contrast' && count === 3) {
    picks = [base, comp - 1, comp + 1];
    if (R.random_bool(0.5)) {
      picks = [comp - 1, comp + 1, base];
    }
  }
  // past the end each color is the one it is: 28 is 1, 0 is 27
  for (let i = 0; i < count; i++) {
    picks[i] = (picks[i] + palette.length - 1) % palette.length + 1;
  }
  // across the pieces in either direction
  if (R.random_bool(0.5)) {
    picks.reverse();
  }
  // the blank: first or last, and with two colors also between them
  // blank or base: unless the form is mono its piece takes the base color that often; with three colors it goes in next to the base piece
  if (blank) {
    let place = 0;
    if (count === 2) {
      place = R.random_int(0, count);
    } else {
      place = count * R.random_int(0, 1);
    }
    let piece = 0;
    if (kind !== 'mono' && R.random_bool(takebase)) {
      piece = base;
      if (count === 3) {
        place = picks.indexOf(base);
      }
    }
    picks.splice(place, 0, piece);
  }
  // each piece its color
  colors = [];
  for (let j = 0; j < picks.length; j++) {
    colors.push([]);
    if (picks[j] > 0) {
      colors[j] = palette[picks[j] - 1];
    }
  }
  window.$features = {
    'Date': new Date(Date.UTC(2027, 0, 1 + Number(tokenData.tokenId) % 1000000)).toLocaleDateString('en-US',
      { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })
  };
}

function draw() {
  // paper on screen
  colorMode(RGB);
  background(paper);
  translate(floor((width - w) / 2), floor((height - h) / 2));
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
  colorMode(HSB);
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
  // pieces and dividing lines, held inside the form
  push();
  beginClip();
  outline();
  endClip();
  noStroke();
  for (let j = 0; j < shapes.length; j++) {
    if (colors[j].length > 0) {
      fill(colors[j][0], colors[j][1], colors[j][2], opacity);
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

function windowResized() {
  w = min(windowWidth, windowHeight * gw / gh);
  h = w * gh / gw;
  unit = w / gw;
  resizeCanvas(windowWidth, windowHeight);
  redraw();
}

function keyPressed() {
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
