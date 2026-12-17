// Sample token hash (comment out for Art Blocks deployment)
let tokenData = { hash: "0x" };
for (let i = 0; i < 64; i++) {
  tokenData.hash = tokenData.hash + (Math.floor(Math.random() * 16)).toString(16);
}

let R, w, h, sd, topic, sub, shape, comp, ci, cReversed, c1, c2, config, candidates, tested, tover, treqs, chosen, turn, picked;
// Test mode. All four null = the full pipeline.
// testMethod: a method name or a list of names (repeat a name to weight it); skips topics.
let testMethod = null;
// testShape: "Line", "Circle", "Square" or "Triangle" for testMethod and testCases.
let testShape = null;
// testSubtopic: holds the full pipeline to one subtopic.
let testSubtopic = null;
// testCases: a list of { methods, config }; one is drawn per refresh and its config is demanded.
// Takes precedence over testMethod. Duo alone: let testCases = [{ methods: ["duo"], config: {} }];
let testCases = null;
let topics = [
  ["Balance", "Repetition", "Structure", "Proportion", "Symmetry", "Asymmetry", "Diversity"],
  ["Color", "Hue", "Value", "Saturation", "Mixture", "Gradation", "Harmony"],
  ["Contrast", "Shape", "Size", "Color", "Quantity", "Position", "Orientation"],
  ["Emphasis", "Focus", "Anomaly", "Scale", "Concentration", "Isolation", "Hierarchy"],
  ["Movement", "Direction", "Rotation", "Speed", "Growth", "Progression", "Rhythm"],
  ["Space", "Figure/Ground", "Overlapping", "Diminution", "Perspective", "Volume", "Ambiguity"]
];
let shapes = ["Line", "Circle", "Square", "Triangle"];
let colors = [["#f21424", "#ffd7d7"], ["#f23f08", "#ffe9ef"], ["#a3131d", "#ed1423"], ["#f21100", "#ff7e1d"], ["#ed1140", "#ff681d"], ["#ff2d0a", "#ff0a95"], ["#f72300", "#c7ddd6"], ["#ec1e24", "#2a2a73"], ["#ed4518", "#073154"], ["#f23300", "#0b2f96"], ["#ef3011", "#0055ba"], ["#fc433f", "#1c83b7"], ["#f2400f", "#8fcae2"], ["#ef2d18", "#d1e5ec"], ["#ff9797", "#223896"], ["#ffcbcb", "#1783bf"], ["#e51322", "#a31667"], ["#ff1e00", "#d30083"], ["#ea1a0a", "#e5b3e1"], ["#f2412f", "#c2c8cc"], ["#ffddd9", "#a9b2b5"], ["#e2005c", "#ffdee2"], ["#ed0088", "#f43f1c"], ["#ffa6d5", "#f45608"], ["#ffb6c2", "#ff6e00"], ["#ffc7de", "#ff6464"], ["#fcb9d0", "#d14b00"], ["#ff78a2", "#ffbc15"], ["#ffcad2", "#ffd400"], ["#ffcad2", "#37563f"], ["#ff4367", "#c0d8c3"], ["#a30527", "#b2d4d6"], ["#ffc5cd", "#071087"], ["#d80053", "#1542ff"], ["#f92366", "#2ba0e2"], ["#ff3b6e", "#81aee2"], ["#ffc9d1", "#1313a5"], ["#b20b1b", "#bfcce8"], ["#f94600", "#ff7f00"], ["#ff4800", "#ffb600"], ["#f44022", "#ffce00"], ["#ff6e00", "#fff2c7"], ["#ed4518", "#1a3328"], ["#ff5c50", "#00443a"], ["#ff9700", "#95c6d1"], ["#ff8500", "#c7dce0"], ["#ff9100", "#ff7381"], ["#f66951", "#ffd9f1"], ["#f9d9d9", "#1313a5"], ["#e84534", "#6579ba"], ["#f45c21", "#c5d8f0"], ["#fc4f1a", "#ceceef"], ["#fff2ca", "#0f296d"], ["#fde166", "#5091cd"], ["#fddb00", "#94c5d0"], ["#ffd939", "#303135"], ["#ffff00", "#bdbdc1"], ["#f4ff15", "#d9d9dd"], ["#a7ce49", "#243d00"], ["#086600", "#5faf22"], ["#006d0d", "#e0edca"], ["#075113", "#0f265e"], ["#203a12", "#113170"], ["#01662c", "#3a78c1"], ["#273530", "#0d86c9"], ["#057f05", "#65a9e0"], ["#2e7c00", "#b0d0ea"], ["#c3ddde", "#3f5ba8"], ["#96b5b5", "#294c9b"], ["#b8d3d1", "#350c14"], ["#091828", "#003893"], ["#2f439a", "#08425b"], ["#112977", "#adcadb"], ["#62aedd", "#cbcfd1"], ["#0d296d", "#aa62b2"], ["#2c489d", "#efd5e7"], ["#001f6d", "#afafef"], ["#000d6b", "#dddde8"], ["#284bce", "#f4e9e9"], ["#2a2a73", "#deb2d3"], ["#250972", "#d4d5d8"], ["#8e9cef", "#e6e5ea"]];
// most lines a grid may draw along one axis, borders included
let gridmax = 24;
// largeShape: least allowed narrowest width over greatest distance across (a 2:1 ellipse scores 0.5 and fails)
let lsminwidth = 0.55;
// largeShape: lattice divisions per side; must be even so a centered shape lands on lattice lines
let lsunits = 16;
// A demanded setting gets this many plans from one method before the job passes to another.
let planmax = 80;
// Named stroke weights: width = unit / divisor.
let sweights = {
  thick: 4,
  heavy: 8,
  medium: 10,
  thin: 16,
  fine: 25,
  hairline: 120
};
// Clear space in stroke widths: 1.5 to the canvas edge, 2 between neighboring strokes.
let edgeclear = 1.5;
let interclear = 2;
// Per-shape limits: grid* for shapeGrid, the rest for shapeProgression.
let shapeCaps = {
  Line: { gridAllowsOutline: true, gridAllowsZeroMargin: true, minProgressionElements: 3, minExtendedElements: 4, extendedMaxK: function (nt) { return nt - 3; } },
  Circle: { gridAllowsOutline: true, gridAllowsZeroMargin: true, minProgressionElements: 2, minExtendedElements: 2, extendedMaxK: function (nt) { return floor(nt / 2); } },
  Square: { gridAllowsOutline: true, gridAllowsZeroMargin: false, minProgressionElements: 3, minExtendedElements: 4, extendedMaxK: function (nt) { return nt - 3; } },
  Triangle: { gridAllowsOutline: false, gridAllowsZeroMargin: true, minProgressionElements: 2, minExtendedElements: 2, extendedMaxK: function (nt) { return floor(nt / 2); } }
};

// METHODS
// Each method has five slots:
//   shapes:    the shapes it can draw
//   defaults:  its settings when nothing is asked
//   subtopics: the subtopics it serves and the settings each one pins (a list = several treatments)
//   plan:      takes (shape, config), makes every choice, returns { manifest, state }
//   render:    takes that state and draws it
// Chance settings: 0-1 is a probability, true/false forces it (see chance).
// Choice settings: "random", "any" (anything but "none"), "!value" (anything but value) or a named value (see resolveChoice).
// Every setting a subtopic pins must be in defaults and reported in the manifest as it finally stands.
// plan makes every random choice and render makes none, so a plan can be rolled again before anything is drawn.

