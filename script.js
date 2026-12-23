document.getElementById("year").textContent = new Date().getFullYear();

const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting) {
      entry.target.classList.add("in");
      revealObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.15 });
document.querySelectorAll(".reveal").forEach((el) => revealObserver.observe(el));

document.querySelectorAll(".faq-item").forEach((item) => {
  const trigger = item.querySelector(".faq-trigger");
  trigger.addEventListener("click", () => {
    const wasOpen = item.getAttribute("data-state") === "open";
    document.querySelectorAll(".faq-item").forEach((other) => {
      other.setAttribute("data-state", "closed");
      other.querySelector(".faq-trigger").setAttribute("aria-expanded", "false");
    });
    if (!wasOpen) {
      item.setAttribute("data-state", "open");
      trigger.setAttribute("aria-expanded", "true");
    }
  });
});

// Stripe Payment Links, one per product. Stripe hosts the checkout page, collects the
// buyer's email, and fires checkout.session.completed at the license server, which is what
// actually issues and emails the key.
const PAYMENT_LINKS = {
  single: "https://buy.stripe.com/28E9AM6MP0543mt5XrdnW00",
  pack4: "https://buy.stripe.com/3cI6oA9Z12dc3mt4TndnW01",
};

// Holiday sale: 40% off, 23 to 25 December, New York time. The sale only turns on once the
// promotion code below is filled in, so the site never shows a price that checkout would not
// charge: put a code here only after trying it on both checkout pages. In Stripe it runs out
// later than the sale does here, so nobody who still saw the price is refused at the till.
// The theme still switches on for the same dates without a code, and every year. The sale is for
// saleYear only: the code is dead afterwards, and next Christmas must not show its prices again.
const HOLIDAY = {
  saleYear: 2026,
  month: 12,
  firstDay: 23,
  lastDay: 25,
  code: "SNOW40", // the Stripe promotion code; Stripe ends it on 26 December 2026, 14:59 UTC
  prices: { single: "$9", pack4: "$27" },
  was: { single: "$15", pack4: "$45" },
  banner: (code) => `Holiday sale: 40% off with code ${code}, through December 25, New York time.`,
};

function newYorkDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());
  const value = (type) => Number(parts.find((p) => p.type === type).value);
  return { year: value("year"), month: value("month"), day: value("day") };
}

const holidayPreview = new URLSearchParams(window.location.search).get("holiday") === "preview";
const today = newYorkDate();
const inHolidayWindow = today.month === HOLIDAY.month && today.day >= HOLIDAY.firstDay && today.day <= HOLIDAY.lastDay;
const holidayThemeOn = inHolidayWindow || holidayPreview;
const holidaySaleLive = Boolean(HOLIDAY.code) && today.year === HOLIDAY.saleYear && holidayThemeOn;

// Holiday trees: pictures rendered needle by needle, loaded only while the theme is on.
const holidayTree = (kind, flipped) => `<img src="images/holiday-tree-${kind}.webp" width="480" height="720" alt="" decoding="async"${flipped ? ' class="is-flipped"' : ""}>`;

