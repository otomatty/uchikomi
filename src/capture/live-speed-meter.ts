import { LiveSpeed } from '../core/live-speed';

export interface Box { x: number; y: number; width: number; height: number; }
const GAP = 6, EDGE = 4;

/**
 * Where the meter goes, in viewport pixels: above the game's top-right corner,
 * else to its right, else (only when allowed) inside the top-right corner.
 * Outside positions keep it off the pixels a tab capture reads for OCR.
 */
export function placeMeter(canvas: Box, meter: { width: number; height: number }, viewport: { width: number; height: number },
  allowInside: boolean): { x: number; y: number } | null {
  if (canvas.width <= 0 || canvas.height <= 0) return null;
  const right = canvas.x + canvas.width;
  const above = canvas.y - meter.height - GAP;
  if (above >= EDGE && right >= meter.width + EDGE) return { x: Math.min(right, viewport.width - EDGE) - meter.width, y: above };
  const beside = right + GAP;
  if (beside + meter.width <= viewport.width - EDGE) return { x: beside, y: Math.max(EDGE, canvas.y) };
  if (allowInside && canvas.width > meter.width + 16 && canvas.height > meter.height + 16) {
    // Keep it on screen when the game extends past the viewport's right edge.
    const x = Math.max(Math.max(EDGE, canvas.x) + 8, Math.min(right, viewport.width) - meter.width - 8);
    if (x + meter.width > viewport.width - EDGE + 0.5) return null;
    return { x, y: Math.max(EDGE, canvas.y) + 8 };
  }
  return null;
}

const STYLE = `:host{all:initial;position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;contain:layout style}
.m{display:flex;align-items:baseline;gap:6px;box-sizing:border-box;height:30px;padding:0 10px;border-radius:15px;
background:rgba(37,44,33,.82);color:#fffefa;font:500 12px/30px Inter,-apple-system,"Segoe UI","Noto Sans JP",Meiryo,sans-serif;
white-space:nowrap;font-variant-numeric:tabular-nums;box-shadow:0 1px 4px rgba(0,0,0,.18);transition:opacity .2s}
.m.idle{opacity:.55}b{font-size:17px;font-weight:600;min-width:2ch;text-align:right}span{font-size:10px;opacity:.8}
i{font-style:normal;font-size:10px;opacity:.7;margin-left:4px}@media (prefers-reduced-motion:reduce){.m{transition:none}}`;

export interface LiveSpeedMeter {
  record(at: number): void;
  /** Redraw for `now`; pass null as `canvas` to hide. */
  update(now: number, canvas: Element | null, allowInside: boolean): void;
  hide(): void;
  reset(): void;
  readonly element: HTMLElement | null;
}

/** A pointer-transparent badge in its own shadow root, so page styles and the game never interact with it. */
export function createLiveSpeedMeter(doc: Document): LiveSpeedMeter {
  const speed = new LiveSpeed();
  let host: HTMLElement | null = null, box: HTMLElement | null = null;
  let value: HTMLElement | null = null, peak: HTMLElement | null = null;
  let lastKeyAt = -Infinity;
  const build = () => {
    if (host) return host;
    host = doc.createElement('div');
    host.setAttribute('data-uchikomi-live-speed', '');
    host.setAttribute('aria-hidden', 'true');
    // Inline, so page stylesheets cannot move or reveal the host element.
    host.style.cssText = 'all:initial;position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;display:none';
    const root = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style'); style.textContent = STYLE;
    box = doc.createElement('div'); box.className = 'm';
    value = doc.createElement('b'); value.textContent = '0';
    const unit = doc.createElement('span'); unit.textContent = 'key/s';
    peak = doc.createElement('i'); peak.textContent = '最高 0';
    box.append(value, unit, peak);
    root.append(style, box);
    return host;
  };
  const hide = () => { if (host) host.style.display = 'none'; };
  return {
    get element() { return host; },
    record(at) { speed.record(at); lastKeyAt = at; },
    update(now, canvas, allowInside) {
      if (!canvas || !canvas.isConnected) { hide(); return; }
      const el = build();
      if (!el.isConnected) (doc.body ?? doc.documentElement).append(el);
      const view = doc.defaultView;
      const rect = canvas.getBoundingClientRect();
      const kps = speed.rate(now);
      value!.textContent = String(kps);
      peak!.textContent = `最高 ${speed.peak}`;
      box!.classList.toggle('idle', now - lastKeyAt > 3000);
      el.style.display = 'block';
      const measured = box!.getBoundingClientRect();
      const size = { width: measured.width || 118, height: measured.height || 30 };
      const at = placeMeter({ x: rect.left, y: rect.top, width: rect.width, height: rect.height }, size,
        { width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 }, allowInside);
      if (!at) { hide(); return; }
      el.style.transform = `translate(${Math.round(at.x)}px,${Math.round(at.y)}px)`;
    },
    hide,
    reset() { speed.reset(); lastKeyAt = -Infinity; if (value) value.textContent = '0'; if (peak) peak.textContent = '最高 0'; },
  };
}