let methods = {

  // SHAPE PROGRESSION: nested shapes stepping inward from a corner, an edge or the center
  //   colorScheme: single, binary (strict alternation) or gradient
  //   outline: chance of stroked shapes
  //   alignment: corner, center or edge
  //   elementChoices: how many nested shapes
  //   compression: f packs the shapes into the outer 1/f of the field
  //   range: how the outer shape meets the canvas (inset, touching, extended)
  shapeProgression: {
    shapes: ["Line", "Circle", "Square", "Triangle"],
    defaults: {
      colorScheme: "random",
      outline: 0.2,
      alignment: "random",
      elementChoices: [2, 3, 4, 6, 8],
      compression: [1, 2, 3, 4],
      range: "random"
    },
    subtopics: {
      "Hierarchy": { colorScheme: "gradient" }
    },
    plan: function(shape, config) {
      let scheme = resolveChoice(config.colorScheme, ["single", "binary", "gradient"]);
      let outline = chance(config.outline);
      // an outlined Line reads the same as a filled one
      if (shape === "Line") {
        outline = false;
      }
      // outlines are one color; filled shapes in one color would merge into a solid canvas
      if (outline) {
        scheme = "single";
      } else if (scheme === "single") {
        scheme = R.random_choice(["binary", "gradient"]);
      }
      let options = ["corner", "center", "edge"];
      if (shape === "Triangle") {
        options = ["corner", "edge"];
      } else if (shape === "Square") {
        options = ["corner", "center"];
      }
      let alignment = resolveChoice(config.alignment, options);
      // Line and Square look the same at edge and center; a Triangle needs its base on an edge
      if (shape === "Line" && alignment === "edge") {
        alignment = "center";
      }
      if (shape === "Square" && alignment === "edge") {
        alignment = "center";
      }
      if (shape === "Triangle" && alignment === "center") {
        alignment = "edge";
      }
      let corner = alignment === "corner";
      let edge = alignment === "edge";
      let nt = R.random_choice(config.elementChoices);
      if (nt < shapeCaps[shape].minProgressionElements) {
        nt = shapeCaps[shape].minProgressionElements;
      }
      // shapes sit one grid unit apart; compression sets how many units the field has
      let compression = R.random_choice(config.compression);
      let grid = nt * compression;
      let range = resolveChoice(config.range, ["touching", "inset", "extended"]);
      // flat-edged shapes need more elements for extended to read
      if (range === "extended" && nt < shapeCaps[shape].minExtendedElements) {
        nt = shapeCaps[shape].minExtendedElements;
        grid = nt * compression;
      }
      let positions = [];
      for (let i = 0; i < nt; i++) {
        positions.push(grid - i);
      }
      let units;
      if (range === "touching") {
        units = grid;
      } else if (range === "inset") {
        units = grid + R.random_int(1, max(1, ceil(nt / 2))) * compression;
      } else if (nt <= 2) {
        units = grid;
        range = "touching";
      } else {
        // k outer shapes run past the canvas edge
        let k = R.random_int(1, max(1, shapeCaps[shape].extendedMaxK(nt)));
        units = positions[k];
      }
      let sizes = [];
      for (let i = 0; i < nt; i++) {
        sizes.push(positions[i] / units);
      }
      let palette;
      if (scheme === "binary") {
        let start = R.random_bool(0.5);
        palette = [];
        for (let i = 0; i < nt; i++) {
          if ((i % 2 === 0) === start) {
            palette.push(c1);
          } else {
            palette.push(c2);
          }
        }
      } else {
        palette = buildColorPalette(scheme, nt);
      }
      // how fast neighboring outlines close on each other, per unit of size
      let shrink = 0.5;
      if (shape === "Triangle") {
        if (corner) {
          shrink = 1 / sqrt(2);
        } else {
          shrink = 1 / sqrt(5);
        }
      } else if (corner || edge) {
        shrink = 1;
      }
      // one weight for the whole progression, capped so two outlines one unit apart never nearly merge
      let swnames = ["medium", "thin", "fine", "hairline"];
      let sw = 0;
      let swname = null;
      if (outline) {
        sw = pickStrokeWidth(sd, swnames, sd * shrink / units);
        swname = "custom";
        for (let i = swnames.length - 1; i >= 0; i--) {
          if (strokeWidth(sd, swnames[i]) === sw) {
            swname = swnames[i];
          }
        }
      }
      return {
        manifest: {
          colorScheme: scheme,
          outline: outline,
          alignment: alignment,
          range: range,
          compression: compression
        },
        state: {
          scheme: scheme,
          outline: outline,
          alignment: alignment,
          range: range,
          compression: compression,
          nt: nt,
          palette: palette,
          sizes: sizes,
          sw: sw,
          swname: swname
        }
      };
    },

    render: function(p) {
      let corner = p.alignment === "corner";
      let edge = p.alignment === "edge";
      let sw = p.sw;
      print("Color Scheme:", p.scheme);
      print("Outline:", p.outline ? "Yes" : "No");
      print("Alignment:", p.alignment);
      print("Elements:", p.nt);
      print("Compression:", p.compression === 1 ? "None" : "×" + p.compression);
      print("Range:", p.range);
      if (p.outline) {
        print("Stroke:", p.swname);
      }
      for (let i = 0; i < p.nt; i++) {
        let sz = p.sizes[i];
        fill(p.palette[i]);
        if (p.outline) {
          // a stroke reaches sw/2 past its path, so pull or shift the shape to hide that at the canvas edge
          push();
          translate(sd / 2, sd / 2);
          if (shape === "Triangle") {
            if (corner) {
              translate(-sw / 2, -sw / 2);
            } else {
              translate(0, -sw);
            }
          } else if (corner && shape !== "Circle") {
            translate(-sw / 2, -sw / 2);
          } else {
            scale(1 - sw / sd);
          }
          translate(-sd / 2, -sd / 2);
          noFill();
          stroke(p.palette[i]);
          strokeWeight(sw);
        }
        // off-center Line, Circle and Square are drawn at twice the size, half off the canvas
        if (shape === "Line") {
          if (corner) {
            rect(-sd * sz, 0, 2 * sd * sz, sd);
          } else {
            rect(sd * (1 - sz) / 2, 0, sd * sz, sd);
          }
        } else if (shape === "Circle") {
          if (corner) {
            ellipse(0, 0, 2 * sd * sz);
          } else if (edge) {
            ellipse(sd / 2, 0, 2 * sd * sz);
          } else {
            ellipse(sd / 2, sd / 2, sd * sz);
          }
        } else if (shape === "Square") {
          if (corner) {
            rect(-sd * sz, -sd * sz, 2 * sd * sz, 2 * sd * sz);
          } else {
            rect(sd * (1 - sz) / 2, sd * (1 - sz) / 2, sd * sz, sd * sz);
          }
        } else if (corner) {
          // Triangle: base on the anchor edge, apex into the canvas; corner doubles the base only
          triangle(-sd * sz, 0, sd * sz, 0, 0, sd * sz);
        } else {
          triangle(sd * (1 - sz) / 2, 0, sd * (1 + sz) / 2, 0, sd / 2, sd * sz);
        }
        if (p.outline) {
          pop();
        }
      }
    }
  },

  // GRID: a lattice of lines in outer groups and inner cells. Every stroke is c1.
  //   layout: single (one group), linear (groups along one axis), stacked (groups on both axes, always inset)
  //   rangeMode: uniform (both axes share one edge state) or independent
  //   tbEdge, lrEdge: inset or touching, per axis; touching skips the outermost lines (hatched)
  //   spacing: even or variable cell sizes
  //   coverage: all, or scattered (each inner line has a 50% chance of removal)
  //   emphasis: none, anomaly (one line segment removed), focus (one filled cell), hierarchy (3-8 filled cells, each its own tone)
  grid: {
    shapes: ["Line", "Square"],
    defaults: {
      layout: "random",
      rangeMode: "random",
      tbEdge: "random",
      lrEdge: "random",
      spacing: "random",
      coverage: "random",
      emphasis: "random"
    },
    subtopics: {
      "Focus": { emphasis: "focus" },
      "Anomaly": { emphasis: "anomaly" },
      "Hierarchy": { emphasis: "hierarchy" }
    },
    plan: function(shape, config) {
      let layout = resolveChoice(config.layout, ["single", "linear", "stacked"]);
      let spacing = resolveChoice(config.spacing, ["even", "variable"]);
      let coverage = resolveChoice(config.coverage, ["all", "scattered"]);
      let emphasis = resolveChoice(config.emphasis, ["none", "anomaly", "focus", "hierarchy"]);
      // one missing segment is lost among scattered's missing lines
      if (coverage === "scattered" && emphasis === "anomaly") {
        emphasis = "none";
      }
      let rmode = resolveChoice(config.rangeMode, ["uniform", "independent"]);
      let tbedge, lredge;
      if (rmode === "uniform") {
        tbedge = R.random_choice(["inset", "touching"]);
        lredge = tbedge;
      } else {
        tbedge = resolveChoice(config.tbEdge, ["inset", "touching"]);
        lredge = resolveChoice(config.lrEdge, ["inset", "touching"]);
      }

      // gc, gr = groups across and down; ic, ir = cells across and down inside a group
      let gr, gc, ir, ic;
      if (layout === "single") {
        gr = 1;
        gc = 1;
      } else if (layout === "stacked") {
        gr = R.random_int(2, 4);
        gc = gr;
      } else if (R.random_bool(0.5)) {
        gr = 1;
        gc = R.random_int(2, 6);
      } else {
        gc = 1;
        gr = R.random_int(2, 6);
      }
      // at most gridmax lines per axis, group borders included
      let icmax = min(6, max(1, floor(gridmax / gc) - 1));
      let irmax = min(6, max(1, floor(gridmax / gr) - 1));
      ic = R.random_int(1, icmax);
      if (layout === "stacked") {
        ir = ic;
      } else {
        ir = R.random_int(1, irmax);
      }
      // never a single undivided cell
      if (ic === 1 && ir === 1) {
        if (layout === "stacked") {
          ic = R.random_int(2, icmax);
          ir = ic;
        } else if (R.random_bool(0.5)) {
          ic = R.random_int(2, icmax);
        } else {
          ir = R.random_int(2, irmax);
        }
      }

      // touching needs a single group on that axis and at least 3 cells
      if (gc > 1) {
        lredge = "inset";
      }
      if (gr > 1) {
        tbedge = "inset";
      }
      if (tbedge === "touching" && ir < 3) {
        tbedge = "inset";
      }
      if (lredge === "touching" && ic < 3) {
        lredge = "inset";
      }
      let tbhatched = tbedge === "touching";
      let lrhatched = lredge === "touching";

      // vm = left and right margin, hm = top and bottom margin
      let margins = [sd / 16, sd / 8];
      let vm = 0;
      if (!lrhatched) {
        vm = R.random_choice(margins);
      }
      let hm = 0;
      if (!tbhatched) {
        hm = R.random_choice(margins);
      }
      if (layout === "stacked") {
        hm = vm;
      }

      // cm, rm = gap between groups (one cell wide); the margin is never smaller than the gap
      let cm = (sd - 2 * vm) / (gc * ic + gc - 1);
      let rm = (sd - 2 * hm) / (gr * ir + gr - 1);
      if (gc > 1 && cm > vm && !lrhatched) {
        vm = cm;
      }
      if (gr > 1 && rm > hm && !tbhatched) {
        hm = rm;
      }
      cm = (sd - 2 * vm) / (gc * ic + gc - 1);
      rm = (sd - 2 * hm) / (gr * ir + gr - 1);
      let gw = (sd - 2 * vm - (gc - 1) * cm) / gc;
      let gh = (sd - 2 * hm - (gr - 1) * rm) / gr;

      let unit = min(gw / ic, gh / ir);
      let swname = R.random_choice(pickStrokeWeights(["thick", "heavy", "medium"], unit / sd));
      let sw = strokeWidth(unit, swname);

      // an inset margin leaves at least one stroke width clear at the canvas edge
      let mmin = sw * edgeclear;
      if (vm > 0 && vm < mmin) {
        vm = mmin;
      }
      if (hm > 0 && hm < mmin) {
        hm = mmin;
      }
      cm = (sd - 2 * vm) / (gc * ic + gc - 1);
      rm = (sd - 2 * hm) / (gr * ir + gr - 1);
      gw = (sd - 2 * vm - (gc - 1) * cm) / gc;
      gh = (sd - 2 * hm - (gr - 1) * rm) / gr;

      // every group uses the same cell widths and heights
      let cellw = [];
      if (spacing === "variable" && ic >= 2) {
        let props = distribute(ic);
        for (let k = 0; k < ic; k++) {
          cellw.push(props[k] * gw);
        }
      } else {
        for (let k = 0; k < ic; k++) {
          cellw.push(gw / ic);
        }
      }
      let cellh = [];
      if (spacing === "variable" && ir >= 2) {
        if (layout === "stacked" && ic === ir) {
          cellh = cellw.slice();
        } else {
          let props = distribute(ir);
          for (let l = 0; l < ir; l++) {
            cellh.push(props[l] * gh);
          }
        }
      } else {
        for (let l = 0; l < ir; l++) {
          cellh.push(gh / ir);
        }
      }
      let offx = [0];
      for (let k = 0; k < ic; k++) {
        offx.push(offx[k] + cellw[k]);
      }
      let offy = [0];
      for (let l = 0; l < ir; l++) {
        offy.push(offy[l] + cellh[l]);
      }

      // a gap reads as a break only if the same line continues, in this group or the next
      let innerv = ic > 1;
      let innerh = ir > 1;
      let breakv = innerv && (ir > 1 || gr > 1);
      let breakh = innerh && (ic > 1 || gc > 1);
      // anomaly needs a second group that still shows the lattice whole
      if (emphasis === "anomaly" && ((gc === 1 && gr === 1) || (!breakv && !breakh))) {
        emphasis = "none";
      }
      // a hole is one missing segment: group, direction, line number, segment number
      let holes = [];
      let needholes = coverage === "scattered" || emphasis === "anomaly";
      if (needholes && (innerv || innerh)) {
        if (coverage === "scattered") {
          let cuts = [];
          for (let gi = 0; gi < gc; gi++) {
            for (let gj = 0; gj < gr; gj++) {
              if (innerv) {
                let removed = gridThin(ic, lrhatched);
                for (let k = 0; k < removed.length; k++) {
                  cuts.push({ gi: gi, gj: gj, dir: "vertical", pos: removed[k] });
                }
              }
              if (innerh) {
                let removed = gridThin(ir, tbhatched);
                for (let k = 0; k < removed.length; k++) {
                  cuts.push({ gi: gi, gj: gj, dir: "horizontal", pos: removed[k] });
                }
              }
            }
          }
          // if every inner line on the canvas was cut, put one back
          if (cuts.length === gc * gr * (ic - 1 + ir - 1) && cuts.length > 0) {
            cuts.splice(R.random_int(0, cuts.length - 1), 1);
          }
          for (let k = 0; k < cuts.length; k++) {
            let n = ic;
            if (cuts[k].dir === "vertical") {
              n = ir;
            }
            for (let g = 0; g < n; g++) {
              holes.push({ gi: cuts[k].gi, gj: cuts[k].gj, dir: cuts[k].dir, pos: cuts[k].pos, gap: g });
            }
          }
        }
        if (emphasis === "anomaly") {
          let gi = R.random_int(0, gc - 1);
          let gj = R.random_int(0, gr - 1);
          let dir = "horizontal";
          if (breakv && breakh) {
            if (R.random_bool(0.5)) {
              dir = "vertical";
            }
          } else if (breakv) {
            dir = "vertical";
          }
          let pos, gap;
          if (dir === "vertical") {
            pos = R.random_int(1, ic - 1);
            gap = R.random_int(0, ir - 1);
          } else {
            pos = R.random_int(1, ir - 1);
            gap = R.random_int(0, ic - 1);
          }
          holes.push({ gi: gi, gj: gj, dir: dir, pos: pos, gap: gap });
        }
      } else if (needholes) {
        coverage = "all";
        emphasis = "none";
      }

      // holemap: "group,group,direction,line" -> sorted list of missing segments
      let holemap = {};
      for (let k = 0; k < holes.length; k++) {
        let key = holes[k].gi + "," + holes[k].gj + "," + holes[k].dir + "," + holes[k].pos;
        if (!holemap[key]) {
          holemap[key] = [];
        }
        holemap[key].push(holes[k].gap);
      }
      for (let key in holemap) {
        holemap[key].sort(function (a, b) {
          return a - b;
        });
      }

      // focus and hierarchy fill cells behind the lines, in tones strictly between c1 and c2
      let fills = [];
      if (emphasis === "focus" || emphasis === "hierarchy") {
        // a cell is the space between lines that were actually drawn
        let cells = [];
        for (let gi = 0; gi < gc; gi++) {
          for (let gj = 0; gj < gr; gj++) {
            let vs = gridSurvivors(holemap, gi, gj, "vertical", ic, ir, lrhatched);
            let hs = gridSurvivors(holemap, gi, gj, "horizontal", ir, ic, tbhatched);
            for (let a = 0; a + 1 < vs.length; a++) {
              for (let b = 0; b + 1 < hs.length; b++) {
                // a region spanning the whole group is the group, not a cell
                if (!(vs[a] === 0 && vs[a + 1] === ic && hs[b] === 0 && hs[b + 1] === ir)) {
                  cells.push({ gi: gi, gj: gj, x0: vs[a], x1: vs[a + 1], y0: hs[b], y1: hs[b + 1] });
                }
              }
            }
          }
        }
        // hierarchy needs 3 filled cells and one left empty, or it falls back to focus
        if (emphasis === "hierarchy" && cells.length < 4) {
          emphasis = "focus";
        }
        if (cells.length === 0) {
          emphasis = "none";
        } else {
          let n = 1;
          if (emphasis === "hierarchy") {
            n = min(R.random_int(3, 8), cells.length - 1);
          }
          fills = scramble(cells).slice(0, n);
          // tones in random order, so they read as separate levels and not one gradient
          let tones = scramble(buildColorPalette("gradient", n, true));
          for (let i = 0; i < n; i++) {
            fills[i].tone = tones[i];
          }
        }
      }

      return {
        manifest: {
          layout: layout, rangeMode: rmode, tbEdge: tbedge, lrEdge: lredge,
          spacing: spacing, coverage: coverage, emphasis: emphasis
        },
        state: {
          layout: layout, rmode: rmode, tbedge: tbedge, lredge: lredge, spacing: spacing,
          coverage: coverage, emphasis: emphasis, swname: swname, sw: sw,
          gc: gc, gr: gr, ic: ic, ir: ir, vm: vm, hm: hm, gw: gw, gh: gh, cm: cm, rm: rm,
          offx: offx, offy: offy, lrhatched: lrhatched, tbhatched: tbhatched,
          holes: holes, holemap: holemap, fills: fills
        }
      };
    },

    render: function(p) {
      let gc = p.gc;
      let gr = p.gr;
      let ic = p.ic;
      let ir = p.ir;
      let vm = p.vm;
      let hm = p.hm;
      let gw = p.gw;
      let gh = p.gh;
      let offx = p.offx;
      let offy = p.offy;
      let fills = p.fills;

      let tbnote = "";
      if (p.tbhatched) {
        tbnote = "+hatched";
      }
      let lrnote = "";
      if (p.lrhatched) {
        lrnote = "+hatched";
      }
      let note = "";
      if (p.emphasis === "focus") {
        note = "at group (" + fills[0].gi + "," + fills[0].gj + ") cell x[" + fills[0].x0 + "-" + fills[0].x1 + "] y[" + fills[0].y0 + "-" + fills[0].y1 + "]";
      } else if (p.emphasis === "hierarchy") {
        note = "(" + fills.length + " cells)";
      } else if (p.holes.length > 0) {
        note = "(" + p.holes.length + " holes)";
      }
      print("Layout:", p.layout);
      print("Grid Size:", gc + "×" + gr, "(outer), " + ic + "×" + ir, "(inner)");
      print("Range Mode:", p.rmode);
      print("Edges: TB=" + p.tbedge + tbnote, "LR=" + p.lredge + lrnote);
      print("Stroke:", p.swname);
      print("Spacing:", p.spacing);
      print("Coverage:", p.coverage);
      print("Emphasis:", p.emphasis, note);

      // fills first, so the lines sit on top of them
      noStroke();
      for (let k = 0; k < fills.length; k++) {
        let f = fills[k];
        fill(f.tone);
        rect(vm + f.gi * (gw + p.cm) + offx[f.x0], hm + f.gj * (gh + p.rm) + offy[f.y0], offx[f.x1] - offx[f.x0], offy[f.y1] - offy[f.y0]);
      }
      noFill();
      stroke(c1);
      strokeWeight(p.sw);

      for (let i = 0; i < gc; i++) {
        for (let j = 0; j < gr; j++) {
          let gx = vm + i * (gw + p.cm);
          let gy = hm + j * (gh + p.rm);
          for (let k = 0; k <= ic; k++) {
            if (!(p.lrhatched && (k === 0 || k === ic))) {
              let ix = gx + offx[k];
              let gaps = p.holemap[i + "," + j + ",vertical," + k];
              if (gaps) {
                let cy = gy;
                for (let g = 0; g < gaps.length; g++) {
                  let y0 = gy + offy[gaps[g]];
                  if (cy < y0) {
                    line(ix, cy, ix, y0);
                  }
                  cy = gy + offy[gaps[g] + 1];
                }
                if (cy < gy + gh) {
                  line(ix, cy, ix, gy + gh);
                }
              } else {
                line(ix, gy, ix, gy + gh);
              }
            }
          }
          for (let l = 0; l <= ir; l++) {
            if (!(p.tbhatched && (l === 0 || l === ir))) {
              let iy = gy + offy[l];
              let gaps = p.holemap[i + "," + j + ",horizontal," + l];
              if (gaps) {
                let cx = gx;
                for (let g = 0; g < gaps.length; g++) {
                  let x0 = gx + offx[gaps[g]];
                  if (cx < x0) {
                    line(cx, iy, x0, iy);
                  }
                  cx = gx + offx[gaps[g] + 1];
                }
                if (cx < gx + gw) {
                  line(cx, iy, gx + gw, iy);
                }
              } else {
                line(gx, iy, gx + gw, iy);
              }
            }
          }
        }
      }
    }
  },

  // SHAPE GRID: shapes in a uniform grid of cells, with an optional emphasis
  //   colorScheme: single (all c1) or gradient (fades along the axis with more cells)
  //   outline: stroked cells instead of filled; always single
  //   coverage: all, scattered (each cell 50%), wander (random walk), cluster (compact blob),
  //     void (full field with a blob-shaped hole)
  //   aspect: square, wide or tall; which axis gets the larger margin and gap
  //   emphasis: none, anomaly, focus (one cell takes c1), scale (one shape across a block),
  //     concentration (a block packed tighter in an opened field), isolation (one shape alone
  //     in a void)
  //   anomalyKind: hole (cell emptied, full fields only) or shape (another primitive in the cell)
  //   scaleSpan, concSpan: block size, 2x2 or 3x3; a 3x3 that cannot be seated steps down
  //   concSparse: field gap under concentration, in shape widths
  //   minAxis: fewest cells on either axis
  //   range: inset, touching or extended, the same on all four edges
  shapeGrid: {
    shapes: ["Circle", "Square", "Triangle"],
    defaults: {
      colorScheme: "random",
      outline: 0.5,
      coverage: "random",
      aspect: "random",
      emphasis: "random",
      anomalyKind: "random",
      scaleSpan: "random",
      concSpan: "random",
      concSparse: [1, 1.5, 2],
      minAxis: 1,
      range: "random"
    },
    // Hierarchy is the gradient alone; any emphasis would compete with the ranking.
    // Concentration has two treatments: the dense block, or every shape gathered in one cluster.
    subtopics: {
      "Focus": { emphasis: "focus" },
      "Anomaly": { emphasis: "anomaly" },
      "Hierarchy": { colorScheme: "gradient", emphasis: "none" },
      "Scale": { emphasis: "scale" },
      "Concentration": [
        { emphasis: "concentration" },
        { coverage: "cluster", emphasis: "none", colorScheme: "single", minAxis: 3 }
      ],
      "Isolation": { emphasis: "isolation" }
    },
    plan: function(shape, config) {
      let scheme = resolveChoice(config.colorScheme, ["single", "gradient"]);
      let outline = chance(config.outline);
      if (!shapeCaps[shape].gridAllowsOutline) {
        outline = false;
      }
      if (outline) {
        scheme = "single";
      }
      let coverage = resolveChoice(config.coverage, ["all", "scattered", "wander", "cluster", "void"]);
      let aspect = resolveChoice(config.aspect, ["square", "wide", "tall"]);
      let emphasis = resolveChoice(config.emphasis, ["none", "anomaly", "focus", "scale", "concentration", "isolation"]);
      let kind = resolveChoice(config.anomalyKind, ["hole", "shape"]);
      let sspan = resolveChoice(config.scaleSpan, ["2x2", "3x3"]);
      let cspan = resolveChoice(config.concSpan, ["2x2", "3x3"]);
      let sparse = R.random_choice(config.concSparse);
      // concentration reads as a difference in density, so nothing else may vary density or tint
      if (emphasis === "concentration") {
        coverage = "all";
        aspect = "square";
        scheme = "single";
      }
      if (emphasis === "isolation") {
        coverage = "void";
      }
      // a hole only reads as the outlier in a full field
      if (coverage !== "all") {
        kind = "shape";
      }
      let odd = "none";
      let cantouch = shapeCaps[shape].gridAllowsZeroMargin && !outline;
      let edges = ["inset", "extended"];
      if (cantouch) {
        edges = ["inset", "touching", "extended"];
      }
      let range = resolveChoice(config.range, edges);
      if (emphasis === "concentration") {
        range = "inset";
      }
      let hedge = range;
      let vedge = range;

      // concentration needs 3 to 6 cells an axis; isolation needs 5 so its cleared ring sits inside the field
      let amin = 1;
      let amax = 10;
      if (emphasis === "concentration") {
        amin = 3;
        amax = 6;
      }
      if (emphasis === "isolation") {
        amin = 5;
      }
      let alo = min(max(max(1, min(config.minAxis || 1, 10)), amin), amax);
      // no 1x1 grid, and cells no longer than 5:1
      let rows = R.random_int(alo, amax);
      let cols = R.random_int(alo, amax);
      while ((rows === 1 && cols === 1) || max(rows, cols) / min(rows, cols) > 5) {
        rows = R.random_int(alo, amax);
        cols = R.random_int(alo, amax);
      }
      let total = rows * cols;

      // a single cell cannot run off both edges
      if (cols === 1 && hedge === "extended") {
        hedge = cantouch ? "touching" : "inset";
      }
      if (rows === 1 && vedge === "extended") {
        vedge = cantouch ? "touching" : "inset";
      }

      // which cells get a shape
      let drawn = [];
      let on = {};
      if (coverage === "scattered") {
        for (let i = 0; i < cols; i++) {
          for (let j = 0; j < rows; j++) {
            if (R.random_bool(0.5)) {
              drawn.push([i, j]);
            }
          }
        }
      } else if (coverage === "wander") {
        let target = max(2, ceil(total * R.random_choice([0.3, 0.5, 0.7])));
        let i = R.random_int(0, cols - 1);
        let j = R.random_int(0, rows - 1);
        let walked = {};
        walked[i + "," + j] = true;
        drawn.push([i, j]);
        // the walk gets 8 steps per cell and may stop short of its target
        let steps = total * 8;
        while (drawn.length < target && steps > 0) {
          steps--;
          let dirs = [];
          if (i - 1 >= 0) {
            dirs.push([-1, 0]);
          }
          if (i + 1 < cols) {
            dirs.push([1, 0]);
          }
          if (j - 1 >= 0) {
            dirs.push([0, -1]);
          }
          if (j + 1 < rows) {
            dirs.push([0, 1]);
          }
          let dir = R.random_choice(dirs);
          i += dir[0];
          j += dir[1];
          if (walked[i + "," + j] !== true) {
            walked[i + "," + j] = true;
            drawn.push([i, j]);
          }
        }
      } else if (coverage === "cluster") {
        // a blob of 3 cells up to half the grid
        let lo = min(3, total);
        let target = R.random_int(lo, max(lo, floor(total * 0.5)));
        let seedi = R.random_int(0, cols - 1);
        let seedj = R.random_int(0, rows - 1);
        drawn = growBlob(cols, rows, target, seedi, seedj);
      } else if (coverage === "void") {
        // a hole of 4 cells up to half the grid, seeded off the perimeter, leaving 2 cells at least
        let lo = min(4, total);
        let target = min(R.random_int(lo, max(lo, floor(total * 0.5))), max(1, total - 2));
        let seedi = cols > 2 ? R.random_int(1, cols - 2) : R.random_int(0, cols - 1);
        let seedj = rows > 2 ? R.random_int(1, rows - 2) : R.random_int(0, rows - 1);
        let blob = growBlob(cols, rows, target, seedi, seedj);
        let gone = {};
        for (let k = 0; k < blob.length; k++) {
          gone[blob[k][0] + "," + blob[k][1]] = true;
        }
        for (let i = 0; i < cols; i++) {
          for (let j = 0; j < rows; j++) {
            if (gone[i + "," + j] !== true) {
              drawn.push([i, j]);
            }
          }
        }
      } else {
        for (let i = 0; i < cols; i++) {
          for (let j = 0; j < rows; j++) {
            drawn.push([i, j]);
          }
        }
      }
      for (let k = 0; k < drawn.length; k++) {
        on[drawn[k][0] + "," + drawn[k][1]] = true;
      }

      if (emphasis === "anomaly" && total < 3) {
        emphasis = "none";
      }
      // a block needs one more cell than itself on each axis, or it reads as a band
      let span = 1;
      if (emphasis === "scale" && sspan === "3x3") {
        span = 3;
      } else if (emphasis === "scale") {
        span = 2;
      } else if (emphasis === "concentration" && cspan === "3x3") {
        span = 3;
      } else if (emphasis === "concentration") {
        span = 2;
      }
      if (emphasis === "scale" || emphasis === "concentration") {
        if (cols < span + 1 || rows < span + 1) {
          span = 2;
        }
        if (cols < 3 || rows < 3) {
          emphasis = "none";
        }
      }
      // the packed block must hold more shapes across than the cells it replaces;
      // if it cannot, the field opens further, then the block widens, then the emphasis goes
      let ccount = 0;
      if (emphasis === "concentration") {
        if (sgFit(span, sparse) <= span) {
          let open = [];
          for (let k = 0; k < config.concSparse.length; k++) {
            if (sgFit(span, config.concSparse[k]) > span) {
              open.push(config.concSparse[k]);
            }
          }
          if (open.length > 0) {
            sparse = min(open);
          } else if (span === 2 && cols >= 4 && rows >= 4) {
            span = 3;
          }
        }
        ccount = sgFit(span, sparse);
        if (ccount <= span) {
          emphasis = "none";
        }
      }
      let hole = emphasis === "anomaly" && kind === "hole";
      // keep 2 shapes, 3 for an anomaly, the block plus 4 for scale and concentration
      let mindrawn = 2;
      if (emphasis === "anomaly") {
        mindrawn = 3;
      }
      if (emphasis === "scale" || emphasis === "concentration") {
        mindrawn = span * span + 4;
      }
      while (drawn.length < mindrawn) {
        let i = R.random_int(0, cols - 1);
        let j = R.random_int(0, rows - 1);
        if (on[i + "," + j] !== true) {
          drawn.push([i, j]);
          on[i + "," + j] = true;
        }
      }
      // a coverage that filled every cell is reported as "all", so a demand for it is not met
      if (drawn.length === total) {
        coverage = "all";
      }

      // isolation: one shape stays in the void, in the emptied cell with the fewest
      // shapes or canvas edges around it, then off the perimeter, then nearest the middle
      let isoi = 0;
      let isoj = 0;
      if (emphasis === "isolation") {
        let missing = [];
        for (let i = 0; i < cols; i++) {
          for (let j = 0; j < rows; j++) {
            if (on[i + "," + j] !== true) {
              missing.push([i, j]);
            }
          }
        }
        let mx = 0;
        let my = 0;
        for (let k = 0; k < missing.length; k++) {
          mx += missing[k][0];
          my += missing[k][1];
        }
        mx = mx / missing.length;
        my = my / missing.length;
        let bexposed = 0;
        let bedge = 0;
        let bdist = 0;
        for (let k = 0; k < missing.length; k++) {
          let p = missing[k];
          let exposed = 0;
          for (let di = -1; di <= 1; di++) {
            for (let dj = -1; dj <= 1; dj++) {
              if (di !== 0 || dj !== 0) {
                let x = p[0] + di;
                let y = p[1] + dj;
                if (x < 0 || x >= cols || y < 0 || y >= rows || on[x + "," + y] === true) {
                  exposed++;
                }
              }
            }
          }
          let edge = 0;
          if (p[0] === 0 || p[0] === cols - 1 || p[1] === 0 || p[1] === rows - 1) {
            edge = 1;
          }
          let dist = (p[0] - mx) * (p[0] - mx) + (p[1] - my) * (p[1] - my);
          let better = exposed < bexposed || (exposed === bexposed && (edge < bedge || (edge === bedge && dist < bdist)));
          if (k === 0 || better) {
            isoi = p[0];
            isoj = p[1];
            bexposed = exposed;
            bedge = edge;
            bdist = dist;
          }
        }
        // the eight cells around it are emptied, then every piece of field cut off from the largest
        let cells = [];
        let left = {};
        for (let k = 0; k < drawn.length; k++) {
          let p = drawn[k];
          if (abs(p[0] - isoi) > 1 || abs(p[1] - isoj) > 1) {
            cells.push(p);
            left[p[0] + "," + p[1]] = true;
          }
        }
        let field = [];
        for (let k = 0; k < cells.length; k++) {
          let c = cells[k];
          if (left[c[0] + "," + c[1]] === true) {
            left[c[0] + "," + c[1]] = false;
            let group = [c];
            let stack = [c];
            while (stack.length > 0) {
              let q = stack.pop();
              for (let di = -1; di <= 1; di++) {
                for (let dj = -1; dj <= 1; dj++) {
                  let nk = (q[0] + di) + "," + (q[1] + dj);
                  if (left[nk] === true) {
                    left[nk] = false;
                    let np = [q[0] + di, q[1] + dj];
                    group.push(np);
                    stack.push(np);
                  }
                }
              }
            }
            if (group.length > field.length) {
              field = group;
            }
          }
        }
        // the field keeps 4 shapes and more than half the grid, or the emphasis is dropped
        if (field.length < 4 || (field.length + 1) * 2 <= total) {
          emphasis = "none";
        } else {
          drawn = field.concat([[isoi, isoj]]);
          on = {};
          for (let k = 0; k < drawn.length; k++) {
            on[drawn[k][0] + "," + drawn[k][1]] = true;
          }
        }
      }

      // the emphasized cell or block: drawn, and off the perimeter where there is an interior
      let pool = sgPool(drawn, on, cols, rows, span);
      if (pool.length === 0 && span === 3) {
        span = 2;
        pool = sgPool(drawn, on, cols, rows, span);
        if (emphasis === "concentration") {
          if (sgFit(span, sparse) <= span) {
            let open = [];
            for (let k = 0; k < config.concSparse.length; k++) {
              if (sgFit(span, config.concSparse[k]) > span) {
                open.push(config.concSparse[k]);
              }
            }
            if (open.length > 0) {
              sparse = min(open);
            }
          }
          ccount = sgFit(span, sparse);
          if (ccount <= span) {
            emphasis = "none";
          }
        }
      }
      if (pool.length === 0) {
        emphasis = "none";
        pool = drawn;
      }
      let tcell = R.random_choice(pool);
      let ec = tcell[0];
      let er = tcell[1];
      // the block stands in place of its cells
      if (emphasis === "scale" || emphasis === "concentration") {
        for (let di = 0; di < span; di++) {
          for (let dj = 0; dj < span; dj++) {
            if (di !== 0 || dj !== 0) {
              on[(ec + di) + "," + (er + dj)] = false;
            }
          }
        }
        let kept = [];
        for (let k = 0; k < drawn.length; k++) {
          if (on[drawn[k][0] + "," + drawn[k][1]] === true) {
            kept.push(drawn[k]);
          }
        }
        drawn = kept;
      }

      // margin and gap are one value per axis, small enough that cells stay at least as wide
      let margins = [sd / 16, sd / 8, sd / 4];
      if (cantouch) {
        margins = [0, sd / 16, sd / 8, sd / 4];
      }
      let vmpool = [];
      let hmpool = [];
      for (let k = 0; k < margins.length; k++) {
        if (margins[k] * (2 * cols + 1) <= sd) {
          vmpool.push(margins[k]);
        }
        if (margins[k] * (2 * rows + 1) <= sd) {
          hmpool.push(margins[k]);
        }
      }
      if (vmpool.length === 0) {
        vmpool = [margins[0]];
      }
      if (hmpool.length === 0) {
        hmpool = [margins[0]];
      }
      // vm is the left and right value, hm the top and bottom; wide gives hm more, tall vm
      let vm;
      let hm;
      if (aspect === "square") {
        let both = [];
        for (let k = 0; k < vmpool.length; k++) {
          if (hmpool.includes(vmpool[k])) {
            both.push(vmpool[k]);
          }
        }
        if (both.length === 0) {
          both = [min(vmpool[vmpool.length - 1], hmpool[hmpool.length - 1])];
        }
        vm = R.random_choice(both);
        hm = vm;
      } else {
        let smalls = hmpool;
        let larges = vmpool;
        if (aspect === "wide") {
          smalls = vmpool;
          larges = hmpool;
        }
        let small = R.random_choice(smalls);
        let bigger = [];
        for (let k = 0; k < larges.length; k++) {
          if (larges[k] > small) {
            bigger.push(larges[k]);
          }
        }
        let large;
        if (bigger.length > 0) {
          large = R.random_choice(bigger);
        } else {
          large = R.random_choice(larges);
        }
        if (aspect === "wide") {
          vm = small;
          hm = large;
        } else {
          vm = large;
          hm = small;
        }
      }
      // concentration sets the gap to sparse shape widths: n cells + (n + 1) gaps = sd
      if (emphasis === "concentration") {
        vm = sparse * sd / (sparse * (cols + 1) + cols);
        hm = sparse * sd / (sparse * (rows + 1) + rows);
      }
      let sph = vm;
      let spv = hm;

      let propw = [];
      for (let i = 0; i < cols; i++) {
        propw.push(1 / cols);
      }
      let proph = [];
      for (let j = 0; j < rows; j++) {
        proph.push(1 / rows);
      }
      let haxis = solveAxis(sd, propw, hedge, hedge, vm, vm, sph);
      let vaxis = solveAxis(sd, proph, vedge, vedge, hm, hm, spv);
      let cellw = haxis.cells;
      let cellh = vaxis.cells;
      let unit = min(haxis.total / cols, vaxis.total / rows);

      // the packed block's own gaps, flush to the block's outer bounds
      let cgaph = 0;
      let cgapv = 0;
      if (emphasis === "concentration") {
        let blockw = span * cellw[ec] + (span - 1) * sph;
        let blockh = span * cellh[er] + (span - 1) * spv;
        cgaph = (blockw - ccount * cellw[ec]) / (ccount - 1);
        cgapv = (blockh - ccount * cellh[er]) / (ccount - 1);
      }

      let offx = [0];
      for (let i = 0; i < cols; i++) {
        offx.push(offx[i] + cellw[i] + sph);
      }
      let offy = [0];
      for (let j = 0; j < rows; j++) {
        offy.push(offy[j] + cellh[j] + spv);
      }

      // the substitute shape: a circle unless the cell is longer than 1.65:1, where it would read as a size change
      if (emphasis === "anomaly" && kind === "shape") {
        let others = [];
        for (let k = 0; k < methods.shapeGrid.shapes.length; k++) {
          if (methods.shapeGrid.shapes[k] !== shape) {
            others.push(methods.shapeGrid.shapes[k]);
          }
        }
        if (others.includes("Circle")) {
          let box = shapeBox(shape, 0, 0, cellw[ec], cellh[er]);
          if (max(box[2], box[3]) / min(box[2], box[3]) <= 1.65) {
            odd = "Circle";
          } else {
            odd = others[1];
          }
        } else {
          odd = R.random_choice(others);
        }
      }

      // the stroke must clear the tightest gap, which under concentration is inside the block
      let swnames = pickStrokeWeights(["thick", "heavy", "medium"], unit / sd);
      let maxgap = min(sph, spv);
      if (emphasis === "concentration") {
        maxgap = min(cgaph, cgapv);
      }
      let sw = 0;
      if (outline) {
        sw = pickStrokeWidth(unit, swnames, maxgap);
      }

      // the gradient is fitted to the columns or rows that render; under focus it stays clear of c1
      let bycol = cols >= rows;
      let palette = [];
      let slot = [];
      if (scheme === "gradient") {
        let used = [];
        for (let k = 0; k < drawn.length; k++) {
          let p = drawn[k];
          if (!(hole && p[0] === ec && p[1] === er)) {
            used[bycol ? p[0] : p[1]] = true;
          }
        }
        let n = 0;
        for (let k = 0; k < used.length; k++) {
          if (used[k] === true) {
            slot[k] = n;
            n++;
          }
        }
        palette = buildColorPalette("gradient", n, emphasis === "focus");
      }

      // anomalyKind and the spans are reported as "none" unless their emphasis is in play
      let mkind = "none";
      if (hole) {
        mkind = "hole";
      } else if (odd !== "none") {
        mkind = "shape";
      }
      return {
        manifest: {
          colorScheme: scheme,
          outline: outline,
          coverage: coverage,
          aspect: aspect,
          range: range,
          emphasis: emphasis,
          anomalyKind: mkind,
          scaleSpan: emphasis === "scale" ? span + "x" + span : "none",
          concSpan: emphasis === "concentration" ? span + "x" + span : "none"
        },
        state: {
          scheme: scheme,
          outline: outline,
          coverage: coverage,
          aspect: aspect,
          range: range,
          emphasis: emphasis,
          kind: kind,
          odd: odd,
          hole: hole,
          span: span,
          cols: cols,
          rows: rows,
          cellw: cellw,
          cellh: cellh,
          mleft: haxis.marginStart,
          mtop: vaxis.marginStart,
          offx: offx,
          offy: offy,
          sph: sph,
          spv: spv,
          sparse: sparse,
          ccount: ccount,
          cgaph: cgaph,
          cgapv: cgapv,
          sw: sw,
          swnames: swnames,
          unit: unit,
          bycol: bycol,
          palette: palette,
          slot: slot,
          drawn: drawn,
          on: on,
          ec: ec,
          er: er,
          isoi: isoi,
          isoj: isoj
        }
      };
    },

    render: function(p) {
      let scheme = p.scheme;
      let outline = p.outline;
      let emphasis = p.emphasis;
      let odd = p.odd;
      let span = p.span;
      let cols = p.cols;
      let rows = p.rows;
      let cellw = p.cellw;
      let cellh = p.cellh;
      let sw = p.sw;
      let ec = p.ec;
      let er = p.er;

      let schemenote = "";
      if (scheme === "gradient") {
        schemenote = " (" + (p.bycol ? "by column" : "by row") + ")";
      }
      print("Color Scheme:", scheme + schemenote);
      print("Grid Size:", cols + "×" + rows);
      let strokenote = "";
      if (outline && sw > 0) {
        let swname = sw.toFixed(1);
        for (let k = p.swnames.length - 1; k >= 0; k--) {
          if (abs(strokeWidth(p.unit, p.swnames[k]) - sw) < 0.01) {
            swname = p.swnames[k];
          }
        }
        strokenote = "| Stroke: " + swname;
      }
      print("Outline:", outline ? "Yes" : "No", strokenote);
      print("Aspect:", p.aspect);
      print("Range:", p.range);
      print("Coverage:", p.coverage, p.coverage !== "all" ? "(" + p.drawn.length + "/" + (rows * cols) + ")" : "");
      let label = emphasis;
      let detail = "at (" + ec + "," + er + ")";
      if (emphasis === "none") {
        detail = "";
      } else if (emphasis === "anomaly") {
        label = emphasis + " (" + p.kind + (odd !== "none" ? " → " + odd : "") + ")";
      } else if (emphasis === "scale") {
        detail = span + "×" + span + " at (" + ec + "," + er + ")";
      } else if (emphasis === "concentration") {
        detail = span + "×" + span + " → " + p.ccount + "×" + p.ccount + " at (" + ec + "," + er + ")" + " | Field gap: " + p.sparse + "× shape";
      } else if (emphasis === "isolation") {
        detail = "at (" + p.isoi + "," + p.isoj + ") | Void: " + (rows * cols - p.drawn.length) + " of " + (rows * cols) + " cells";
      }
      print("Emphasis:", label, detail);

      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          let target = i === ec && j === er;
          if (p.on[i + "," + j] === true && !(target && p.hole)) {
            let x = p.mleft + p.offx[i];
            let y = p.mtop + p.offy[j];
            let cw = cellw[i];
            let ch = cellh[j];
            // the scaled shape covers its block's cells and the gaps between them
            if (target && emphasis === "scale") {
              for (let k = 1; k < span; k++) {
                cw += p.sph + cellw[i + k];
                ch += p.spv + cellh[j + k];
              }
            }

            let focused = target && emphasis === "focus";
            let cc = c1;
            if (scheme === "gradient") {
              cc = p.palette[p.slot[p.bycol ? i : j]];
            }
            if (outline) {
              // outlined focus is the one filled cell
              stroke(cc);
              strokeWeight(sw);
              if (focused) {
                fill(cc);
              } else {
                noFill();
              }
            } else {
              noStroke();
              // under focus the single-color field is muted to the midpoint so the c1 cell leads
              let solid = cc;
              if (focused) {
                solid = c1;
              } else if (emphasis === "focus" && scheme !== "gradient" && cc === c1) {
                solid = betterLerp(c1, c2, 0.5);
              }
              fill(solid);
              // a square substitute shares a full edge with the triangles' bases; a 1px stroke on every cell closes the seam
              if (shape === "Triangle" && odd === "Square" && solid !== c2) {
                stroke(solid);
                strokeWeight(1);
              }
            }

            if (target && odd !== "none") {
              // the substitute is drawn in the footprint the regular shape would fill
              let box = shapeBox(shape, x, y, cw, ch);
              drawShape(odd, box[0], box[1], box[2], box[3], outline ? sw : 0);
            } else if (target && emphasis === "concentration") {
              for (let a = 0; a < p.ccount; a++) {
                for (let b = 0; b < p.ccount; b++) {
                  drawShape(shape, x + a * (cw + p.cgaph), y + b * (ch + p.cgapv), cw, ch);
                }
              }
            } else {
              drawShape(shape, x, y, cw, ch);
            }
          }
        }
      }
    }
  },

  // STRIPE: bands along one axis, each spanning the full cross axis. Line only.
  //   colorScheme: binary (strict c1/c2 alternation) or gradient; outlined is always single
  //   outline: filled bands, or only the rules between them
  //   alignment: aligned to the canvas edges, or diagonal at 45 degrees (touching only)
  //   range: touching the canvas bounds, or inset in a margin on all four sides
  //   spacing: even or variable band widths
  //   coverage: all, or scattered (each band drawn half the time)
  //   emphasis: one outlier. focus recolors it, anomaly removes it, scale triples its width,
  //     concentration splits one slot into 3-6 pieces, isolation splits every slot and leaves
  //     one element alone in a cleared gap. None when scattered.
  //   stripeChoices: allowed stripe counts before any split or parity correction
  stripe: {
    shapes: ["Line"],
    defaults: {
      colorScheme: "random",
      outline: 0.5,
      alignment: "random",
      range: "random",
      spacing: "random",
      coverage: "random",
      emphasis: "random",
      stripeChoices: [3, 4, 5, 6, 8, 10, 12]
    },
    subtopics: {
      "Focus": { emphasis: "focus" },
      "Anomaly": { emphasis: "anomaly" },
      "Hierarchy": { colorScheme: "gradient" },
      "Scale": { emphasis: "scale" },
      "Concentration": { emphasis: "concentration" },
      "Isolation": { emphasis: "isolation" }
    },
    plan: function(shape, config) {
      let scheme = resolveChoice(config.colorScheme, ["binary", "gradient"]);
      let outline = chance(config.outline);
      if (outline) {
        scheme = "single";
      }
      let alignment = resolveChoice(config.alignment, ["aligned", "diagonal"]);
      // A diagonal inset would be cropped mid-run, so diagonal is touching only.
      let ranges = ["inset", "touching"];
      if (alignment === "diagonal") {
        ranges = ["touching"];
      }
      let range = resolveChoice(config.range, ranges);
      let spacing = resolveChoice(config.spacing, ["even", "variable"]);
      let coverage = resolveChoice(config.coverage, ["all", "scattered"]);
      let emphasis = resolveChoice(config.emphasis, ["none", "anomaly", "focus", "scale", "concentration", "isolation"]);
      let scalef = 3;
      // Isolation: at least 3 pieces per slot, at most 42 stripes in the whole run.
      let isomin = 3;
      let isomax = 42;
      if (coverage === "scattered") {
        emphasis = "none";
      }
      // Focus and isolation need a uniform field, which a gradient does not give.
      if ((emphasis === "focus" || emphasis === "isolation") && scheme === "gradient") {
        scheme = "binary";
      }
      // A departure from an interval only reads against even spacing.
      if (emphasis === "anomaly" || emphasis === "scale" || emphasis === "concentration" || emphasis === "isolation") {
        spacing = "even";
      }
      // Scale widens a band, so it needs filled bands and a visible frame.
      if (emphasis === "scale") {
        alignment = "aligned";
        range = "inset";
        if (outline) {
          outline = false;
          scheme = resolveChoice(config.colorScheme, ["binary", "gradient"]);
        }
      }

      // Smallest count that still shows four elements once drawn.
      let counts = config.stripeChoices;
      let parity = 0;
      if (!outline && scheme === "binary") {
        parity = 1;
      }
      let need = 4;
      if (outline && range === "touching") {
        need = 5;
      }
      if (!outline && scheme === "binary") {
        need = 8;
      }
      // Scale: the widened band stays under a third of the run.
      if (emphasis === "scale") {
        need = max(need, 2 * scalef + 1);
      }
      if (emphasis === "anomaly" || emphasis === "concentration" || emphasis === "scale" || emphasis === "isolation") {
        let enough = [];
        for (let i = 0; i < counts.length; i++) {
          if (emphasis === "isolation") {
            // Isolation needs 4 slots and room to divide every slot under the stripe ceiling.
            if (counts[i] >= 4 && (counts[i] + 1 + parity) * isomin + 1 <= isomax) {
              enough.push(counts[i]);
            }
          } else if (counts[i] >= need) {
            enough.push(counts[i]);
          }
        }
        if (enough.length > 0) {
          counts = enough;
        } else {
          emphasis = "none";
        }
      }
      let n = R.random_choice(counts);
      let subi = -1;
      let subm = 0;
      if (emphasis === "concentration") {
        subm = R.random_int(3, 6);
      } else if (emphasis === "isolation") {
        subm = R.random_int(isomin, min(6, floor((isomax - 1) / (n + 1 + parity))));
      }

      // Filled binary wants an odd final count, so both edges end on the same color.
      let total = n + max(subm - 1, 0);
      if (emphasis === "isolation") {
        total = (n + 1) * subm + (outline ? 0 : 1);
      }
      if (!outline && scheme === "binary" && total % 2 === 0) {
        n += 1;
      }

      // The singled-out slot is never an end slot and never the exact middle.
      if (subm > 0) {
        let slots = [];
        let mid = -1;
        if (n % 2 === 1) {
          mid = (n - 1) / 2;
        }
        for (let i = 1; i < n - 1; i++) {
          if (i !== mid) {
            slots.push(i);
          }
        }
        subi = R.random_choice(slots);
      }

      let base = [];
      if (spacing === "variable" && n >= 2) {
        base = distribute(n);
      } else {
        for (let i = 0; i < n; i++) {
          base.push(1 / n);
        }
      }

      // Concentration splits one slot. Isolation splits every slot and widens the chosen one
      // to hold a gap of one field slot on each side of the element that stays.
      let props = [];
      let origin = [];
      let isostripe = -1;
      let isorule = -1;
      for (let i = 0; i < n; i++) {
        if (emphasis === "isolation") {
          let count = subm;
          if (i === subi) {
            // Outlined keeps a rule at the center (even count), filled keeps a band (odd count).
            if (outline) {
              count = 2 * subm;
              isorule = props.length + subm;
            } else {
              count = 2 * subm + 1;
              isostripe = props.length + subm;
            }
          }
          for (let k = 0; k < count; k++) {
            props.push(base[i] / subm);
            origin.push(i);
          }
        } else if (subm > 0 && i === subi) {
          for (let k = 0; k < subm; k++) {
            props.push(base[i] / subm);
            origin.push(i);
          }
        } else {
          props.push(base[i]);
          origin.push(i);
        }
      }
      if (emphasis === "isolation") {
        let sum = 0;
        for (let i = 0; i < props.length; i++) {
          sum += props[i];
        }
        for (let i = 0; i < props.length; i++) {
          props[i] = props[i] / sum;
        }
      }
      let nfinal = props.length;

      let margin = 0;
      if (range === "inset") {
        margin = R.random_choice([sd / 16, sd / 8, sd / 4]);
      }
      // Diagonal runs the full canvas diagonal so the stripes reach the corners.
      let span = sd;
      if (alignment === "diagonal") {
        span = sd * sqrt(2);
      }
      let axis = solveAxis(span, props, range, range, margin, margin, 0);
      let cells = axis.cells;
      let start = axis.marginStart;

      let drawn = [];
      for (let i = 0; i < nfinal; i++) {
        drawn.push(true);
      }
      if (coverage === "scattered") {
        let any = false;
        for (let i = 0; i < nfinal; i++) {
          drawn[i] = R.random_bool(0.5);
          if (drawn[i]) {
            any = true;
          }
        }
        if (!any) {
          drawn[R.random_int(0, nfinal - 1)] = true;
        }
      }
      if (emphasis === "isolation") {
        for (let i = 0; i < nfinal; i++) {
          if (origin[i] === subi && i !== isostripe) {
            drawn[i] = false;
          }
        }
      }

      // Outlined: which rules draw. Touching drops the two outer rules, which sit on the canvas edge.
      let rules = [];
      if (outline) {
        for (let i = 0; i <= nfinal; i++) {
          rules.push(true);
        }
        if (range !== "inset") {
          rules[0] = false;
          rules[nfinal] = false;
        }
        for (let i = 1; i < nfinal; i++) {
          if (!drawn[i - 1] && !drawn[i]) {
            rules[i] = false;
          }
        }
        if (isorule >= 0) {
          rules[isorule] = true;
        }
      }

      let palette = [];
      if (scheme === "binary") {
        let first = R.random_bool(0.5);
        for (let i = 0; i < nfinal; i++) {
          if ((i % 2 === 0) === first) {
            palette.push(c1);
          } else {
            palette.push(c2);
          }
        }
        // A background-colored band alone in the gap would be invisible.
        if (isostripe >= 0) {
          palette[isostripe] = c1;
        }
      }

      // Focus, anomaly and scale pick their element from the ones that draw.
      let ei = -1;
      if (emphasis === "focus" || emphasis === "anomaly" || emphasis === "scale") {
        let picks = [];
        if (outline) {
          for (let i = 0; i <= nfinal; i++) {
            if (rules[i]) {
              picks.push(i);
            }
          }
        } else {
          for (let i = 0; i < nfinal; i++) {
            if (drawn[i]) {
              picks.push(i);
            }
          }
        }
        if (emphasis === "anomaly" || emphasis === "scale") {
          // Not a background band, not either end of what draws, not the exact middle.
          let seen = [];
          for (let i = 0; i < picks.length; i++) {
            if (scheme !== "binary" || palette[picks[i]] !== c2) {
              seen.push(picks[i]);
            }
          }
          let mid = -1;
          if (seen.length % 2 === 1) {
            mid = seen[(seen.length - 1) / 2];
          }
          picks = [];
          for (let i = 1; i < seen.length - 1; i++) {
            if (seen[i] !== mid) {
              picks.push(seen[i]);
            }
          }
        }
        if (picks.length > 0) {
          ei = R.random_choice(picks);
        } else {
          emphasis = "none";
        }
      }

      // Scale takes its extra width out of the field, so the run keeps its bounds.
      if (emphasis === "scale" && ei >= 0) {
        props[ei] *= scalef;
        let sum = 0;
        for (let i = 0; i < props.length; i++) {
          sum += props[i];
        }
        for (let i = 0; i < props.length; i++) {
          props[i] = props[i] / sum;
        }
        axis = solveAxis(span, props, range, range, margin, margin, 0);
        cells = axis.cells;
        start = axis.marginStart;
      }

      let visible = [];
      for (let i = 0; i < nfinal; i++) {
        if (drawn[i] && !(emphasis === "anomaly" && i === ei)) {
          visible.push(i);
        }
      }

      // The gradient is fitted to the stripes that draw, so it always reaches c1.
      let gradslot = {};
      if (scheme === "gradient") {
        palette = buildColorPalette("gradient", visible.length);
        for (let k = 0; k < visible.length; k++) {
          gradslot[visible[k]] = k;
        }
      } else if (scheme === "single") {
        palette = buildColorPalette("single", nfinal);
      }

      // Scattered binary could leave only background bands, so one visible band is made c1.
      if (scheme === "binary" && visible.length > 0) {
        let inked = false;
        for (let i = 0; i < visible.length; i++) {
          if (palette[visible[i]] === c1) {
            inked = true;
          }
        }
        if (!inked) {
          palette[R.random_choice(visible)] = c1;
        }
      }

      let unit = min(cells);
      let weights = pickStrokeWeights(["thick", "heavy", "medium"], unit / sd);
      let sw = 0;
      let swname = "";
      if (outline) {
        swname = R.random_choice(weights);
        sw = strokeWidth(unit, swname);
      }

      return {
        manifest: {
          colorScheme: scheme,
          outline: outline,
          alignment: alignment,
          range: range,
          spacing: spacing,
          coverage: coverage,
          emphasis: emphasis
        },
        state: {
          scheme: scheme,
          outline: outline,
          alignment: alignment,
          range: range,
          spacing: spacing,
          coverage: coverage,
          emphasis: emphasis,
          scalef: scalef,
          n: n,
          nfinal: nfinal,
          subm: subm,
          subi: subi,
          cells: cells,
          span: span,
          rules: rules,
          drawn: drawn,
          margin: margin,
          start: start,
          palette: palette,
          gradslot: gradslot,
          ei: ei,
          sw: sw,
          swname: swname
        }
      };
    },

    render: function(p) {
      let scheme = p.scheme;
      let outline = p.outline;
      let emphasis = p.emphasis;
      let nfinal = p.nfinal;
      let cells = p.cells;
      let span = p.span;
      let rules = p.rules;
      let drawn = p.drawn;
      let ei = p.ei;
      // Only inset has a cross-axis margin; diagonal lets the canvas crop the cross axis.
      let cmargin = 0;
      if (p.range === "inset") {
        cmargin = p.margin;
      }

      print("Color Scheme:", scheme);
      print("Outline:", outline ? "Yes" : "No");
      print("Alignment:", p.alignment);
      print("Stripes:", p.n + (p.subm > 0 ? " (final " + nfinal + ")" : ""));
      print("Range:", p.range, p.range === "inset" ? "| Margin: " + round(p.margin) : "");
      print("Spacing:", p.spacing);
      let count = 0;
      for (let i = 0; i < nfinal; i++) {
        if (drawn[i]) {
          count++;
        }
      }
      print("Coverage:", p.coverage, p.coverage !== "all" ? "(" + count + "/" + nfinal + ")" : "");
      let note = "";
      if (emphasis === "concentration") {
        note = "at stripe " + p.subi + " (into " + p.subm + ")";
      } else if (emphasis === "isolation") {
        note = "at slot " + p.subi + " (field into " + p.subm + "; gap " + p.subm + " each side)";
      } else if (ei >= 0 && emphasis === "scale") {
        note = "at stripe " + ei + " (" + p.scalef + "× width)";
      } else if (ei >= 0) {
        note = "at " + (outline ? "boundary " : "stripe ") + ei;
      }
      print("Emphasis:", emphasis, note);
      if (outline) {
        print("Stroke:", p.swname);
      }

      push();
      if (p.alignment === "diagonal") {
        translate(sd / 2, sd / 2);
        rotate(45);
        translate(-span / 2, -span / 2);
      }
      if (!outline) {
        // A 1px stroke in the fill color closes hairline seams between bands.
        strokeWeight(1);
        // Focus keeps c1 for the outlier and mutes the other c1 bands; c2 bands stay as gaps.
        let muted = emphasis === "focus" && ei >= 0 && scheme === "binary";
        let y = p.start;
        for (let i = 0; i < nfinal; i++) {
          if (drawn[i] && !(emphasis === "anomaly" && i === ei)) {
            let col = p.palette[i];
            if (scheme === "gradient") {
              col = p.palette[p.gradslot[i]];
            }
            if (emphasis === "focus" && i === ei) {
              col = c1;
            } else if (muted && col === c1) {
              col = betterLerp(c1, c2, 0.5);
            }
            fill(col);
            stroke(col);
            rect(cmargin, y, span - 2 * cmargin, cells[i]);
          }
          y += cells[i];
        }
      } else {
        let ys = [p.start];
        for (let i = 0; i < nfinal; i++) {
          ys.push(ys[i] + cells[i]);
        }
        if (emphasis === "anomaly" && ei >= 0) {
          rules[ei] = false;
        }
        noFill();
        let focused = emphasis === "focus" && ei >= 0;
        for (let i = 0; i <= nfinal; i++) {
          if (rules[i]) {
            if (focused && i !== ei) {
              stroke(betterLerp(c1, c2, 0.5));
            } else {
              stroke(c1);
            }
            strokeWeight(p.sw);
            line(cmargin, ys[i], span - cmargin, ys[i]);
          }
        }
      }
      pop();
    }
  },

  // LARGE SHAPE: one canvas-scale form built on a lattice of lsunits per side, then fit to the canvas
  //   A tilted form is built from tilted lattice points, never rotated, so every vertex stays on the lattice.
  //   The ink, not the path, lands on the lattice line, so nothing is cropped at the canvas edge.
  //   outline: filled or stroked; Line is always stroked
  //   regularity: regular (straight line, circle, true square, equilateral) or irregular (oblique line, ellipse, quad, any triangle)
  //   fit: inscribed (every vertex on a canvas edge), partial (spans the canvas, a vertex falls short), inset (equal margin, centered)
  //   insetMinU, insetMaxU: the inset margin per side, in lattice units
  largeShape: {
    shapes: ["Line", "Circle", "Square", "Triangle"],
    defaults: {
      outline: 0.5,
      regularity: "random",
      fit: "random",
      insetMinU: 1,
      insetMaxU: 7
    },
    // No emphasis setting: Scale is the narrow margin, Isolation the wide one.
    // Line sits out Isolation, where it would be a short thick dash.
    subtopics: {
      "Scale": { fit: "inset", insetMinU: 1, insetMaxU: 2 },
      "Isolation": { fit: "inset", insetMinU: 6, insetMaxU: 7,
                     allowedShapes: ["Circle", "Square", "Triangle"] }
    },
    plan: function(shape, config) {
      let outline = chance(config.outline);
      if (shape === "Line") {
        outline = true;
      }
      let regularity = resolveChoice(config.regularity, ["regular", "irregular"]);
      let regular = regularity === "regular";

      // A form only gets the fits it can reach. A line edge to edge would divide the canvas, so it is inset only.
      // An outlined equilateral cannot be partial: its base would run along the canvas edge.
      let fits = ["inset"];
      if (shape === "Circle") {
        if (regular) {
          fits.push("inscribed");
        } else {
          fits.push("partial");
        }
      } else if (shape === "Square") {
        fits.push("inscribed");
        if (!regular) {
          fits.push("partial");
        }
      } else if (shape === "Triangle") {
        fits.push("inscribed");
        if (!regular || !outline) {
          fits.push("partial");
        }
      }
      let fit = resolveChoice(config.fit, fits);
      let edgefit = fit !== "inset";

      // Footprint in lattice units. Spans stay even so a centered form sits on lattice lines.
      let u = sd / lsunits;
      let margin = 0;
      if (fit === "inset") {
        margin = R.random_int(config.insetMinU, config.insetMaxU);
      }
      let span = lsunits - 2 * margin;
      let top = span;
      if (fit === "partial") {
        top = span - 2;
      }
      let cross = 0;
      if (shape === "Line") {
        if (!regular) {
          cross = lsRollEven(max(2, span * 0.3), span);
        }
      } else if (shape === "Circle") {
        if (regular) {
          cross = span;
        } else {
          cross = lsRollEven(span * lsminwidth, span / 1.5);
        }
      } else if (shape === "Square") {
        // A quad is inscribed only on a square footprint.
        if (regular || fit === "inscribed") {
          cross = span;
        } else {
          cross = lsRollEven(max(4, span * 0.7), top);
        }
      } else if (!regular) {
        cross = lsRollEven(max(4, span * 0.7), top);
      }

      // Build the form in lattice units, centered on the origin.
      let hx = span / 2;
      let hy = cross / 2;
      let geom;
      if (shape === "Line") {
        if (regular) {
          geom = { kind: "line", verts: [[-hx, 0], [hx, 0]] };
        } else {
          geom = { kind: "line", verts: [[-hx, -hy], [hx, hy]] };
        }
      } else if (shape === "Circle") {
        geom = { kind: "ellipse", rx: hx, ry: hy };
      } else if (shape === "Square") {
        if (regular) {
          // One vertex p units along each footprint edge: a true square at every tilt.
          // p = 0 on an edge fit would be the whole canvas, so it starts at 1 there.
          let p = R.random_int(edgefit ? 1 : 0, hx);
          geom = { kind: "poly", verts: [[p - hx, -hx], [hx, p - hx], [hx - p, hx], [-hx, hx - p]] };
        } else {
          // One vertex inside each footprint edge. Rolled up to 24 times for one that is not a sliver, else the midpoint diamond.
          let found = false;
          let tries = 0;
          while (tries < 24 && !found) {
            let qt = R.random_int(-hx + 1, hx - 1);
            let qr = R.random_int(-hy + 1, hy - 1);
            let qb = R.random_int(-hx + 1, hx - 1);
            let ql = R.random_int(-hy + 1, hy - 1);
            geom = { kind: "poly", verts: [[qt, -hy], [hx, qr], [qb, hy], [-hx, ql]] };
            found = widthRatio(geom) >= lsminwidth;
            tries++;
          }
          if (!found) {
            geom = { kind: "poly", verts: [[0, -hy], [hx, 0], [0, hy], [-hx, 0]] };
          }
        }
      } else if (regular) {
        // Equilateral: the height is irrational, so it is the one form that stays upright.
        let hh = span * sqrt(3) / 4;
        geom = { kind: "poly", verts: [[0, -hh], [hx, hh], [-hx, hh]] };
      } else {
        // Every triangle whose bounding box is the footprint: one vertex on a corner, one on each far edge.
        // Outlined on an edge fit, a side that would lie along a flushed canvas edge reads as a border, so those are dropped.
        // For partial, a = +-hx leaves no vertex to fall short, so those are dropped too.
        let bandriving = (outline && edgefit) || fit === "partial";
        let bancross = outline && edgefit;
        let tris = [];
        let best;
        let bestq = 0;
        for (let fx = -1; fx <= 1; fx += 2) {
          for (let fy = -1; fy <= 1; fy += 2) {
            let flushy = fy * hy;
            if (fit === "inscribed") {
              flushy = -fy * hy;
            }
            for (let b = -hy; b <= hy; b++) {
              for (let a = -hx; a <= hx; a++) {
                let banned = bandriving && (a === hx || a === -hx);
                if (bancross) {
                  if (cross >= span) {
                    if (b === hy || b === -hy) {
                      banned = true;
                    }
                  } else if (b === flushy) {
                    banned = true;
                  }
                }
                if (!banned) {
                  let v = [[fx * hx, fy * hy], [-fx * hx, b], [a, -fy * hy]];
                  let q = widthRatio({ kind: "poly", verts: v });
                  if (q >= lsminwidth) {
                    tris.push(v);
                  }
                  if (q > bestq) {
                    best = v;
                    bestq = q;
                  }
                }
              }
            }
          }
        }
        // If none clears the sliver test, the roundest one.
        if (tris.length > 0) {
          geom = { kind: "poly", verts: R.random_choice(tris) };
        } else {
          geom = { kind: "poly", verts: best };
        }
      }

      let minx;
      let miny;
      let maxx;
      let maxy;
      if (geom.kind === "ellipse") {
        minx = -geom.rx;
        miny = -geom.ry;
        maxx = geom.rx;
        maxy = geom.ry;
      } else {
        minx = geom.verts[0][0];
        maxx = geom.verts[0][0];
        miny = geom.verts[0][1];
        maxy = geom.verts[0][1];
        for (let i = 1; i < geom.verts.length; i++) {
          minx = min(minx, geom.verts[i][0]);
          maxx = max(maxx, geom.verts[i][0]);
          miny = min(miny, geom.verts[i][1]);
          maxy = max(maxy, geom.verts[i][1]);
        }
      }
      let uw = maxx - minx;
      let uh = maxy - miny;

      // Always fine: heavier is clunky at this scale and hairline is wispy.
      let swname = "fine";
      let sw = strokeWidth(sd, swname);

      // How far the ink reaches past the path. A polygon holds none here: render insets it instead, miters included.
      let pad = 0;
      if (outline) {
        if (geom.kind === "ellipse") {
          pad = sw / 2;
        } else if (geom.kind === "line") {
          let dx = geom.verts[1][0] - geom.verts[0][0];
          let dy = geom.verts[1][1] - geom.verts[0][1];
          let dl = Math.hypot(dx, dy);
          // The outer corner of the square cap.
          pad = (sw / 2) * (abs(dx / dl) + abs(dy / dl));
        }
      }

      // The longer axis fills the box. An ellipse scales each axis on its own so its ink meets the lattice on both.
      let sx = (span * u - 2 * pad) / max(uw, uh);
      let sy = sx;
      if (geom.kind === "ellipse") {
        sx = (span * u - 2 * pad) / uw;
        sy = (cross * u - 2 * pad) / uh;
      }
      let inkw = uw * sx + 2 * pad;
      let inkh = uh * sy + 2 * pad;

      // A vertex at a cross extreme but not a driving one is on a canvas edge only if its side is flushed.
      // Inscribed flushes toward such a vertex, partial away. With none, or with both sides, the side is rolled.
      let cstart = false;
      let cend = false;
      if (geom.kind === "ellipse") {
        cstart = true;
        cend = true;
      } else if (geom.kind === "poly") {
        for (let i = 0; i < geom.verts.length; i++) {
          let v = geom.verts[i];
          if (v[0] !== minx && v[0] !== maxx) {
            if (v[1] === miny) {
              cstart = true;
            }
            if (v[1] === maxy) {
              cend = true;
            }
          }
        }
      }
      let flush = "none";
      if (edgefit && cstart !== cend) {
        if ((fit === "inscribed") === cstart) {
          flush = "start";
        } else {
          flush = "end";
        }
      }

      let origin = margin * u;
      let boxlen = sd - margin * u - margin * u;
      let isline = geom.kind === "line";
      let inkx = lsPlace(origin, boxlen, inkw, edgefit, isline, "none");
      let inky = lsPlace(origin, boxlen, inkh, edgefit, isline, flush);

      // Lattice units to pixels: the ink box, then the pad in to the path.
      let fitted;
      if (geom.kind === "ellipse") {
        fitted = {
          kind: "ellipse",
          cx: inkx + pad + (0 - minx) * sx,
          cy: inky + pad + (0 - miny) * sy,
          rx: geom.rx * sx,
          ry: geom.ry * sy
        };
      } else {
        fitted = { kind: geom.kind, verts: [] };
        for (let i = 0; i < geom.verts.length; i++) {
          fitted.verts.push([inkx + pad + (geom.verts[i][0] - minx) * sx, inky + pad + (geom.verts[i][1] - miny) * sy]);
        }
      }

      // Canvas edges the ink reaches, and vertices on an edge, for the console.
      let eps = 0.5;
      let contacts = 0;
      if (inkx <= eps) {
        contacts++;
      }
      if (inkx + inkw >= sd - eps) {
        contacts++;
      }
      if (inky <= eps) {
        contacts++;
      }
      if (inky + inkh >= sd - eps) {
        contacts++;
      }
      let onedge = 0;
      if (geom.kind !== "ellipse") {
        let tol = pad + eps;
        for (let i = 0; i < fitted.verts.length; i++) {
          let v = fitted.verts[i];
          if (v[0] <= tol || v[1] <= tol || v[0] >= sd - tol || v[1] >= sd - tol) {
            onedge++;
          }
        }
      }

      return {
        manifest: {
          outline: outline, regularity: regularity, fit: fit
        },
        state: {
          outline: outline, regularity: regularity, fit: fit,
          edgefit: edgefit, fitted: fitted, geom: geom,
          u: u, inkw: inkw, inkh: inkh, inkx: inkx, inky: inky,
          margin: margin, contacts: contacts, onedge: onedge,
          sw: sw, swname: swname
        }
      };
    },

    render: function(p) {
      let fitted = p.fitted;
      let geom = p.geom;
      let u = p.u;

      print("Shape:", shape, "| Regularity:", p.regularity);
      print("Outline:", p.outline ? "Yes" : "No", p.outline ? "| Stroke: " + p.swname : "");
      print("Lattice:", lsunits + "x" + lsunits, "| Unit:", round(u) + "px",
        "| Ink:", lsUnits(p.inkw, u) + " x " + lsUnits(p.inkh, u));
      let contact = "";
      if (p.edgefit) {
        contact = "| Edge contact: " + p.contacts + " of 4";
        if (fitted.kind !== "ellipse") {
          contact = contact + " | Vertices on edge: " + p.onedge + " of " + fitted.verts.length;
        }
      }
      print("Fit:", p.fit, contact);
      if (p.fit === "inset") {
        print("Margin:", p.margin + "u/side",
          "| Ink L/R/T/B:", lsUnits(p.inkx, u), lsUnits(sd - p.inkx - p.inkw, u), lsUnits(p.inky, u), lsUnits(sd - p.inky - p.inkh, u));
      }
      // The form in lattice coordinates: whole numbers mean every vertex is on the lattice.
      if (geom.kind === "ellipse") {
        print("Form: ellipse radii", lsUnits(geom.rx * u, u) + " x " + lsUnits(geom.ry * u, u));
      } else {
        let parallel = false;
        let coords = [];
        for (let i = 0; i < geom.verts.length; i++) {
          let a = geom.verts[i];
          let b = geom.verts[(i + 1) % geom.verts.length];
          if (a[0] === b[0] || a[1] === b[1]) {
            parallel = true;
          }
          coords.push("(" + lsCoord(a[0]) + "," + lsCoord(a[1]) + ")");
        }
        print("Form:", coords.join(" "), "| Edges:", parallel ? "some axis-parallel" : "all oblique");
      }

      if (p.outline) {
        stroke(c1);
        strokeWeight(p.sw);
        // Sharp corners stay points instead of bevels.
        drawingContext.miterLimit = 1000;
        noFill();
      } else {
        fill(c1);
        noStroke();
      }
      if (fitted.kind === "line") {
        line(fitted.verts[0][0], fitted.verts[0][1], fitted.verts[1][0], fitted.verts[1][1]);
      } else if (fitted.kind === "ellipse") {
        ellipse(fitted.cx, fitted.cy, fitted.rx * 2, fitted.ry * 2);
      } else {
        // Outlined, the path comes in by half the weight so the outer edge of the ink sits on the fitted form.
        let pts = fitted.verts;
        if (p.outline) {
          pts = insetConvex(pts, p.sw / 2);
        }
        beginShape();
        for (let i = 0; i < pts.length; i++) {
          vertex(pts[i][0], pts[i][1]);
        }
        endShape(CLOSE);
      }
    }
  },

  // DUO: two forms side by side on one baseline, built to be compared. Unwired; reach it in test mode.
  //   shapePair: same shape twice, or the rolled shape with one of the other three
  //   sizeRatio: equal, or one form larger by a step from ratioChoices
  //   proximity: gap (the canvas margin), touching, or overlap (a share of the smaller form, overlapChoices)
  //   colorScheme: single = both c1 on c2; pair = one form each color on their midpoint
  //   fillPair: both forms filled or outlined alike, or one of each
  //   outline: chance both are outlined when fillPair is same
  //   strokePair: same or different weight, two Lines only; none when one form is stroked
  //   baseline: tilt of the pair in degrees, 0 half the time
  duo: {
    shapes: ["Line", "Circle", "Square", "Triangle"],
    defaults: {
      shapePair: "random",
      sizeRatio: "random",
      proximity: "random",
      colorScheme: "random",
      fillPair: "random",
      outline: 0.5,
      strokePair: "random",
      baseline: "random",
      ratioChoices: [2, 3],
      overlapChoices: [1 / 2]
    },
    subtopics: {},
    plan: function(shape, config) {
      let shapepair = resolveChoice(config.shapePair, ["same", "different"]);
      let others = [];
      for (let i = 0; i < methods.duo.shapes.length; i++) {
        if (methods.duo.shapes[i] !== shape) {
          others.push(methods.duo.shapes[i]);
        }
      }
      let shape2 = shape;
      if (shapepair === "different") {
        shape2 = R.random_choice(others);
      }

      let scheme = resolveChoice(config.colorScheme, ["single", "pair"]);
      let palette = [c1, c1];
      let ground = null;
      if (scheme === "pair") {
        if (R.random_bool(0.5)) {
          palette = [c1, c2];
        } else {
          palette = [c2, c1];
        }
        ground = betterLerp(c1, c2, 0.5);
      }

      let sizeratio = resolveChoice(config.sizeRatio, ["equal", "contrast"]);
      let ratio = 1;
      if (sizeratio === "contrast") {
        ratio = R.random_choice(config.ratioChoices);
      }
      let firstLarger = R.random_bool(0.5);

      let proximity = resolveChoice(config.proximity, ["gap", "touching", "overlap"]);
      let baseline;
      if (config.baseline === "random" || config.baseline === undefined || config.baseline === null) {
        // 0 is as likely as all the tilts together
        if (R.random_bool(0.5)) {
          baseline = "0";
        } else {
          baseline = R.random_choice(["30", "45", "60"]);
        }
      } else {
        baseline = resolveChoice(config.baseline, ["0", "30", "45", "60"]);
      }
      let tilt = parseInt(baseline, 10);
      if (!R.random_bool(0.5)) {
        tilt = -tilt;
      }

      // a Line has no interior, so a pair with one cannot mix filled and outlined
      let canMix = shape !== "Line" && shape2 !== "Line";
      let fillpair;
      if (config.fillPair === "random" || config.fillPair === undefined || config.fillPair === null) {
        // a pinned outline asks both forms for one treatment
        fillpair = "same";
        if (canMix && typeof config.outline !== "boolean" && R.random_bool(0.5)) {
          fillpair = "different";
        }
      } else {
        fillpair = resolveChoice(config.fillPair, ["same", "different"]);
        if (!canMix) {
          fillpair = "same";
        }
      }
      let outline1;
      let outline2;
      if (fillpair === "different") {
        outline1 = R.random_bool(0.5);
        outline2 = !outline1;
      } else {
        outline1 = chance(config.outline);
        outline2 = outline1;
      }
      if (shape === "Line") {
        outline1 = true;
      }
      if (shape2 === "Line") {
        outline2 = true;
      }
      let outline = fillpair === "same" && outline1 && outline2;

      let bothLines = shape === "Line" && shape2 === "Line";
      let strokepair;
      if (!outline1 || !outline2) {
        strokepair = "none";
      } else if (!bothLines) {
        strokepair = "same";
      } else if (config.strokePair === "random" || config.strokePair === undefined || config.strokePair === null) {
        if (R.random_bool(0.5)) {
          strokepair = "same";
        } else {
          strokepair = "different";
        }
      } else {
        strokepair = resolveChoice(config.strokePair, ["same", "different"]);
      }

      // two Lines overlapping read as one rule, so they touch instead
      if (proximity === "overlap" && bothLines) {
        proximity = "touching";
      }
      // two filled squares or two equal lines in one color fuse on contact, so they get a gap
      if (proximity !== "gap" && scheme === "single" && shape === shape2) {
        if (shape === "Square" && !outline1 && !outline2) {
          proximity = "gap";
        }
        if (shape === "Line" && strokepair !== "different") {
          proximity = "gap";
        }
      }

      // margins keep the forms at least as wide as the spacing: sd/4 drops out when there is a gap
      let intervals = 0;
      if (proximity === "gap") {
        intervals = 1;
      }
      let margins = [];
      let pool = [sd / 16, sd / 8, sd / 4];
      for (let i = 0; i < pool.length; i++) {
        if (pool[i] * (4 + intervals) <= sd) {
          margins.push(pool[i]);
        }
      }
      let m = R.random_choice(margins);
      let avail = sd - 2 * m;

      // each form's share of the pair's scale; props[0] belongs to the first form
      let psmall = 1 / (1 + ratio);
      let plarge = ratio / (1 + ratio);
      let props = [psmall, plarge];
      if (firstLarger) {
        props = [plarge, psmall];
      }

      // stroke names come before the sizes because a Line's weight is its footprint
      let gap = 0;
      if (proximity === "gap") {
        gap = m;
      }
      let unit = psmall * (avail - gap)
        / (duoReach(shape, props[0], null, psmall) + duoReach(shape2, props[1], null, psmall));
      let names = pickStrokeWeights(["medium"], unit / sd);
      if (strokepair === "different" && names.length < 2) {
        strokepair = "same";
      }
      let swname1 = null;
      if (outline1) {
        swname1 = R.random_choice(names);
      }
      let swname2 = null;
      if (outline2) {
        if (strokepair === "different") {
          let rest = [];
          for (let i = 0; i < names.length; i++) {
            if (names[i] !== swname1) {
              rest.push(names[i]);
            }
          }
          swname2 = R.random_choice(rest);
        } else if (swname1 !== null) {
          swname2 = swname1;
        } else {
          swname2 = R.random_choice(names);
        }
      }

      // one scale ps for the pair: footprints plus the space between fill the frame along the
      // baseline, and the taller form stops at the frame across it
      let across = duoReach(shape, props[0], swname1, psmall) + duoReach(shape2, props[1], swname2, psmall);
      let overlap = null;
      if (proximity === "overlap") {
        overlap = R.random_choice(config.overlapChoices);
      }
      let ps;
      if (proximity === "touching") {
        ps = avail / across;
      } else if (proximity === "overlap") {
        ps = avail / (across - overlap * psmall);
      } else {
        ps = (avail - m) / across;
      }
      ps = min(ps, avail / plarge);

      let size1 = props[0] * ps;
      let size2 = props[1] * ps;
      unit = psmall * ps;
      let sw1 = duoStrokeWidth(unit, swname1);
      let sw2 = duoStrokeWidth(unit, swname2);
      let sp = m;
      if (proximity === "touching") {
        sp = 0;
      } else if (proximity === "overlap") {
        sp = -overlap * unit;
      }
      let fw1 = duoFootprint(shape, size1, sw1);
      let fw2 = duoFootprint(shape2, size2, sw2);
      let x1 = (sd - fw1 - fw2 - sp) / 2;
      let x2 = x1 + fw1 + sp;
      let cy = sd / 2;
      // touching means the ink meets: a circle or triangle beside a different height needs a nudge
      if (proximity === "touching") {
        let ink1 = 0;
        if (outline1) {
          ink1 = sw1;
        }
        let ink2 = 0;
        if (outline2) {
          ink2 = sw2;
        }
        x2 += shiftToTouch(shape, x1, cy - size1 / 2, size1, ink1, shape2, x2, cy - size2 / 2, size2, ink2);
      }

      // a tilted pair is scaled toward the center until its corners sit inside the margin
      let boxes = [
        { shape: shape, x: x1, y: cy - size1 / 2, w: fw1, s: size1 },
        { shape: shape2, x: x2, y: cy - size2 / 2, w: fw2, s: size2 }
      ];
      let rad = tilt * Math.PI / 180;
      let cost = Math.cos(rad);
      let sint = Math.sin(rad);
      let ext = 0;
      for (let b = 0; b < boxes.length; b++) {
        let bx = boxes[b].x;
        let by = boxes[b].y;
        let bw = boxes[b].w;
        let bs = boxes[b].s;
        let corners = [[bx, by], [bx + bw, by], [bx, by + bs], [bx + bw, by + bs]];
        if (boxes[b].shape === "Triangle") {
          corners = boxTriangleVerts(bx, by, bs);
        }
        for (let k = 0; k < corners.length; k++) {
          let dx = corners[k][0] - sd / 2;
          let dy = corners[k][1] - sd / 2;
          let rx = sd / 2 + dx * cost - dy * sint;
          let ry = sd / 2 + dx * sint + dy * cost;
          ext = max(ext, sd / 2 - rx, rx - sd / 2, sd / 2 - ry, ry - sd / 2);
        }
      }
      let limit = sd / 2 - m;
      if (ext > limit) {
        let fit = limit / ext;
        x1 = sd / 2 + fit * (x1 + fw1 / 2 - sd / 2) - fit * fw1 / 2;
        x2 = sd / 2 + fit * (x2 + fw2 / 2 - sd / 2) - fit * fw2 / 2;
        size1 *= fit;
        size2 *= fit;
        unit = min(size1, size2);
        sw1 = duoStrokeWidth(unit, swname1);
        sw2 = duoStrokeWidth(unit, swname2);
      }

      let forms = [
        { shape: shape, x: x1, y: cy - size1 / 2, size: size1, color: palette[0], outline: outline1, sw: sw1, swname: swname1 },
        { shape: shape2, x: x2, y: cy - size2 / 2, size: size2, color: palette[1], outline: outline2, sw: sw2, swname: swname2 }
      ];

      return {
        manifest: {
          shapePair: shapepair, sizeRatio: sizeratio, proximity: proximity,
          colorScheme: scheme, fillPair: fillpair, outline: outline,
          strokePair: strokepair, baseline: baseline
        },
        state: {
          shape2: shape2, forms: forms, fillpair: fillpair, strokepair: strokepair,
          shapepair: shapepair, sizeratio: sizeratio, ratio: ratio, firstLarger: firstLarger,
          proximity: proximity, overlap: overlap, scheme: scheme, baseline: baseline,
          tilt: tilt, ground: ground
        }
      };
    },
    render: function(p) {
      let forms = p.forms;
      let swname = forms[0].swname || forms[1].swname;

      if (p.shapepair === "different") {
        print("Shapes:", shape + " + " + p.shape2);
      } else {
        print("Shapes:", shape + " ×2");
      }
      if (p.sizeratio === "contrast") {
        if (p.firstLarger) {
          print("Size ratio:", p.ratio.toFixed(2) + "x, first larger");
        } else {
          print("Size ratio:", p.ratio.toFixed(2) + "x, second larger");
        }
      } else {
        print("Size ratio:", "equal");
      }
      if (p.overlap === null) {
        print("Proximity:", p.proximity);
      } else if (p.overlap === 1 / 2) {
        print("Proximity:", p.proximity, "| 1/2 of smaller");
      } else {
        print("Proximity:", p.proximity, "| " + p.overlap.toFixed(2) + " of smaller");
      }
      print("Color Scheme:", p.scheme);
      print("Baseline:", p.baseline + "\u00b0");
      print("Fill:", p.fillpair);
      if (p.strokepair === "different") {
        print("Stroke:", forms[0].swname + " / " + forms[1].swname);
      } else if (p.strokepair !== "none" || forms[0].outline || forms[1].outline) {
        print("Stroke:", swname);
      }

      if (p.ground !== null) {
        background(p.ground);
      }

      push();
      translate(sd / 2, sd / 2);
      rotate(p.tilt);
      translate(-sd / 2, -sd / 2);
      for (let i = 0; i < forms.length; i++) {
        let f = forms[i];
        if (f.shape === "Line") {
          // the PROJECT cap adds sw/2 at each end, so the segment is drawn that much shorter
          noFill();
          stroke(f.color);
          strokeWeight(f.sw);
          let cap = min(f.sw / 2, f.size / 2);
          line(f.x + f.sw / 2, f.y + cap, f.x + f.sw / 2, f.y + f.size - cap);
        } else {
          // an outlined path is pulled in by half the weight so its ink matches the filled form
          let d = 0;
          if (f.outline) {
            noFill();
            stroke(f.color);
            strokeWeight(f.sw);
            d = min(f.sw / 2, f.size / 2);
          } else {
            noStroke();
            fill(f.color);
          }
          if (f.shape === "Triangle") {
            let v = boxTriangleVerts(f.x, f.y, f.size);
            if (f.outline) {
              drawingContext.miterLimit = 1000;
              v = insetConvex(v, min(f.sw / 2, f.size / 6));
            }
            triangle(v[0][0], v[0][1], v[1][0], v[1][1], v[2][0], v[2][1]);
          } else if (f.shape === "Circle") {
            ellipse(f.x + f.size / 2, f.y + f.size / 2, f.size - 2 * d, f.size - 2 * d);
          } else if (f.shape === "Square") {
            rect(f.x + d, f.y + d, f.size - 2 * d, f.size - 2 * d);
          }
        }
      }
      pop();
    }
  }
};