// Falling snow: crystals and tufts tumbling on a shifting wind, with distant snow as soft specks.
// Some flakes land on the boxes and build a pile; others come apart in the air. A full pile sheds
// chunks off its ends, and each chunk breaks into smaller pieces, then powder, then nothing. The
// panels that show a temperature melt their pile at the app's Warm and Hot levels, and let it build
// again when things cool.
// Everything runs at 30 frames a second from pre-rendered sprites, and only for boxes on screen,
// because this page must not spin up the fans of people reading about quiet fans. With reduced
// motion the piles and flakes are drawn once and stay.
function startHolidaySnow() {
  const makeLayer = (className) => {
    const canvas = document.createElement("canvas");
    canvas.className = className;
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);
    return canvas;
  };
  const canvas = makeLayer("holiday-snow");
  const fallingCanvas = makeLayer("holiday-falling");
  const ctx = canvas.getContext("2d");
  const fallingCtx = fallingCanvas.getContext("2d");
  if (!ctx || !fallingCtx) return null;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DEPTHS = [
    { share: 0.56, radius: 2.2, alpha: 0.55, speck: true },
    { share: 0.25, radius: 6, alpha: 0.85, soft: 1 },
    { share: 0.14, radius: 10, alpha: 0.95, soft: 1.3 },
    { share: 0.05, radius: 16, alpha: 0.85, soft: 3 }, // so close it is slightly out of focus
  ];
  const SPRITE_SCALE = 3;
  const STYLES = 5; // the fifth is a tuft: several crystals stuck together, as real large flakes are
  let sprites = [];
  let puffSprite = null;
  let lumpSprites = [];
  let flakeColor = "#ffffff";

  // Snow up close is grainy, with bright glints and small blue shadows.
  const grain = document.createElement("canvas");
  grain.width = grain.height = 96;
  const grainCtx = grain.getContext("2d");
  for (let i = 0; i < 620; i++) {
    const bright = Math.random() < 0.55;
    grainCtx.fillStyle = bright ? `rgba(255,255,255,${0.3 + Math.random() * 0.6})` : `rgba(120,155,200,${0.03 + Math.random() * 0.09})`;
    const size = 0.5 + Math.random();
    grainCtx.fillRect(Math.random() * 96, Math.random() * 96, size, size);
  }

  // Six identical arms, as a real crystal has: tapered, with side branches and finer twigs. The
  // style picks which kind of crystal.
  function drawCrystal(c, r, style) {
    c.lineCap = "round";
    const line = (x0, y0, x1, y1, width) => {
      c.lineWidth = Math.max(0.45, width);
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      c.stroke();
    };
    const layouts = [
      [[0.34, 0.26], [0.56, 0.32], [0.78, 0.2]],
      [[0.42, 0.42], [0.72, 0.24]],
      [[0.5, 0.2], [0.68, 0.18], [0.84, 0.12]],
      [[0.3, 0.36], [0.6, 0.38]],
    ];
    for (let i = 0; i < 6; i++) {
      c.save();
      c.rotate((i * Math.PI) / 3);
      line(0, 0, 0, -r * 0.55, r * 0.11);
      line(0, -r * 0.55, 0, -r, r * 0.06);
      for (const [at, length] of layouts[style]) {
        const y = -r * at;
        const dx = r * length * 0.87;
        const dy = r * length * 0.5;
        for (const side of [-1, 1]) {
          line(0, y, side * dx, y - dy, r * 0.05);
          line(side * dx * 0.55, y - dy * 0.55, side * dx * 0.95, y - dy * 0.15, r * 0.03);
        }
      }
      c.restore();
    }
    // The flat plate at the middle of many real crystals.
    if (style !== 2) {
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        const px = Math.cos(a) * r * 0.24;
        const py = Math.sin(a) * r * 0.24;
        if (i) c.lineTo(px, py);
        else c.moveTo(px, py);
      }
      c.closePath();
      c.globalAlpha = 0.3;
      c.fill();
      c.globalAlpha = 1;
      c.lineWidth = Math.max(0.45, r * 0.035);
      c.stroke();
    }
  }

  function softDisc(size, color) {
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = size;
    const c = sprite.getContext("2d");
    const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, color);
    g.addColorStop(0.45, color);
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return sprite;
  }

  // A chunk of packed snow: an uneven, lit lump instead of a dot.
  function makeLump(seed) {
    const size = 48;
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = size;
    const c = sprite.getContext("2d");
    const middle = size / 2;
    c.beginPath();
    for (let i = 0; i <= 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const r = size * (0.33 + 0.07 * Math.sin(a * 3 + seed * 2) + 0.05 * Math.sin(a * 5 + seed * 5) + 0.025 * Math.sin(a * 11 + seed));
      const x = middle + Math.cos(a) * r;
      const y = middle + Math.sin(a) * r;
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.closePath();
    const g = c.createRadialGradient(middle * 0.72, middle * 0.68, 1, middle, middle, size * 0.46);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.62, "#eaf2fb");
    g.addColorStop(1, "#a9c3df");
    c.fillStyle = g;
    c.fill();
    c.globalCompositeOperation = "source-atop";
    c.fillStyle = c.createPattern(grain, "repeat");
    c.fillRect(0, 0, size, size);
    return sprite;
  }

  function buildSprites() {
    flakeColor = getComputedStyle(document.documentElement).getPropertyValue("--holiday-flake").trim() || "#ffffff";
    puffSprite = softDisc(64, flakeColor);
    lumpSprites = [0, 1, 2].map((seed) => makeLump(seed));
    sprites = DEPTHS.map((depth) => Array.from({ length: STYLES }, (_, style) => {
      if (depth.speck) {
        const sprite = softDisc(Math.ceil(depth.radius * 2 * SPRITE_SCALE), flakeColor);
        return { canvas: sprite, size: depth.radius * 2 };
      }
      const size = Math.ceil(depth.radius * 2 + 8);
      const sprite = document.createElement("canvas");
      sprite.width = sprite.height = size * SPRITE_SCALE;
      const c = sprite.getContext("2d");
      c.scale(SPRITE_SCALE, SPRITE_SCALE);
      c.translate(size / 2, size / 2);
      c.strokeStyle = flakeColor;
      c.fillStyle = flakeColor;
      c.shadowColor = flakeColor;
      c.shadowBlur = depth.soft * SPRITE_SCALE;
      if (style === STYLES - 1) {
        for (const [dx, dy, share, turn, kind] of [[-0.3, -0.18, 0.62, 0.2, 0], [0.3, -0.1, 0.56, 0.9, 1], [0, 0.32, 0.6, 0.5, 3]]) {
          c.save();
          c.translate(dx * depth.radius, dy * depth.radius);
          c.rotate(turn);
          drawCrystal(c, depth.radius * share, kind);
          c.restore();
        }
      } else {
        drawCrystal(c, depth.radius, style);
      }
      return { canvas: sprite, size };
    }));
  }

  // ---------- Piles ----------
  const PILE_ABOVE = 34; // matches .holiday-pile: canvas height above and below the box's top edge
  const PILE_BELOW = 22;
  const COLUMN = 3;
  const WARM = 60;
  const HOT = 80;
  const piles = [];
  const visiblePiles = new Set();
  const particles = [];
  const MAX_PARTICLES = 300;

  class Pile {
    constructor(box, tempEl) {
      this.box = box;
      this.tempEl = tempEl;
      this.isGround = box.tagName === "FOOTER"; // where everything ends up; it has nothing to shed
      this.maxHeight = tempEl ? 31 : this.isGround ? 31 : 26;
      // A table wrapper scrolls sideways and would clip the pile, so its parent carries it.
      this.host = box.matches(".compare-table-wrap") ? box.parentElement : box;
      this.radius = this.isGround ? 0 : Math.min(PILE_BELOW - 2, parseFloat(getComputedStyle(box).borderTopLeftRadius) || 0);
      if (this.host !== box) this.host.style.position = "relative";
      this.canvas = document.createElement("canvas");
      this.canvas.className = "holiday-pile";
      this.canvas.setAttribute("aria-hidden", "true");
      this.host.appendChild(this.canvas);
      this.c = this.canvas.getContext("2d");
      this.seed = Math.random() * 100;
      this.heights = [];
      this.nextClump = 1.5 + Math.random() * 4;
      this.dirty = true;
      this.state = "settling";
      this.fit();
    }

    // How far below the box's top edge its outline lies at this point: zero along the flat top, and
    // following the rounded corner at each end. Snow rests on this line, not on a square box.
    dropAt(x) {
      const r = this.radius;
      if (!r) return 0;
      const edge = Math.max(0, Math.min(x, this.width - x));
      if (edge >= r) return 0;
      return r - Math.sqrt(Math.max(0, r * r - (r - edge) * (r - edge)));
    }

    // Lumps are a fixed shape for each pile, so it grows and melts as the same drift.
    lump(x) {
      const s = this.seed;
      return 0.62 + 0.2 * Math.sin(x / 37 + s) + 0.12 * Math.sin(x / 13 + s * 2) + 0.06 * Math.sin(x / 5.5 + s * 3);
    }

    fit() {
      const width = this.box.clientWidth + (this.isGround ? 0 : 2);
      if (this.host !== this.box) {
        this.canvas.style.left = `${this.box.offsetLeft}px`;
        this.canvas.style.top = `${this.box.offsetTop - PILE_ABOVE}px`;
        this.canvas.style.width = `${this.box.offsetWidth}px`;
      }
      if (width === this.width) return;
      const old = this.heights;
      const oldShare = old.length ? this.fill() : startingShare(this);
      this.width = width;
      this.count = Math.max(4, Math.ceil(width / COLUMN) + 1);
      this.limits = [];
      this.sag = [];
      this.base = [];
      this.icicles = [];
      for (let i = 0; i < this.count; i++) {
        const x = i * COLUMN;
        const edge = Math.max(0, Math.min(x, width - x));
        this.base.push(this.dropAt(Math.min(x, width)));
        // Thins to nothing over the corner in a rounded profile, not a straight point. The pile
        // above the footer runs on past the window's edges, so it doesn't thin at all.
        const reach = this.radius + 16;
        const along = Math.min(1, edge / reach);
        const thin = this.isGround ? 1 : Math.sqrt(1 - (1 - along) * (1 - along));
        this.limits.push(this.maxHeight * thin * this.lump(x));
        const hang = Math.max(0, Math.sin(x / 41 + this.seed));
        this.sag.push((2 + 2.2 * (0.5 + 0.5 * Math.sin(x / 13 + this.seed * 5)) + 6 * hang * hang * hang) * (this.isGround ? 1 : thin) * Math.min(1, edge / (this.radius + 6 || 1)));
        if (!this.isGround && i % 4 === 0 && edge > 30 && Math.sin(x / 31 + this.seed * 7) > 0.8) this.icicles.push({ i, length: 3 + 6 * (0.5 + 0.5 * Math.sin(x / 3 + this.seed)) });
      }
      this.heights = this.limits.map((limit) => limit * oldShare);
      // Fine unevenness on the surface, on top of the big lumps.
      this.surface = this.limits.map((_, i) => {
        const x = i * COLUMN;
        return 0.9 * Math.sin(x / 4.1 + this.seed * 3) + 0.6 * Math.sin(x / 2.3 + this.seed * 9) + 0.5 * Math.sin(x / 8.7 + this.seed);
      });
      // Where the light catches a crystal.
      // Soft mounds, each its own pillow of snow.
      this.pillows = [];
      for (let x = 2; x < width; x += 7 + Math.random() * 9) this.pillows.push({ i: Math.min(this.count - 1, Math.round(x / COLUMN)), size: 0.62 + Math.random() * 0.6, sink: 0.5 + Math.random() * 0.7 });
      this.glints = Array.from({ length: Math.ceil(width / 40) }, () => ({ x: Math.random() * width, depth: 1 + Math.random() * 9, phase: Math.random() * Math.PI * 2, rate: 1 + Math.random() * 3 }));
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      this.ratio = ratio;
      this.canvas.width = Math.round(width * ratio);
      this.canvas.height = Math.round((PILE_ABOVE + PILE_BELOW) * ratio);
      this.dirty = true;
    }

    fill() {
      let total = 0;
      let limit = 0;
      for (let i = 0; i < this.count; i++) {
        total += this.heights[i];
        limit += this.limits[i];
      }
      return limit ? total / limit : 0;
    }

    add(center, height, spread) {
      const first = Math.max(0, Math.floor((center - spread * 2) / COLUMN));
      const last = Math.min(this.count - 1, Math.ceil((center + spread * 2) / COLUMN));
      for (let i = first; i <= last; i++) {
        const d = (i * COLUMN - center) / spread;
        const next = this.heights[i] + height * Math.exp(-d * d);
        this.heights[i] = Math.max(0, Math.min(this.limits[i], next));
      }
      this.dirty = true;
    }

    slump() {
      const STEEPEST = 1.5;
      let moved = false;
      for (let i = 0; i < this.count - 1; i++) {
        const difference = this.heights[i] - this.heights[i + 1];
        if (Math.abs(difference) <= STEEPEST) continue;
        const shift = (Math.abs(difference) - STEEPEST) * 0.25 * Math.sign(difference);
        const low = difference > 0 ? i + 1 : i;
        if (this.heights[low] + Math.abs(shift) > this.limits[low]) continue;
        this.heights[i] -= shift;
        this.heights[i + 1] += shift;
        moved = true;
      }
      if (moved) this.dirty = true;
    }

    temperature() {
      if (!this.tempEl) return null;
      const value = parseFloat(this.tempEl.textContent);
      return Number.isFinite(value) ? value : null;
    }

    update(dt, rect) {
      this.slump();
      const temp = this.temperature();
      const share = this.fill();
      if (temp !== null && temp >= WARM) {
        // Melting: the top comes down everywhere.
        const rate = temp >= HOT ? 2.2 : 0.35;
        for (let i = 0; i < this.count; i++) this.heights[i] = Math.max(0, this.heights[i] - rate * dt * (0.7 + 0.5 * this.lump(i * COLUMN)));
        this.state = temp >= HOT ? "melting fast" : "melting";
        this.dirty = true;
        return;
      }
      if (temp !== null) {
        // Cooled down: snow settles back faster than the flakes alone would bring it.
        if (share < 1) {
          for (let i = 0; i < this.count; i++) this.heights[i] = Math.min(this.limits[i], this.heights[i] + this.limits[i] * dt * 0.06);
          this.dirty = true;
        }
        this.state = "settling";
      }
      if (this.isGround) return;
      this.nextClump -= dt;
      if (this.nextClump <= 0) {
        this.nextClump = 5 + Math.random() * 10;
        if (share > 0.4 && !lowPower) this.shedClump(rect);
      }
    }

    // A chunk near one end lets go. It falls past the box, and breaks up on the way (see fracture).
    shedClump(rect) {
      const left = Math.random() < 0.5;
      const center = left ? this.radius + 12 : this.width - this.radius - 12;
      this.add(center, -this.maxHeight * 0.42, 15);
      const direction = left ? -1 : 1;
      // It starts on the curve of the corner and slides off it, outward and down.
      const inset = this.radius * 0.4;
      const x = left ? rect.left + inset : rect.right - inset;
      const startY = rect.top + this.dropAt(inset) - 3;
      if (particles.length < MAX_PARTICLES) {
        particles.push(makeChunk(x, startY, direction * (20 + Math.random() * 16), 6 + Math.random() * 12, 5.5 + Math.random() * 3.5, rect.bottom + 6));
      }
      for (let i = 0; i < 5 && particles.length < MAX_PARTICLES; i++) {
        particles.push(makePowder(x + direction * Math.random() * 8, startY + Math.random() * 10, direction * (6 + Math.random() * 12), 10 + Math.random() * 25, 5 + Math.random() * 7, rect.bottom + 6));
      }
    }

    trace(c, topOf, underOf, offset) {
      c.beginPath();
      c.moveTo(0, topOf(0) + offset);
      for (let i = 1; i < this.count - 1; i++) {
        c.quadraticCurveTo(i * COLUMN, topOf(i) + offset, (i + 0.5) * COLUMN, (topOf(i) + topOf(i + 1)) / 2 + offset);
      }
      c.lineTo(Math.min((this.count - 1) * COLUMN, this.width), topOf(this.count - 1) + offset);
      for (let i = this.count - 2; i > 0; i--) {
        c.quadraticCurveTo(i * COLUMN, underOf(i) + offset, (i - 0.5) * COLUMN, (underOf(i) + underOf(i - 1)) / 2 + offset);
      }
      c.closePath();
    }

    draw(seconds = 0) {
      if (!this.dirty) return;
      this.dirty = false;
      const c = this.c;
      c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
      c.clearRect(0, 0, this.width, PILE_ABOVE + PILE_BELOW);
      const fine = (i) => this.surface[i] * Math.min(1, this.heights[i] / 7);
      const top = (i) => PILE_ABOVE + this.base[i] - this.heights[i] - fine(i);
      const under = (i) => PILE_ABOVE + this.base[i] + 0.8 + this.sag[i] * Math.min(1, this.heights[i] / 7);
      const melting = this.state !== "settling";
      const topLine = (offset) => {
        c.beginPath();
        c.moveTo(0, top(0) + offset);
        for (let i = 1; i < this.count - 1; i++) {
          c.quadraticCurveTo(i * COLUMN, top(i) + offset, (i + 0.5) * COLUMN, (top(i) + top(i + 1)) / 2 + offset);
        }
      };

      // Icicles hang from the snow while there is snow to feed them.
      for (const { i, length } of this.icicles) {
        const grown = length * Math.min(1, this.heights[i] / 8);
        if (grown < 1.5) continue;
        const x = i * COLUMN;
        const y = under(i) - 1;
        const room = PILE_ABOVE + PILE_BELOW - y - 3;
        const tip = y + Math.min(grown, room);
        const ice = c.createLinearGradient(x - 2.2, 0, x + 2.2, 0);
        ice.addColorStop(0, "rgba(255,255,255,0.95)");
        ice.addColorStop(0.5, "rgba(200,228,250,0.6)");
        ice.addColorStop(1, "rgba(135,185,230,0.75)");
        c.fillStyle = ice;
        c.beginPath();
        c.moveTo(x - 2.2, y);
        c.lineTo(x + 2.2, y);
        c.quadraticCurveTo(x + 0.7, (y + tip) / 2, x + 0.1, tip);
        c.quadraticCurveTo(x - 0.7, (y + tip) / 2, x - 2.2, y);
        c.fill();
      }

      // Snow further back, a little in shadow, gives the pile depth.
      const backTop = (i) => PILE_ABOVE + this.base[i] - this.heights[i] * (0.82 + 0.28 * Math.sin((i * COLUMN) / 23 + this.seed));
      this.trace(c, backTop, (i) => PILE_ABOVE + this.base[i], 0);
      c.fillStyle = "#cfdeee";
      c.fill();

      // The body of the snow, with its soft shadow on the box beneath.
      this.trace(c, top, under, 0);
      c.save();
      c.shadowColor = "rgba(0, 10, 25, 0.5)";
      c.shadowBlur = 8;
      c.shadowOffsetY = 3;
      c.fillStyle = "#f4f8fc";
      c.fill();
      c.restore();

      c.save();
      this.trace(c, top, under, 0);
      c.clip();
      // Pillows: each mound lit from the upper left and falling into pale blue on its lower right.
      // Snow is white almost everywhere; only the hollows between mounds and the underside go blue.
      for (const pillow of this.pillows) {
        const height = this.heights[pillow.i];
        if (height < 1.5) continue;
        const r = Math.max(5, (5 + height * 0.55) * pillow.size);
        const x = pillow.i * COLUMN;
        const y = top(pillow.i) + r * pillow.sink;
        const shade = c.createRadialGradient(x - r * 0.38, y - r * 0.42, r * 0.08, x, y, r * 1.06);
        shade.addColorStop(0, "rgba(255,255,255,1)");
        shade.addColorStop(0.55, "rgba(249,251,254,1)");
        shade.addColorStop(0.82, "rgba(226,236,247,0.6)");
        shade.addColorStop(1, "rgba(214,228,243,0)");
        c.fillStyle = shade;
        c.beginPath();
        c.arc(x, y, r * 1.06, 0, Math.PI * 2);
        c.fill();
      }
      // Under the overhang less light reaches it.
      const depth = c.createLinearGradient(0, PILE_ABOVE - 2, 0, PILE_ABOVE + 11);
      depth.addColorStop(0, "rgba(130,168,212,0)");
      depth.addColorStop(1, "rgba(130,168,212,0.6)");
      c.fillStyle = depth;
      c.fillRect(0, 0, this.width, PILE_ABOVE + PILE_BELOW);
      c.fillStyle = c.createPattern(grain, "repeat");
      c.fillRect(0, 0, this.width, PILE_ABOVE + PILE_BELOW);
      if (melting) {
        // Wet snow turns slightly grey and glassy.
        c.fillStyle = "rgba(135,180,225,0.17)";
        c.fillRect(0, 0, this.width, PILE_ABOVE + PILE_BELOW);
      }
      c.restore();

      // In a light page the white needs a faint edge to read; on black this is invisible.
      this.trace(c, top, under, 0);
      c.lineWidth = 0.5;
      c.strokeStyle = "rgba(130, 165, 205, 0.32)";
      c.stroke();

      // Now and then a crystal catches the light.
      for (const glint of this.glints) {
        const i = Math.min(this.count - 1, Math.floor(glint.x / COLUMN));
        if (this.heights[i] < glint.depth + 2) continue;
        const shine = Math.max(0, Math.sin(seconds * glint.rate + glint.phase));
        if (shine < 0.82) continue;
        c.globalAlpha = (shine - 0.82) / 0.18;
        c.fillStyle = "#ffffff";
        c.beginPath();
        c.arc(glint.x, top(i) + glint.depth, 0.8, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
      }
    }
  }

  const startingShare = (pile) => (pile.isGround ? 0.8 : reduced ? 0.75 : pile.tempEl ? 0.65 : 0.6);

  // ---------- Words under the panels that melt ----------
  const gauges = [];
  function makeGauge(pile, afterEl, hint) {
    const gauge = document.createElement("p");
    gauge.className = "holiday-gauge";
    gauge.setAttribute("aria-hidden", "true");
    gauge.innerHTML = '<span class="holiday-gauge-track"><span class="holiday-gauge-fill"></span></span><span class="holiday-gauge-text"></span>';
    afterEl.after(gauge);
    gauges.push({ pile, hint, fill: gauge.querySelector(".holiday-gauge-fill"), text: gauge.querySelector(".holiday-gauge-text"), lastText: "" });
  }

  function updateGauges() {
    for (const g of gauges) {
      const share = g.pile.fill();
      g.fill.style.transform = `scaleX(${share.toFixed(3)})`;
      const percent = Math.round(share * 100);
      const text = reduced
        ? `Snow on this box: ${percent}%. A Warm or Hot CPU melts it.`
        : `Snow on this box: ${percent}%, ${g.pile.state}. A Warm or Hot CPU melts it.${g.hint}`;
      if (text !== g.lastText) {
        g.text.textContent = text;
        g.lastText = text;
      }
    }
  }

  function buildPiles() {
    const tempSources = new Map([
      [document.querySelector(".hero-instrument-frame"), document.getElementById("hero-temp")],
      [document.querySelector(".fan-demo-window"), document.getElementById("fan-demo-cpu")],
    ]);
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const pile = piles.find((p) => p.box === entry.target);
        if (!pile) continue;
        if (entry.isIntersecting) visiblePiles.add(pile);
        else visiblePiles.delete(pile);
      }
    }, { rootMargin: "60px" });
    document.querySelectorAll(".card, .plan-card, .assurance-item, .hero-instrument-frame, .showcase-diagram, .fan-demo-window, .compare-table-wrap, footer").forEach((box) => {
      const pile = new Pile(box, tempSources.get(box) || null);
      piles.push(pile);
      pile.draw();
      observer.observe(box);
      if (pile.tempEl) {
        const after = box.classList.contains("fan-demo-window")
          ? document.getElementById("fan-demo-caption")
          : document.getElementById("hero-instrument-caption");
        if (after) makeGauge(pile, after, box.classList.contains("fan-demo-window") ? " Blast cools it." : "");
      }
    });
    updateGauges();
    new ResizeObserver(() => {
      for (const pile of piles) {
        pile.fit();
        pile.draw();
      }
    }).observe(document.documentElement);
  }

  // ---------- Flakes ----------
  const MAX_CANVAS_PIXELS = 3000000;
  let flakeShare = 1; // lowered if this machine can't keep up
  let lowPower = false;
  let flakes = [];
  let width = 0;
  let height = 0;
  let ratio = 1;

  function makeFlake(atTop) {
    const pick = Math.random();
    let total = 0;
    let depthIndex = 0;
    for (let i = 0; i < DEPTHS.length; i++) {
      total += DEPTHS[i].share;
      if (pick <= total) { depthIndex = i; break; }
    }
    const depth = DEPTHS[depthIndex];
    return {
      x: Math.random() * width,
      y: atTop ? -28 : Math.random() * height,
      depthIndex,
      style: Math.floor(Math.random() * STYLES),
      alpha: depth.alpha,
      fall: 13 + depth.radius * (1.5 + Math.random() * 1.2),
      angle: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.9,
      tumble: 0.3 + Math.random() * 0.9, // real flakes rock as they fall, so they look thinner at times
      sway: 6 + Math.random() * (depth.radius * 2),
      swaySpeed: 0.25 + Math.random() * 0.5,
      phase: Math.random() * Math.PI * 2,
      gust: 0.4 + Math.random() * 0.8,
      age: 0,
      life: depthIndex === 0 ? 10 + Math.random() * 22 : 12 + Math.random() * 24, // many never land: they come apart in the air
    };
  }

  // The moment a flake gives way, its arms carry on as splinters.
  function breakFlake(f, x) {
    if (f.depthIndex === 0) return;
    const radius = DEPTHS[f.depthIndex].radius;
    const pieces = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < pieces && particles.length < MAX_PARTICLES; i++) {
      const a = Math.random() * Math.PI * 2;
      particles.push({
        kind: "shard",
        x: x + Math.cos(a) * radius * 0.4,
        y: f.y + Math.sin(a) * radius * 0.4,
        vx: Math.cos(a) * (3 + Math.random() * 8),
        vy: f.fall * 0.7 + Math.sin(a) * 5,
        angle: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 3,
        length: radius * (0.22 + Math.random() * 0.35),
        alpha: f.alpha,
        age: 0,
        life: 0.9 + Math.random() * 1.1,
        beside: -1e6,
      });
    }
  }

  function makeChunk(x, y, vx, vy, r, beside) {
    return {
      kind: "chunk",
      x, y, vx, vy, r, beside,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3.5,
      sprite: Math.floor(Math.random() * 3),
      terminal: 95 + Math.random() * 110,
      gravity: 240 + Math.random() * 90,
      nextBreak: 0.3 + Math.random() * 0.45,
      nextDust: 0.05,
    };
  }

  function makePowder(x, y, vx, vy, r, beside) {
    return { kind: "puff", x, y, vx, vy, r, beside, age: 0, life: 0.55 + Math.random() * 0.8 };
  }

  function makeCrumb(x, y, vx, vy, beside) {
    return {
      kind: "crumb",
      x, y, vx, vy, beside,
      r: 0.45 + Math.random() * 0.85,
      age: 0,
      life: 0.8 + Math.random() * 1.5,
      phase: Math.random() * Math.PI * 2,
      terminal: 28 + Math.random() * 45,
    };
  }

  // A chunk comes apart: a few smaller chunks, and a puff of powder at the break. Below a certain
  // size all that is left is crumbs, which thin out and vanish.
  function fracture(p, spawned) {
    for (let i = 0; i < 2 && spawned.length + particles.length < MAX_PARTICLES; i++) {
      spawned.push(makePowder(p.x + (Math.random() - 0.5) * p.r, p.y + (Math.random() - 0.5) * p.r, p.vx * 0.3 + (Math.random() - 0.5) * 12, p.vy * 0.45, p.r * (0.9 + Math.random()), p.beside));
    }
    if (p.r < 1.9) {
      const crumbs = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < crumbs && spawned.length + particles.length < MAX_PARTICLES; i++) {
        spawned.push(makeCrumb(p.x + (Math.random() - 0.5) * 3, p.y, p.vx * 0.3 + (Math.random() - 0.5) * 16, p.vy * 0.45, p.beside));
      }
      return;
    }
    const pieces = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < pieces && spawned.length + particles.length < MAX_PARTICLES; i++) {
      const child = makeChunk(p.x + (Math.random() - 0.5) * p.r, p.y + (Math.random() - 0.5) * p.r, p.vx + (Math.random() - 0.5) * 22, p.vy * (0.7 + Math.random() * 0.3), p.r * (0.48 + Math.random() * 0.2), p.beside);
      child.nextBreak = 0.3 + Math.random() * 0.55;
      spawned.push(child);
    }
    for (let i = 0; i < 3 && spawned.length + particles.length < MAX_PARTICLES; i++) {
      spawned.push(makeCrumb(p.x, p.y, (Math.random() - 0.5) * 22, p.vy * 0.5, p.beside));
    }
  }

  function fit() {
    width = window.innerWidth;
    height = window.innerHeight;
    // Flakes are soft and small, so they don't need every pixel of a 5K display. Capping the canvas
    // keeps it to a steady few megapixels on any screen.
    ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * height)));
    for (const layer of [canvas, fallingCanvas]) {
      layer.width = Math.round(width * ratio);
      layer.height = Math.round(height * ratio);
    }
    const wanted = Math.max(14, Math.round(Math.max(30, Math.min(150, (width * height) / 11000)) * flakeShare));
    while (flakes.length < wanted) flakes.push(makeFlake(false));
    flakes.length = wanted;
  }

  function drawFlakes(seconds) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const f of flakes) {
      const sprite = sprites[f.depthIndex][f.style];
      const x = f.x + Math.sin(seconds * f.swaySpeed + f.phase) * f.sway;
      const angle = f.angle + seconds * f.spin;
      const rock = 0.4 + 0.6 * Math.abs(Math.cos(seconds * f.tumble + f.phase));
      // In its last moment a flake thins and shrinks as it comes apart.
      const left = f.life - f.age;
      const fading = Math.max(0, Math.min(1, left / 1.3));
      const scale = 0.55 + 0.45 * fading;
      const cos = Math.cos(angle) * ratio * scale;
      const sin = Math.sin(angle) * ratio * scale;
      ctx.setTransform(cos, sin, -sin * rock, cos * rock, x * ratio, f.y * ratio);
      ctx.globalAlpha = f.alpha * fading;
      ctx.drawImage(sprite.canvas, -sprite.size / 2, -sprite.size / 2, sprite.size, sprite.size);
    }
    ctx.globalAlpha = 1;
  }

  // Beside its box a piece of snow is at full strength, in the gap where no text sits. Below the box
  // it joins the flakes' dimmed layer, so it can pass behind text. It breaks up until nothing is left.
  function drawParticles(dt, seconds) {
    fallingCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
    fallingCtx.clearRect(0, 0, width, height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const ground = groundPile ? groundPile.box.getBoundingClientRect() : null;
    const end = ground ? ground.top : document.documentElement.scrollHeight - window.scrollY;
    const spawned = [];
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      const layer = p.y > p.beside ? ctx : fallingCtx;
      const visible = p.y > -30 && p.y < height + 30;
      let gone = false;

      if (p.kind === "chunk") {
        p.vy = Math.min(p.terminal, p.vy + p.gravity * dt);
        p.vx *= 1 - dt * 0.8;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.angle += p.spin * dt;
        p.r = Math.max(0.6, p.r - dt * 0.55); // it wears away as it falls
        p.nextBreak -= dt;
        p.nextDust -= dt;
        if (p.nextDust <= 0) {
          p.nextDust = 0.05 + Math.random() * 0.07;
          if (spawned.length + particles.length < MAX_PARTICLES) spawned.push(makeCrumb(p.x + (Math.random() - 0.5) * p.r * 1.6, p.y - p.r * 0.5, p.vx * 0.2 + (Math.random() - 0.5) * 9, p.vy * 0.35, p.beside));
        }
        if (p.nextBreak <= 0 || p.y > end) {
          if (p.y <= end) fracture(p, spawned);
          else if (groundPile) groundPile.add(p.x - ground.left, 0.3 + p.r * 0.14, 9);
          gone = true;
        } else if (visible) {
          const size = p.r * 3;
          layer.save();
          layer.translate(p.x, p.y);
          layer.rotate(p.angle);
          layer.drawImage(lumpSprites[p.sprite], -size / 2, -size / 2, size, size);
          layer.restore();
        }
      } else if (p.kind === "crumb") {
        p.age += dt;
        p.vy = Math.min(p.terminal, p.vy + 90 * dt);
        p.vx *= 1 - dt * 1.4;
        p.x += (p.vx + Math.sin(seconds * 3 + p.phase) * 7) * dt;
        p.y += p.vy * dt;
        if (p.age >= p.life) {
          gone = true;
        } else if (p.y > end) {
          if (groundPile) groundPile.add(p.x - ground.left, 0.12, 6);
          gone = true;
        } else if (visible) {
          const share = 1 - p.age / p.life;
          layer.globalAlpha = Math.min(1, share * 1.6);
          layer.fillStyle = flakeColor;
          layer.beginPath();
          layer.arc(p.x, p.y, Math.max(0.2, p.r * share), 0, Math.PI * 2);
          layer.fill();
        }
      } else if (p.kind === "puff") {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 1 - dt * 1.8;
        p.vy *= 1 - dt * 1.2;
        const share = p.age / p.life;
        if (share >= 1) {
          gone = true;
        } else if (visible) {
          const size = p.r * 2 * (1 + share * 1.8);
          layer.globalAlpha = (1 - share) * (1 - share) * 0.4;
          layer.drawImage(puffSprite, p.x - size / 2, p.y - size / 2, size, size);
        }
      } else if (p.kind === "shard") {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.angle += p.spin * dt;
        const share = p.age / p.life;
        if (share >= 1) {
          gone = true;
        } else if (visible) {
          const length = p.length * (1 - share * 0.6);
          ctx.globalAlpha = p.alpha * (1 - share);
          ctx.strokeStyle = flakeColor;
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(p.x - Math.cos(p.angle) * length, p.y - Math.sin(p.angle) * length);
          ctx.lineTo(p.x + Math.cos(p.angle) * length, p.y + Math.sin(p.angle) * length);
          ctx.stroke();
        }
      }
      if (gone) particles.splice(i, 1);
    }
    for (const item of spawned) particles.push(item);
    fallingCtx.globalAlpha = 1;
    ctx.globalAlpha = 1;
  }

  buildSprites();
  fit();
  buildPiles();
  const groundPile = piles.find((pile) => pile.isGround) || null;
  window.addEventListener("resize", () => { fit(); if (reduced) drawFlakes(0); });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    buildSprites();
    if (reduced) drawFlakes(0);
  });
  if (reduced) { drawFlakes(0); return null; }

  let snowing = true;
  let last = performance.now();
  let lastScroll = window.scrollY;
  let lastGauge = 0;
  let lastGlint = 0;
  let framesSeen = 0;
  let framesSlow = 0;
  let lastPileDraw = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!snowing) return;
    const elapsed = now - last;
    if (elapsed < 32) return;
    last = now;
    const dt = Math.min(elapsed, 100) / 1000;
    const seconds = now / 1000;

    // A machine that can't hold about 18 frames a second gets less snow, in two steps, so the
    // page itself stays usable. A hidden tab's long gap isn't counted.
    if (elapsed < 500 && flakeShare > 0.25) {
      framesSeen++;
      if (elapsed > 55) framesSlow++;
      if (framesSeen >= 90) {
        if (framesSlow > framesSeen * 0.4) {
          flakeShare = flakeShare === 1 ? 0.5 : 0.25;
          lowPower = true;
          particles.length = 0;
          fit();
        }
        framesSeen = 0;
        framesSlow = 0;
      }
    }

    // Falling snow belongs to the page: it moves with the scroll.
    const scrollBy = window.scrollY - lastScroll;
    lastScroll = window.scrollY;
    if (scrollBy) {
      for (const p of particles) {
        p.y -= scrollBy;
        p.beside -= scrollBy;
      }
      for (const f of flakes) {
        f.y -= scrollBy * (0.55 + 0.15 * f.depthIndex);
        if (f.y < -28) f.y += height + 56;
        else if (f.y > height + 28) f.y -= height + 56;
      }
    }

    const rects = [];
    for (const pile of visiblePiles) {
      const rect = pile.box.getBoundingClientRect();
      rects.push([pile, rect]);
      pile.update(dt, rect);
    }

    // One wind for all the flakes, shifting slowly; near flakes feel it most.
    const wind = Math.sin(seconds * 0.11) * 12 + Math.sin(seconds * 0.31 + 1.3) * 7;
    for (const f of flakes) {
      const before = f.y;
      f.age += dt;
      f.y += f.fall * dt * (1 + 0.28 * Math.sin(seconds * f.gust + f.phase)); // air is never still
      f.x += wind * (0.35 + 0.25 * f.depthIndex) * dt;
      if (f.x < -30) f.x += width + 60;
      else if (f.x > width + 30) f.x -= width + 60;
      const x = f.x + Math.sin(seconds * f.swaySpeed + f.phase) * f.sway;
      if (f.age >= f.life) {
        breakFlake(f, x);
        Object.assign(f, makeFlake(true));
        continue;
      }
      if (f.depthIndex > 0) {
        for (const [pile, rect] of rects) {
          const surface = rect.top + pile.dropAt(x - rect.left);
          if (before < surface && f.y >= surface && x > rect.left + 1 && x < rect.right - 1) {
            pile.add(x - rect.left, 1.2 + DEPTHS[f.depthIndex].radius * 0.1, 10 + DEPTHS[f.depthIndex].radius);
            f.y = height + 100;
            break;
          }
        }
      }
      if (f.y > height + 28) Object.assign(f, makeFlake(true));
    }

    if (!lowPower && now - lastGlint > 170) {
      lastGlint = now;
      for (const [pile] of rects) pile.dirty = true;
    }
    if (now - lastPileDraw > (lowPower ? 250 : 64)) {
      lastPileDraw = now;
      for (const [pile] of rects) pile.draw(seconds);
    }
    drawFlakes(seconds);
    drawParticles(dt, seconds);
    if (now - lastGauge > 400) {
      lastGauge = now;
      updateGauges();
    }
  }
  requestAnimationFrame(frame);

  // Stops everything that moves. The piles stay where they lie.
  return (on) => {
    snowing = on;
    canvas.style.display = on ? "" : "none";
    fallingCanvas.style.display = on ? "" : "none";
    if (!on) particles.length = 0;
    last = performance.now();
  };
}

