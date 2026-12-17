import { smooth, token } from './lib/util.js';

/**
 * The noise-cancelling picture, drawn behind the product so the wave runs into the cup.
 * Bright line: what you would hear. Ghost line: the room. Accent line: the opposite wave the chip plays.
 * With cancelling on, the bright line goes flat before it reaches the cup and stays flat on the far side.
 */
export class Waves {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 1;
    this.h = 1;
    this.dpr = 1;
    this.colors = { ink: '#fff', accent: '#9cf', ghost: '#9cf' };
  }

  readTokens() {
    this.colors = { ink: token('--color-ink'), accent: token('--color-accent'), ghost: token('--color-muted') };
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
  }

  static signal(x, t) {
    return (
      (0.55 * Math.sin(x * 0.021 - t * 2.6) +
        0.35 * Math.sin(x * 0.047 + t * 3.4) +
        0.22 * Math.sin(x * 0.0113 - t * 1.4 + 1.7) +
        0.12 * Math.sin(x * 0.19 - t * 7.1)) / 1.24
    );
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** xc, yc: the cup centre on screen. rc: its radius. anc: 0..1. */
  draw(t, { xc, yc, rc, anc }) {
    const { ctx, w, h, dpr, colors } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const A = Math.min(h * 0.075, 74);
    const step = 3;
    const zoneStart = xc - rc * 3.3;
    const zoneEnd = xc - rc * 1.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const trace = (fn, width, color, alpha, from = 0, to = w) => {
      ctx.beginPath();
      let first = true;
      for (let x = from; x <= to; x += step) {
        const y = yc + fn(x);
        if (first) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        first = false;
      }
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.stroke();
    };

    const noise = (x) => A * Waves.signal(x, t);
    const cancel = (x) => smooth(zoneStart, zoneEnd, x) * anc;

    // The room, ghosted, all the way to the cup.
    trace(noise, 1.2, colors.ghost, 0.35 * anc + 0.0, 0, xc - rc * 0.9);
    // The opposite wave, arriving as the line goes flat.
    trace((x) => -noise(x) * smooth(zoneStart, zoneEnd, x), 1.6, colors.accent, 0.95 * anc, zoneStart, xc - rc * 0.9);
    // What you hear.
    trace((x) => noise(x) * (1 - cancel(x)), 2.4, colors.ink, 1);

    ctx.globalAlpha = 1;
    // Fade the ends so the line does not stop at the glass.
    ctx.globalCompositeOperation = 'destination-in';
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.12, 'rgba(0,0,0,1)');
    g.addColorStop(0.9, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }
}