function setup() {
  w = window.innerWidth;
  h = window.innerHeight;
  sd = min(w, h);
  createCanvas(sd, sd);
  R = new Random(tokenData.hash);
  tested = false;
  if (testCases || testMethod) {
    tested = true;
    let mlist;
    tover = {};
    if (testCases) {
      let tcase = R.random_choice(testCases);
      mlist = tcase.methods;
      tover = tcase.config || {};
    } else if (Array.isArray(testMethod)) {
      mlist = testMethod;
    } else {
      mlist = [testMethod];
    }
    treqs = deriveRequirements(tover);
    // Methods that lack a demanded setting leave before the shape is picked.
    let eligible = [];
    for (let i = 0; i < mlist.length; i++) {
      if (canAttempt(mlist[i], treqs)) {
        eligible.push(mlist[i]);
      }
    }
    let pool = [];
    if (testShape) {
      pool = [testShape];
    } else {
      let from = mlist;
      if (eligible.length > 0) {
        from = eligible;
      }
      for (let i = 0; i < from.length; i++) {
        let ms = methods[from[i]].shapes;
        for (let j = 0; j < ms.length; j++) {
          if (!pool.includes(ms[j])) {
            pool.push(ms[j]);
          }
        }
      }
    }
    shape = R.random_choice(pool);
    candidates = [];
    for (let i = 0; i < eligible.length; i++) {
      if (methods[eligible[i]].shapes.includes(shape)) {
        candidates.push(eligible[i]);
      }
    }
    topic = "Test";
    sub = "Test";
  } else {
    // Roll only over subtopics some method is wired to, with the shapes each can use.
    let wired = [];
    for (let i = 0; i < topics.length; i++) {
      for (let j = 1; j < topics[i].length; j++) {
        let cshapes = [];
        for (let k = 0; k < shapes.length; k++) {
          if (getMethodsForSubtopic(topics[i][j], shapes[k]).length > 0) {
            cshapes.push(shapes[k]);
          }
        }
        if (cshapes.length > 0) {
          wired.push([i, j, cshapes]);
        }
      }
    }
    if (testSubtopic) {
      let held = [];
      for (let i = 0; i < wired.length; i++) {
        if (topics[wired[i][0]][wired[i][1]] === testSubtopic) {
          held.push(wired[i]);
        }
      }
      if (held.length > 0) {
        wired = held;
      } else {
        print("testSubtopic \"" + testSubtopic + "\" is not wired to any method — ignoring.");
      }
    }
    let pick;
    if (wired.length > 0) {
      pick = R.random_choice(wired);
    } else {
      pick = [R.random_int(0, topics.length - 1), 1, shapes];
    }
    topic = topics[pick[0]][0];
    sub = topics[pick[0]][pick[1]];
    shape = R.random_choice(pick[2]);
    // Each method's treatment is settled now, so a hand-off reads the same one.
    chosen = {};
    candidates = [];
    let names = Object.keys(methods);
    for (let i = 0; i < names.length; i++) {
      if (methods[names[i]].shapes.includes(shape)) {
        let all = treatmentsFor(names[i], sub);
        let usable = [];
        for (let j = 0; j < all.length; j++) {
          if (!all[j].allowedShapes || all[j].allowedShapes.includes(shape)) {
            usable.push(all[j]);
          }
        }
        if (usable.length === 1) {
          chosen[names[i]] = usable[0];
        } else if (usable.length > 1) {
          chosen[names[i]] = R.random_choice(usable);
        }
      }
    }
    names = Object.keys(chosen);
    for (let i = 0; i < names.length; i++) {
      if (canAttempt(names[i], reqsFor(names[i]))) {
        candidates.push(names[i]);
      }
    }
  }
  comp = null;
  config = {};
  if (candidates.length > 0) {
    comp = R.random_choice(candidates);
    config = configFor(comp);
  }
  // Preset pair, c1 ink on c2 ground, reversed half the time.
  ci = R.random_int(0, colors.length - 1);
  cReversed = R.random_bool(0.5);
  if (cReversed) {
    c1 = color(colors[ci][1]);
    c2 = color(colors[ci][0]);
  } else {
    c1 = color(colors[ci][0]);
    c2 = color(colors[ci][1]);
  }
  background(255);
  noStroke();
  colorMode(RGB);
  angleMode(DEGREES);
  strokeCap(PROJECT);
  turn = R.random_int(0, 3) * 90;
  picked = null;
  if (comp) {
    picked = planForDemands(comp, candidates, shape);
    if (picked.plan) {
      comp = picked.method;
      config = configFor(comp);
    }
  }
}

