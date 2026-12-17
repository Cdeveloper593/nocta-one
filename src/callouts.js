import { clamp, smooth } from './lib/util.js';

const NS = 'http://www.w3.org/2000/svg';

/** Labels pinned to parts of the exploded cup. Each follows its part through the 3D scene. */
export class Callouts {
  constructor(list, svg) {
    this.items = [...list.querySelectorAll('.callout')].map((el) => {
      const line = document.createElementNS(NS, 'line');
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('r', '3');
      svg.append(line, dot);
      return { el, line, dot, name: el.dataset.anchor, dir: el.dataset.side === 'top' ? -1 : 1, d: +el.dataset.d, dx: +(el.dataset.dx || 0) };
    });
    this.last = '';
  }

  /** e: how far the cup has come apart, 0..1. */
  update(stage, e, fade, vw, q = 0) {
    const solo = vw < 700; // phones: one label at a time, so none overlap
    const t6 = ((q - 0.34) / 0.36) * this.items.length;
    const s = clamp(vw / 1440, 0.5, 1);
    this.items.forEach((it, i) => {
      const a = solo
        ? smooth(i - 0.1, i + 0.25, t6) * (1 - smooth(i + 0.75, i + 1.1, t6)) * smooth(0.5, 0.7, e) * fade
        : smooth(0.55 + i * 0.045, 0.7 + i * 0.045, e) * fade;
      const on = a > 0.003;
      it.el.style.visibility = on ? 'visible' : 'hidden';
      it.line.style.visibility = it.dot.style.visibility = on ? 'visible' : 'hidden';
      if (!on) return;
      const p = stage.project(stage.hp.anchors[it.name]);
      // Phones: the label always sits under the parts, in the empty space, and stays on screen.
      const dir = solo ? 1 : it.dir;
      const ly = p.y + (solo ? 88 : it.dir * it.d * s);
      const lx = solo ? clamp(p.x, 84, vw - 84) : p.x + it.dx * s;
      it.el.style.opacity = a.toFixed(3);
      it.el.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0) translate(-50%, ${dir < 0 ? '-100%' : '0%'})`;
      it.line.setAttribute('x1', p.x.toFixed(1));
      it.line.setAttribute('y1', p.y.toFixed(1));
      it.line.setAttribute('x2', lx.toFixed(1));
      it.line.setAttribute('y2', (ly - dir * 8).toFixed(1));
      it.dot.setAttribute('cx', p.x.toFixed(1));
      it.dot.setAttribute('cy', p.y.toFixed(1));
      it.line.style.opacity = it.dot.style.opacity = a.toFixed(3);
    });
  }
}