// The visitor's choice carries across pages, when the browser allows storage at all.
const holidaySnowChoice = {
  read() { try { return localStorage.getItem("macbreeze-holiday-snow"); } catch { return null; } },
  write(value) { try { localStorage.setItem("macbreeze-holiday-snow", value); } catch { /* the toggle still works on this page */ } },
};

if (holidayThemeOn) {
  document.documentElement.classList.add("holiday");
  // Decoration must never take the Buy and Download buttons down with it: the code wiring them runs
  // after this block, so a browser that chokes on the snow just goes without snow.
  let setSnowing = null;
  try {
    setSnowing = startHolidaySnow();
  } catch (error) {
    console.warn("Holiday snow is off:", error);
  }

  const row = document.createElement("div");
  row.className = "holiday-trees";
  row.setAttribute("aria-hidden", "true");
  row.innerHTML = holidayTree("c") + holidayTree("a") + holidayTree("b") + holidayTree("c", true) + holidayTree("b", true);
  const footer = document.querySelector("footer");
  if (footer) footer.before(row);

  if (setSnowing) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "btn btn-ghost holiday-snow-toggle";
    let on = holidaySnowChoice.read() !== "off";
    const apply = () => {
      setSnowing(on);
      toggle.textContent = on ? "Stop the snow" : "Let it snow";
      toggle.setAttribute("aria-pressed", String(on));
    };
    toggle.addEventListener("click", () => {
      on = !on;
      holidaySnowChoice.write(on ? "on" : "off");
      apply();
    });
    apply();
    // at the end of the page's main part, so a screen reader finds it when it jumps from part to part
    const main = document.querySelector("main");
    if (main) main.append(toggle);
    else row.before(toggle);
  }

  const side = (cls, small, big, flipped) => {
    const el = document.createElement("div");
    el.className = "holiday-side " + cls;
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = holidayTree(small, flipped) + holidayTree(big, flipped);
    return el;
  };
  document.body.append(side("holiday-side-left", "b", "a"), side("holiday-side-right", "c", "b", true));
}