function draw() {
  push();
  translate(sd / 2, sd / 2);
  rotate(turn);
  translate(-sd / 2, -sd / 2);
  background(c2);
  print("Hash:", tokenData.hash);
  print("Palette:", ci, cReversed ? "(reversed)" : "");
  print("Topic:", topic);
  print("Subtopic:", sub);
  print("Shape:", shape);
  print("Method:", comp);
  print("Config:", Object.keys(config).length > 0 ? config : "defaults");
  let demands = {};
  if (comp) {
    demands = reqsFor(comp);
  }
  let keys = Object.keys(demands);
  if (keys.length > 0 && picked) {
    let asked = [];
    for (let i = 0; i < keys.length; i++) {
      let d = demands[keys[i]];
      let want = d.value;
      if (d.on) {
        want = "any";
      } else if (d.not !== undefined) {
        want = "not " + d.not;
      }
      asked.push(keys[i] + "=" + want);
    }
    let result = "| UNMET";
    if (picked.plan) {
      result = "| met on attempt " + picked.attempts + " of " + planmax;
      if (picked.replaced) {
        result = result + " (" + picked.replaced + " could not, handed to " + comp + ")";
      }
    }
    print("Required:", asked.join(", "), result);
  }
  if (picked && picked.plan) {
    methods[comp].render(picked.plan.state);
  } else if (!comp) {
    print("No compatible methods available");
  } else {
    // Draws nothing on purpose: a demand no method could meet stays visible as a blank.
    print("REQUIREMENT UNMET:", picked.unmet, "|", shape, "under", sub,
      "| tried", picked.tried.join(", "), "at " + planmax + " attempts each.",
      "Nothing drawn.");
  }
  pop();
  noLoop();
}

