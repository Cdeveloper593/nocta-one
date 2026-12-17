import { clamp, lerp, smooth } from './lib/util.js';

/**
 * The giant type. One persistent word, HEAR, and a second word that changes with each chapter.
 * In the hero HEAR is the poster. After it, HEAR drops to sit on top of the second word as a lockup
 * at the foot of the screen. Everything is positioned with transforms; nothing here reflows per frame.
 */
export class Giant {
  constructor(root) {
    this.hear = root.querySelector('[data-hear]');
    this.wrap = root.querySelector('[data-words]');
    this.words = [...root.querySelectorAll('[data-word]')];
    this.capRatio = 0.69;
    this.bl = 0.82;
    this.v = { w: 0, h: 0 };
    this.m = null;
  }

  /** Measure the faces once they are loaded, then fit every word to the container. */
  measure(vw, vh, portrait = false) {
    this.portrait = portrait;
    this.v = { w: vw, h: vh };
    const gutter = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gutter')) || 64;
    const container = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--container')) || 1440;
    const left = Math.max(0, (vw - container) / 2) + gutter;
    const avail = Math.min(vw, container) - gutter * 2;

    for (const el of [this.hear, ...this.words]) el.style.setProperty('--fs', '100px');
    const w100 = (el) => el.getBoundingClientRect().width;

    // Baseline offset: a zero-size inline-block sits on the baseline.
    const probe = document.createElement('span');
    probe.style.cssText = 'display:inline-block;width:0;height:0';
    this.words[0].appendChild(probe);
    const top = this.words[0].getBoundingClientRect().top;
    this.bl = (probe.getBoundingClientRect().bottom - top) / 100;
    probe.remove();

    // Cap height from the face itself.
    try {
      const c = document.createElement('canvas').getContext('2d');
      c.font = '900 100px "Archivo Variable"';
      c.fontStretch = 'expanded';
      const a = c.measureText('H').actualBoundingBoxAscent;
      if (a > 40 && a < 100) this.capRatio = a / 100;
    } catch (e) { /* the default is close */ }

    const capLimit = vh * 0.26;
    const sizes = this.words.map((el) => {
      const w = w100(el);
      return Math.min((avail / w) * 100, capLimit / this.capRatio);
    });
    const heroW = w100(this.hear);
    const fsHero = Math.min(((avail * (portrait ? 1 : 0.9)) / heroW) * 100, (vh * 0.34) / this.capRatio);
    const fsSmall = portrait ? clamp(vh * 0.075, 36, 72) : clamp(vh * 0.11, 44, 120);

    this.words.forEach((el, i) => el.style.setProperty('--fs', `${sizes[i].toFixed(2)}px`));
    this.hear.style.setProperty('--fs', `${fsHero.toFixed(2)}px`);

    const padB = Math.max(24, vh * 0.045) + 2;
    const base = vh - padB; // baseline of the second word
    const caps = sizes.map((s) => s * this.capRatio);
    const capSmall = fsSmall * this.capRatio;
    const gap = vh * 0.035;

    this.m = {
      left, avail, base, sizes, caps, fsHero, fsSmall, capSmall, gap,
      heroW: (heroW / 100) * fsHero,
      scale: fsSmall / fsHero,
      lockup: vh - (base - Math.max(...caps) - gap - capSmall) // distance from the bottom edge to the lockup's top
    };
    this.wrap.style.setProperty('--mask-h', `${(base + 8).toFixed(1)}px`);
    document.documentElement.style.setProperty('--lockup', `${this.m.lockup.toFixed(0)}px`);
  }

  /** ci: blended chapter index (hero is 0, the first word's chapter is 1). */
  update(ci) {
    const m = this.m;
    if (!m) return;
    const i = Math.min(Math.floor(ci), this.words.length);
    const f = ci - i; // 0..1 across a hand-over

    // HEAR: from the poster to the lockup, early in the first hand-over.
    const k = ci >= 1 ? 1 : smooth(0, 0.62, ci);
    const heroTx = (this.v.w - m.heroW) / 2;
    const heroBase = this.v.h * (this.portrait ? 0.21 : 0.47) + (m.fsHero * this.capRatio) / 2;
    const heroTy = heroBase - this.bl * m.fsHero;

    const capFrom = i >= 1 ? m.caps[i - 1] : m.caps[0];
    const capTo = i >= 1 ? m.caps[Math.min(i, m.caps.length - 1)] : m.caps[0];
    const cap = lerp(capFrom, capTo, smooth(0.45, 0.9, f));
    const smallBase = m.base - cap - m.gap;
    const smallTy = smallBase - this.bl * m.fsSmall;

    const tx = lerp(heroTx, m.left, k);
    const ty = lerp(heroTy, smallTy, k);
    const sc = lerp(1, m.scale, k);
    this.hear.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${sc.toFixed(4)})`;

    // Words: the old one sinks into the floor, then the new one rises out of it.
    this.words.forEach((el, w) => {
      const chapter = w + 1;
      let hide = 1; // 0 = in place, 1 = fully below the mask
      if (ci >= chapter && ci < chapter + 1) hide = ci === chapter ? 0 : smooth(0, 0.45, f);
      if (ci >= chapter - 1 && ci < chapter) hide = 1 - smooth(0.55, 1, f);
      if (ci === chapter) hide = 0;
      const sink = m.caps[w] + 40;
      const y = m.base - this.bl * m.sizes[w] + hide * sink;
      el.style.transform = `translate3d(${m.left.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    });
  }
}