// Stripe fills the code in by itself from this parameter, so nobody has to type it. A code Stripe
// does not know is ignored there and the usual price is charged.
function checkoutLink(product) {
  const link = PAYMENT_LINKS[product];
  return link && holidaySaleLive ? `${link}?prefilled_promo_code=${HOLIDAY.code}` : link;
}

if (holidaySaleLive) {
  document.querySelectorAll("[data-price]").forEach((el) => {
    el.textContent = HOLIDAY.prices[el.dataset.price];
  });
  document.querySelectorAll("[data-list]").forEach((el) => { el.hidden = true; });
  // Written here, not kept hidden in the pages: search engines read hidden text, and would offer a
  // sale that is not running.
  document.querySelectorAll("[data-was]").forEach((el) => {
    el.innerHTML = '<span class="holiday-sr-only">Was </span>' + HOLIDAY.was[el.dataset.was];
    el.hidden = false;
  });
  document.querySelectorAll(".holiday-banner").forEach((el) => {
    el.textContent = HOLIDAY.banner(HOLIDAY.code);
    el.hidden = false;
  });
}

document.querySelectorAll(".buy-link").forEach((el) => {
  el.addEventListener("click", (e) => {
    const url = checkoutLink(el.dataset.product);
    if (!url) return; // Unknown product: leave the link alone rather than sending someone nowhere.
    e.preventDefault();
    window.location.href = url;
  });
});