// grid, scattered: which inner lines of one axis of one group are removed (50% each).
// A hatched axis has no border lines, so it keeps 3 inner lines, or all of them if it has fewer.
function gridThin(count, hatched) {
  let removed = [];
  for (let p = 1; p < count; p++) {
    if (R.random_bool(0.5)) {
      removed.push(p);
    }
  }
  if (hatched) {
    let keep = min(3, count - 1);
    while (count - 1 - removed.length < keep) {
      removed.splice(R.random_int(0, removed.length - 1), 1);
    }
  }
  return removed;
}

// grid: the lines of one axis of one group that are drawn. A line counts as removed only when every segment is missing.
function gridSurvivors(holemap, gi, gj, dir, count, segments, hatched) {
  let lines = [];
  for (let k = 0; k <= count; k++) {
    if (!(hatched && (k === 0 || k === count))) {
      let gaps = holemap[gi + "," + gj + "," + dir + "," + k];
      if (!gaps || gaps.length < segments) {
        lines.push(k);
      }
    }
  }
  return lines;
}

// shapeGrid: how many shapes fit across a block of n cells with field gaps of k shape widths,
// keeping 1/8 of a shape between them and stopping at 5, where a block starts to read as a texture
function sgFit(n, k) {
  return min(5, floor((n + (n - 1) * k + 1 / 8) / (1 + 1 / 8)));
}