// Served from this site rather than from the GitHub release. The release's own
// /releases/latest/download/ URL depends on the asset being named exactly right, and a release
// published with a versioned filename silently turned the download button into a 404 while the
// release page itself looked perfectly fine. This path is a plain file in this repo: if it is
// wrong, it is wrong visibly, and it is fixed by pushing a commit.
// Goes through the licence server, which adds one to a download count and redirects straight to
// the file above. Static hosting keeps no logs at all, so without this there is no way to tell
// whether anyone is downloading MacBreeze — only how many Macs later launch it, which is a
// different and much later number. Nothing about the person is recorded, only the count.
const DOWNLOAD_URL = "https://license.macbreeze.app/download";

// A phone cannot open a Mac app, so there the same buttons hand over the site's address instead:
// through the phone's own share sheet (AirDrop, Quick Share, Mail, Messages), or as a copied link
// where the browser has no share sheet, as in the one inside Android apps.
// An iPad says it is a Mac. `standalone` exists only on iPhone and iPad, so a Mac with a touch
// screen is still taken for the Mac it is.
const SITE_URL = "https://macbreeze.app/";
const onPhone = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
  || (navigator.maxTouchPoints > 1 && "standalone" in navigator);

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* no clipboard access here: the older way still works in many of these browsers */ }
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  return copied;
}