// shapeGrid: drawn cells whose n by n block is all drawn, kept off the perimeter where there is an interior
function sgPool(drawn, on, cols, rows, n) {
  let base = [];
  let interior = [];
  for (let k = 0; k < drawn.length; k++) {
    let p = drawn[k];
    let whole = p[0] + n <= cols && p[1] + n <= rows;
    for (let di = 0; di < n; di++) {
      for (let dj = 0; dj < n; dj++) {
        if (on[(p[0] + di) + "," + (p[1] + dj)] !== true) {
          whole = false;
        }
      }
    }
    if (whole) {
      base.push(p);
      if ((cols <= n + 1 || (p[0] > 0 && p[0] + n - 1 < cols - 1)) && (rows <= n + 1 || (p[1] > 0 && p[1] + n - 1 < rows - 1))) {
        interior.push(p);
      }
    }
  }
  if (interior.length > 0) {
    return interior;
  }
  return base;
}

// largeShape: an even number of lattice units between lo and hi.
function lsRollEven(lo, hi) {
  lo = ceil(lo / 2) * 2;
  hi = floor(hi / 2) * 2;
  let v = lo;
  if (hi > lo) {
    v = lo + 2 * R.random_int(0, (hi - lo) / 2);
  }
  return v;
}

// largeShape: where the ink starts on one axis of the box. flush is "start", "end" or "none" (rolled).
function lsPlace(origin, boxlen, extent, edgefit, isline, flush) {
  let free = boxlen - extent;
  let pos = origin + free / 2;
  if (free < 1e-6) {
    pos = origin;
  } else if (edgefit && !isline) {
    // A line stays centered: flushed, it would run along the canvas edge like a border.
    if (flush === "start") {
      pos = origin;
    } else if (flush === "end") {
      pos = origin + free;
    } else if (R.random_bool(0.5)) {
      pos = origin;
    } else {
      pos = origin + free;
    }
  }
  return pos;
}