if (onPhone) {
  const label = "Send to my Mac";
  const links = [...document.querySelectorAll(".download-link")];
  const announcer = document.createElement("div"); // a p would bring its margins and leave a strip under the footer
  announcer.className = "holiday-sr-only";
  announcer.setAttribute("role", "status");
  (document.querySelector("main") || document.body).append(announcer);
  let restore = 0;

  const report = (el, copied) => {
    const inBar = el.classList.contains("nav-cta");
    const full = copied ? "Link copied. Open it on your Mac." : "Open macbreeze.app on your Mac";
    clearTimeout(restore);
    links.forEach((link) => { link.textContent = label; });
    el.textContent = inBar ? (copied ? "Link copied" : "macbreeze.app") : full;
    announcer.textContent = full;
    restore = setTimeout(() => { el.textContent = label; announcer.textContent = ""; }, 4000);
  };

  links.forEach((el) => {
    el.textContent = label;
    el.href = SITE_URL; // a long press must not lead to the Mac file either
    el.setAttribute("role", "button"); // it does something here and leads nowhere
    el.addEventListener("keydown", (e) => {
      if (e.key !== " ") return; // Enter presses a link by itself, the space bar does not
      e.preventDefault();
      el.click();
    });
    el.addEventListener("click", async (e) => {
      e.preventDefault();
      if (navigator.share) {
        try {
          await navigator.share({ title: "MacBreeze for your Mac", text: "Open this on your Mac to download MacBreeze.", url: SITE_URL });
          return;
        } catch (error) {
          if (error.name === "AbortError") return; // the sheet was closed: nothing to say
        }
      }
      report(el, await copyText(SITE_URL));
    });
  });

  // One such button on a screen is enough: the one in the bar waits until the big ones are out of sight.
  const bar = document.querySelector(".nav-cta");
  const big = links.filter((el) => el !== bar);
  if (bar && big.length) {
    const inView = new Set();
    const watcher = new IntersectionObserver((entries) => {
      entries.forEach((entry) => { inView[entry.isIntersecting ? "add" : "delete"](entry.target); });
      bar.style.visibility = inView.size ? "hidden" : "";
    });
    big.forEach((el) => watcher.observe(el));
  }
} else {
  document.querySelectorAll(".download-link").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      window.location.href = DOWNLOAD_URL;
    });
  });
}

document.querySelectorAll(".tour-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    const target = tab.dataset.tour;
    document.querySelectorAll(".tour-tab").forEach((t) => {
      t.classList.toggle("active", t === tab);
      t.setAttribute("aria-selected", t === tab ? "true" : "false");
    });
    // On phones the tabs are a horizontal strip; keep the chosen one in view.
    tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    document.querySelectorAll(".tour-image").forEach((img) => {
      img.hidden = img.dataset.tourImage !== target;
    });
  });
});