// largeShape console: pixels as lattice units.
function lsUnits(v, u) {
  let n = v / u;
  return (abs(n - round(n)) < 0.01 ? round(n) : n.toFixed(2)) + "u";
}

// largeShape console: one lattice coordinate.
function lsCoord(n) {
  return abs(n - round(n)) < 0.001 ? String(round(n)) : n.toFixed(2);
}

// duo: how much of the pair's scale a form takes along the baseline before the sizes are solved
function duoReach(sh, p, name, psmall) {
  if (sh === "Line") {
    if (name) {
      return psmall / sweights[name];
    }
    return p;
  }
  return duoFootprint(sh, p, 0);
}

function duoStrokeWidth(unit, name) {
  if (name === null) {
    return 0;
  }
  return strokeWidth(unit, name);
}

// duo's triangle: equilateral, apex on the top of its box and base on the bottom
function boxTriangleVerts(x, y, height) {
  let tw = height * 2 / sqrt(3);
  return [[x + tw / 2, y], [x + tw, y + height], [x, y + height]];
}

// a form's width along the baseline; a Line stands across it, so its width is its weight
function duoFootprint(shape, size, sw) {
  if (shape === "Line") {
    return max(sw, 1);
  }
  if (shape === "Triangle") {
    return size * 2 / sqrt(3);
  }
  return size;
}

function inkPoly(shape, x, y, size, sw) {
  if (shape === "Square") {
    return [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
  }
  if (shape === "Triangle") {
    return boxTriangleVerts(x, y, size);
  }
  if (shape === "Line") {
    let t = max(sw, 1);
    return [[x, y], [x + t, y], [x + t, y + size], [x, y + size]];
  }
  return null;
}

// two convex polygons overlap unless some edge direction separates them
function satInteriorsOverlap(A, B) {
  let polys = [A, B];
  let overlap = true;
  for (let p = 0; p < 2; p++) {
    let P = polys[p];
    for (let i = 0; i < P.length; i++) {
      let j = (i + 1) % P.length;
      let nx = P[j][1] - P[i][1];
      let ny = P[i][0] - P[j][0];
      let mina = A[0][0] * nx + A[0][1] * ny;
      let maxa = mina;
      for (let k = 1; k < A.length; k++) {
        let d = A[k][0] * nx + A[k][1] * ny;
        mina = min(mina, d);
        maxa = max(maxa, d);
      }
      let minb = B[0][0] * nx + B[0][1] * ny;
      let maxb = minb;
      for (let k = 1; k < B.length; k++) {
        let d = B[k][0] * nx + B[k][1] * ny;
        minb = min(minb, d);
        maxb = max(maxb, d);
      }
      if (maxa <= minb || maxb <= mina) {
        overlap = false;
      }
    }
  }
  return overlap;
}

function distToSeg(px, py, a, b) {
  let dx = b[0] - a[0];
  let dy = b[1] - a[1];
  let len2 = dx * dx + dy * dy;
  let t = 0;
  if (len2 >= 1e-12) {
    t = ((px - a[0]) * dx + (py - a[1]) * dy) / len2;
  }
  t = max(0, min(1, t));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

// inside a convex polygon means on the same side of every edge
function pointInConvex(px, py, v) {
  let sign = 0;
  let inside = true;
  for (let i = 0; i < v.length; i++) {
    let a = v[i];
    let b = v[(i + 1) % v.length];
    let c = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
    if (c > 0) {
      if (sign === -1) {
        inside = false;
      }
      if (sign === 0) {
        sign = 1;
      }
    } else if (c < 0) {
      if (sign === 1) {
        inside = false;
      }
      if (sign === 0) {
        sign = -1;
      }
    }
  }
  return inside;
}

// a circle meets a polygon when its center is inside or an edge passes within its radius
function circleHitsPoly(cx, cy, r, v) {
  let hit = pointInConvex(cx, cy, v);
  for (let i = 0; i < v.length; i++) {
    if (distToSeg(cx, cy, v[i], v[(i + 1) % v.length]) < r) {
      hit = true;
    }
  }
  return hit;
}

function inksOverlap(sh1, x1, y1, s1, sw1, sh2, x2, y2, s2, sw2) {
  if (sh1 === "Circle" && sh2 === "Circle") {
    return Math.hypot(x1 + s1 / 2 - (x2 + s2 / 2), y1 + s1 / 2 - (y2 + s2 / 2)) < (s1 + s2) / 2;
  }
  if (sh1 === "Circle") {
    return circleHitsPoly(x1 + s1 / 2, y1 + s1 / 2, s1 / 2, inkPoly(sh2, x2, y2, s2, sw2));
  }
  if (sh2 === "Circle") {
    return circleHitsPoly(x2 + s2 / 2, y2 + s2 / 2, s2 / 2, inkPoly(sh1, x1, y1, s1, sw1));
  }
  return satInteriorsOverlap(inkPoly(sh1, x1, y1, s1, sw1), inkPoly(sh2, x2, y2, s2, sw2));
}

// how far to move the second form along x so the inks just stop overlapping (bisection)
function shiftToTouch(sh1, x1, y1, s1, sw1, sh2, x2, y2, s2, sw2) {
  let fw1 = duoFootprint(sh1, s1, sw1);
  let fw2 = duoFootprint(sh2, s2, sw2);
  let lo = x1 + fw1 / 2 - fw2 / 2;
  let hi = x1 + fw1;
  for (let i = 0; i < 28; i++) {
    let mid = (lo + hi) / 2;
    if (inksOverlap(sh1, x1, y1, s1, sw1, sh2, mid, y2, s2, sw2)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi - x2;
}

// Settings: a chance is 0-1 or true/false; a choice is "random", "any", "!value" or a value.
function chance(val) {
  let on = false;
  if (typeof val === "boolean") {
    on = val;
  } else if (typeof val === "number") {
    on = R.random_bool(val);
  }
  return on;
}

function resolveChoice(val, options) {
  let pool = [];
  let picked = val;
  if (val === "any") {
    for (let i = 0; i < options.length; i++) {
      if (options[i] !== "none") {
        pool.push(options[i]);
      }
    }
    if (pool.length === 0) {
      pool = options;
    }
    picked = R.random_choice(pool);
  } else if (typeof val === "string" && val.charAt(0) === "!") {
    for (let i = 0; i < options.length; i++) {
      if (options[i] !== val.slice(1)) {
        pool.push(options[i]);
      }
    }
    if (pool.length === 0) {
      throwUnsupported(val, options);
    }
    picked = R.random_choice(pool);
  } else if (val === "random" || val === undefined || val === null) {
    picked = R.random_choice(options);
  } else if (!options.includes(val)) {
    throwUnsupported(val, options);
  }
  return picked;
}

// Thrown, not returned: stopping the plan here keeps the random stream the same for the next attempt.
function throwUnsupported(val, options) {
  throw { unsupported: true, message: "no option for \"" + val + "\" (has " + options.join(", ") + ")" };
}

// A pinned word or true/false is a demand on the finished plan; numbers, lists and "random" are not.
function deriveRequirements(overrides) {
  let reqs = {};
  let keys = Object.keys(overrides || {});
  for (let i = 0; i < keys.length; i++) {
    let val = overrides[keys[i]];
    if (val === "any") {
      reqs[keys[i]] = { on: true };
    } else if (typeof val === "string" && val.charAt(0) === "!") {
      reqs[keys[i]] = { not: val.slice(1) };
    } else if (typeof val === "string" && val !== "random") {
      reqs[keys[i]] = { value: val };
    } else if (typeof val === "boolean") {
      reqs[keys[i]] = { value: val };
    }
  }
  return reqs;
}

function reqsFor(name) {
  let reqs = treqs;
  if (!tested) {
    reqs = deriveRequirements(chosen[name] || {});
  }
  return reqs;
}

function configFor(name) {
  let cfg;
  if (tested) {
    cfg = Object.assign({}, methods[name].defaults, tover);
  } else {
    cfg = mergeConfig(name, chosen[name]);
  }
  return cfg;
}

// A method can attempt a demand only if the setting is in its defaults.
function canAttempt(name, reqs) {
  let can = true;
  let keys = Object.keys(reqs);
  for (let i = 0; i < keys.length; i++) {
    if (methods[name].defaults[keys[i]] === undefined) {
      can = false;
    }
  }
  return can;
}

// The first demand the manifest fails, as text, or null.
function unmetRequirement(manifest, reqs) {
  let unmet = null;
  let keys = Object.keys(reqs);
  for (let i = 0; i < keys.length; i++) {
    if (unmet === null) {
      let req = reqs[keys[i]];
      let got = manifest[keys[i]];
      if (req.on) {
        if (got === "none" || got === false || got === undefined || got === null) {
          unmet = keys[i] + " came out " + got + ", required any";
        }
      } else if (req.not !== undefined) {
        if (got === req.not) {
          unmet = keys[i] + " came out " + got + ", required anything but " + req.not;
        }
      } else if (got !== req.value) {
        unmet = keys[i] + " came out " + got + ", required " + req.value;
      }
    }
  }
  return unmet;
}

// Plans until the manifest meets the demands. With no demands the first plan passes.
function planComposition(name, shape, config, reqs) {
  let plan = null;
  let unmet = null;
  let n = 0;
  while (plan === null && n < planmax) {
    n++;
    try {
      let p = methods[name].plan(shape, config);
      unmet = unmetRequirement(p.manifest, reqs);
      if (unmet === null) {
        plan = p;
      }
    } catch (e) {
      if (!e.unsupported) {
        throw e;
      }
      unmet = e.message;
    }
  }
  return { plan: plan, method: name, attempts: n, unmet: unmet };
}

// The picked method first; if it cannot meet the demands, the others in random order.
function planForDemands(primary, candidates, shape) {
  let result = planComposition(primary, shape, configFor(primary), reqsFor(primary));
  if (!result.plan) {
    let others = [];
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i] !== primary && canAttempt(candidates[i], reqsFor(candidates[i]))) {
        others.push(candidates[i]);
      }
    }
    scramble(others);
    result = { plan: null, method: null, unmet: result.unmet, tried: [primary].concat(others) };
    let i = 0;
    while (!result.plan && i < others.length) {
      let next = planComposition(others[i], shape, configFor(others[i]), reqsFor(others[i]));
      if (next.plan) {
        next.replaced = primary;
        result = next;
      }
      i++;
    }
  }
  return result;
}

// A compact blob of cells: each step adds the open neighbor nearest the blob's center.
function growBlob(cols, rows, target, seedI, seedJ) {
  let taken = {};
  let cells = [[seedI, seedJ]];
  let dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  taken[seedI + "," + seedJ] = true;
  while (cells.length < target) {
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < cells.length; i++) {
      cx += cells[i][0];
      cy += cells[i][1];
    }
    cx /= cells.length;
    cy /= cells.length;
    let seen = {};
    let frontier = [];
    let dists = [];
    for (let i = 0; i < cells.length; i++) {
      for (let k = 0; k < 4; k++) {
        let ni = cells[i][0] + dirs[k][0];
        let nj = cells[i][1] + dirs[k][1];
        let key = ni + "," + nj;
        if (ni >= 0 && ni < cols && nj >= 0 && nj < rows && !taken[key] && !seen[key]) {
          seen[key] = true;
          frontier.push([ni, nj]);
          dists.push((ni - cx) * (ni - cx) + (nj - cy) * (nj - cy));
        }
      }
    }
    let nearest = min(dists);
    let best = [];
    for (let i = 0; i < frontier.length; i++) {
      if (dists[i] <= nearest + 1e-9) {
        best.push(frontier[i]);
      }
    }
    let next = R.random_choice(best);
    taken[next[0] + "," + next[1]] = true;
    cells.push(next);
  }
  return cells;
}

// n proportions summing to 1, each between 1/(2n) and (n+1)/(2n).
function distribute(n) {
  let units = [];
  for (let i = 0; i < n; i++) {
    units.push(1);
  }
  for (let i = 0; i < n; i++) {
    units[R.random_int(0, n - 1)]++;
  }
  let props = [];
  for (let i = 0; i < n; i++) {
    props.push(units[i] / (n * 2));
  }
  return props;
}

// One shape in the box x, y, w, h. Pass sw when stroking a triangle so its miters stay on the box.
function drawShape(shape, x, y, w, h, sw) {
  if (shape === "Circle") {
    ellipse(x + w / 2, y + h / 2, min(w, h), min(w, h));
  } else if (shape === "Square") {
    rect(x, y, w, h);
  } else if (shape === "Triangle") {
    let d = 0;
    if (sw > 0) {
      d = sw / 2;
    }
    let v = [[x + w / 2, y - d], [x - d, y + h + d], [x + w + d, y + h + d]];
    if (d > 0) {
      // Cells run to 5:1; the default miter limit would bevel the apex.
      drawingContext.miterLimit = 1000;
      v = insetConvex(v, d);
    }
    triangle(v[0][0], v[0][1], v[1][0], v[1][1], v[2][0], v[2][1]);
  }
}

// Narrowest width over longest span of a largeShape form: how far it is from a sliver.
function widthRatio(g) {
  let ratio = 0;
  if (g.kind === "ellipse") {
    ratio = min(g.rx, g.ry) / max(g.rx, g.ry);
  } else {
    let v = g.verts;
    let widths = [];
    let diam = 0;
    let flat = false;
    for (let i = 0; i < v.length; i++) {
      for (let k = i + 1; k < v.length; k++) {
        diam = max(diam, Math.hypot(v[k][0] - v[i][0], v[k][1] - v[i][1]));
      }
      let a = v[i];
      let b = v[(i + 1) % v.length];
      let ex = b[0] - a[0];
      let ey = b[1] - a[1];
      let len = Math.hypot(ex, ey);
      // A zero-length edge makes the form count as a sliver.
      if (len < 1e-9) {
        flat = true;
      } else {
        let lo = 0;
        let hi = 0;
        for (let k = 0; k < v.length; k++) {
          let d = (-ey * (v[k][0] - a[0]) + ex * (v[k][1] - a[1])) / len;
          lo = min(lo, d);
          hi = max(hi, d);
        }
        widths.push(hi - lo);
      }
    }
    if (!flat && diam > 1e-9) {
      ratio = min(widths) / diam;
    }
  }
  return ratio;
}

// Moves each edge of a convex polygon inward by d. Stroked at 2d, the ink's outer edge is the original outline.
function insetConvex(pts, d) {
  let n = pts.length;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += pts[i][0];
    cy += pts[i][1];
  }
  cx /= n;
  cy /= n;
  let lines = [];
  for (let i = 0; i < n; i++) {
    let a = pts[i];
    let b = pts[(i + 1) % n];
    let ex = b[0] - a[0];
    let ey = b[1] - a[1];
    let el = Math.hypot(ex, ey);
    if (el < 1e-9) {
      lines.push(null);
    } else {
      let ux = ex / el;
      let uy = ey / el;
      let nx = -uy;
      let ny = ux;
      let mx = (a[0] + b[0]) / 2;
      let my = (a[1] + b[1]) / 2;
      if ((cx - mx) * nx + (cy - my) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      lines.push({ px: a[0] + nx * d, py: a[1] + ny * d, ux: ux, uy: uy });
    }
  }
  let out = [];
  for (let i = 0; i < n; i++) {
    // Corner i is where moved edge i-1 meets moved edge i; a zero-length or parallel pair keeps the old corner.
    let l1 = lines[(i - 1 + n) % n];
    let l2 = lines[i];
    let moved = false;
    if (l1 && l2) {
      let det = l1.ux * l2.uy - l1.uy * l2.ux;
      if (abs(det) >= 1e-9) {
        let t = ((l2.px - l1.px) * l2.uy - (l2.py - l1.py) * l2.ux) / det;
        out.push([l1.px + t * l1.ux, l1.py + t * l1.uy]);
        moved = true;
      }
    }
    if (!moved) {
      out.push([pts[i][0], pts[i][1]]);
    }
  }
  return out;
}

// The box a shape fills inside the box it is given: a circle takes the centered square.
function shapeBox(shape, x, y, w, h) {
  let box = [x, y, w, h];
  if (shape === "Circle") {
    let u = min(w, h);
    box = [x + (w - u) / 2, y + (h - u) / 2, u, u];
  }
  return box;
}

function strokeWidth(unit, name) {
  return unit / sweights[name];
}

// Larger cells (ratio = unit / sd) also allow the thinner weights.
function pickStrokeWeights(baseNames, ratio) {
  let names = baseNames.slice();
  if (ratio >= 1 / 20) {
    names.push("thin");
  }
  if (ratio >= 1 / 10) {
    names.push("fine");
  }
  return names;
}

// One width from the named weights. With maxGap, only widths that leave a stroke of clear space; else the widest that does.
function pickStrokeWidth(unit, names, maxGap) {
  let widths = [];
  for (let i = 0; i < names.length; i++) {
    let sw = strokeWidth(unit, names[i]);
    if (maxGap === undefined || sw <= maxGap / interclear) {
      widths.push(sw);
    }
  }
  let picked;
  if (widths.length === 0) {
    picked = maxGap / interclear;
  } else {
    picked = R.random_choice(widths);
  }
  return picked;
}

// Cell sizes and margins along one axis. Edge states: "inset", "touching", "extended" (half a cell off the canvas).
function solveAxis(span, props, stateStart, stateEnd, marginStart, marginEnd, sp) {
  let n = props.length;
  let extstart = 0;
  let extend = 0;
  let mstart = 0;
  let mend = 0;
  if (stateStart === "extended") {
    extstart = props[0] / 2;
  }
  if (stateEnd === "extended") {
    extend = props[n - 1] / 2;
  }
  if (stateStart === "inset") {
    mstart = marginStart;
  }
  if (stateEnd === "inset") {
    mend = marginEnd;
  }
  let total = (span - mstart - mend - (n - 1) * sp) / (1 - extstart - extend);
  let cells = [];
  for (let i = 0; i < n; i++) {
    cells.push(props[i] * total);
  }
  if (stateStart === "extended") {
    mstart = -cells[0] / 2;
  }
  if (stateEnd === "extended") {
    mend = -cells[n - 1] / 2;
  }
  return { total: total, cells: cells, marginStart: mstart, marginEnd: mend };
}

// n colors. "single": all c1. Otherwise a blend from c1 that stops one step short of the ground c2.
// reserveC1 also keeps the blend clear of c1, so a focus cell can own it.
function buildColorPalette(scheme, n, reserveC1) {
  let palette = [];
  if (scheme === "single") {
    for (let i = 0; i < n; i++) {
      palette.push(c1);
    }
  } else if (n === 1) {
    if (reserveC1) {
      palette.push(betterLerp(c1, c2, 0.5));
    } else {
      palette.push(c1);
    }
  } else if (n > 1) {
    let denom = n;
    let shift = 0;
    if (reserveC1) {
      denom = n + 1;
      shift = 1;
    }
    let reverse = R.random_bool(0.5);
    for (let i = 0; i < n; i++) {
      let idx = i;
      if (reverse) {
        idx = n - 1 - i;
      }
      palette.push(betterLerp(c1, c2, (idx + shift) / denom));
    }
  }
  return palette;
}

// A method's defaults with one treatment's settings laid over them.
function mergeConfig(name, overrides) {
  let defaults = methods[name].defaults;
  overrides = overrides || {};
  let cfg = {};
  let keys = Object.keys(defaults);
  for (let i = 0; i < keys.length; i++) {
    if (overrides[keys[i]] !== undefined) {
      cfg[keys[i]] = overrides[keys[i]];
    } else {
      cfg[keys[i]] = defaults[keys[i]];
    }
  }
  keys = Object.keys(overrides);
  for (let i = 0; i < keys.length; i++) {
    if (cfg[keys[i]] === undefined) {
      cfg[keys[i]] = overrides[keys[i]];
    }
  }
  return cfg;
}

// A subtopic entry is one treatment or a list of them.
function treatmentsFor(name, subtopic) {
  let entry = methods[name].subtopics[subtopic];
  let list = [];
  if (Array.isArray(entry)) {
    list = entry;
  } else if (entry !== undefined) {
    list = [entry];
  }
  return list;
}

function getMethodsForSubtopic(subtopic, shape) {
  let result = [];
  let names = Object.keys(methods);
  for (let i = 0; i < names.length; i++) {
    if (methods[names[i]].shapes.includes(shape)) {
      let all = treatmentsFor(names[i], subtopic);
      let usable = false;
      for (let j = 0; j < all.length; j++) {
        if (!all[j].allowedShapes || all[j].allowedShapes.includes(shape)) {
          usable = true;
        }
      }
      if (usable) {
        result.push(names[i]);
      }
    }
  }
  return result;
}

// Console tool: prints which methods are wired to each subtopic.
function auditCoverage() {
  let names = Object.keys(methods);
  for (let i = 0; i < topics.length; i++) {
    print("--- " + topics[i][0] + " ---");
    for (let j = 1; j < topics[i].length; j++) {
      let list = [];
      for (let k = 0; k < names.length; k++) {
        let n = treatmentsFor(names[k], topics[i][j]).length;
        if (n > 1) {
          list.push(names[k] + " ×" + n);
        } else if (n > 0) {
          list.push(names[k]);
        }
      }
      if (list.length === 0) {
        print("  " + topics[i][j] + ": 0 methods [NONE]");
      } else {
        print("  " + topics[i][j] + ": " + list.length + " methods (" + list.join(", ") + ")");
      }
    }
  }
}

function keyPressed() {
  if (key === 's' || key === 'S') {
    saveCanvas(tokenData.hash, 'png');
  }
}

function rgbToLab(c) {
  let r = red(c) / 255;
  let g = green(c) / 255;
  let b = blue(c) / 255;
  if (r > 0.04045) {
    r = pow((r + 0.055) / 1.055, 2.4);
  } else {
    r = r / 12.92;
  }
  if (g > 0.04045) {
    g = pow((g + 0.055) / 1.055, 2.4);
  } else {
    g = g / 12.92;
  }
  if (b > 0.04045) {
    b = pow((b + 0.055) / 1.055, 2.4);
  } else {
    b = b / 12.92;
  }
  let x = (r * 0.4124 + g * 0.3576 + b * 0.1805) * 100;
  let y = (r * 0.2126 + g * 0.7152 + b * 0.0722) * 100;
  let z = (r * 0.0193 + g * 0.1192 + b * 0.9505) * 100;
  x = x / 95.047;
  y = y / 100;
  z = z / 108.883;
  if (x > 0.008856) {
    x = pow(x, 1 / 3);
  } else {
    x = (7.787 * x) + 16 / 116;
  }
  if (y > 0.008856) {
    y = pow(y, 1 / 3);
  } else {
    y = (7.787 * y) + 16 / 116;
  }
  if (z > 0.008856) {
    z = pow(z, 1 / 3);
  } else {
    z = (7.787 * z) + 16 / 116;
  }
  let cl = (116 * y) - 16;
  let ca = 500 * (x - y);
  let cb = 200 * (y - z);
  return [cl, ca, cb];
}

function labToRgb(a) {
  let cl = a[0];
  let ca = a[1];
  let cb = a[2];
  let y = (cl + 16) / 116;
  let x = ca / 500 + y;
  let z = y - cb / 200;
  if (pow(y, 3) > 0.008856) {
    y = pow(y, 3);
  } else {
    y = (y - 16 / 116) / 7.787;
  }
  if (pow(x, 3) > 0.008856) {
    x = pow(x, 3);
  } else {
    x = (x - 16 / 116) / 7.787;
  }
  if (pow(z, 3) > 0.008856) {
    z = pow(z, 3);
  } else {
    z = (z - 16 / 116) / 7.787;
  }
  x = x * 95.047;
  y = y * 100;
  z = z * 108.883;
  let r = (x * 3.2406 + y * -1.5372 + z * -0.4986) / 100;
  let g = (x * -0.9689 + y * 1.8758 + z * 0.0415) / 100;
  let b = (x * 0.0557 + y * -0.2040 + z * 1.0570) / 100;
  if (r > 0.0031308) {
    r = 1.055 * pow(r, 1 / 2.4) - 0.055;
  } else {
    r = 12.92 * r;
  }
  if (g > 0.0031308) {
    g = 1.055 * pow(g, 1 / 2.4) - 0.055;
  } else {
    g = 12.92 * g;
  }
  if (b > 0.0031308) {
    b = 1.055 * pow(b, 1 / 2.4) - 0.055;
  } else {
    b = 12.92 * b;
  }
  r = r * 255;
  g = g * 255;
  b = b * 255;
  return color(round(r), round(g), round(b));
}

function betterLerp(col1, col2, t) {
  let arr1 = rgbToLab(col1);
  let arr2 = rgbToLab(col2);
  let lab = [];
  lab[0] = arr1[0] + t * (arr2[0] - arr1[0]);
  lab[1] = arr1[1] + t * (arr2[1] - arr1[1]);
  lab[2] = arr1[2] + t * (arr2[2] - arr1[2]);
  return labToRgb(lab);
}

function scramble(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    let j = R.random_int(0, i);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

class Random {
  constructor(token) {
    this.useA = false;
    let sfc32 = function(uint128Hex) {
      let a = parseInt(uint128Hex.substr(0, 8), 16);
      let b = parseInt(uint128Hex.substr(8, 8), 16);
      let c = parseInt(uint128Hex.substr(16, 8), 16);
      let d = parseInt(uint128Hex.substr(24, 8), 16);
      return function() {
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
    this.prngA = new sfc32(token.substr(2, 32));
    this.prngB = new sfc32(token.substr(34, 32));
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
