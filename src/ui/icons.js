// Vector icons drawn identically on canvas (VR panels) and as inline SVG (desktop HUD).
// Each icon is a list of SVG path strings in a 24×24 box.
export const ICONS = {
  play: ['M8 5.5v13l10.5-6.5z'],
  pause: ['M7 5h3.5v14H7z', 'M13.5 5H17v14h-3.5z'],
  replay: ['M12 5a7 7 0 1 1-6.6 4.7', 'M4 4.5v5h5'],
  help: ['M9.2 9.2a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.3', 'M12 17.2v.3'],
  menu: ['M5 7h14', 'M5 12h14', 'M5 17h14'],
  close: ['M6.5 6.5l11 11', 'M17.5 6.5l-11 11'],
  flask: ['M9.5 4h5', 'M10.5 4v5.2L5.6 17.6A1.6 1.6 0 0 0 7 20h10a1.6 1.6 0 0 0 1.4-2.4L13.5 9.2V4', 'M7.6 15h8.8'],
  list: ['M9 7h10', 'M9 12h10', 'M9 17h10', 'M5 7h.5', 'M5 12h.5', 'M5 17h.5'],
  home: ['M4.5 11 12 4.5l7.5 6.5', 'M6.5 9.8V19h11V9.8'],
  turnLeft: ['M9 7 5 11l4 4', 'M5 11h9a5 5 0 0 1 5 5v2'],
  turnRight: ['M15 7l4 4-4 4', 'M19 11h-9a5 5 0 0 0-5 5v2'],
  panel: ['M5 5.5h14v13H5z', 'M5 9.5h14'],
  target: ['M12 4v3', 'M12 17v3', 'M4 12h3', 'M17 12h3', 'M12 9a3 3 0 1 1 0 6a3 3 0 0 1 0-6'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  next: ['M5 12h13', 'M13 6.5l5.5 5.5-5.5 5.5'],
  back: ['M19 12H6', 'M11 6.5 5.5 12l5.5 5.5'],
  vr: ['M3.5 8.5h17v8h-5.5l-2-2.5h-2l-2 2.5H3.5z'],
  exit: ['M14 5h5v14h-5', 'M10 8l-4 4 4 4', 'M6 12h9'],
  restart: ['M5 12a7 7 0 1 0 2.1-5', 'M5 4.5v4h4'],
  download: ['M12 4.5v10', 'M7.5 10.5 12 15l4.5-4.5', 'M5 19.5h14'],
  sound: ['M5 9.5h3.5L13 5.5v13l-4.5-4H5z', 'M16 9a4 4 0 0 1 0 6'],
  series: ['M6 5h12', 'M6 9.5h9', 'M6 14h6', 'M6 18.5h3'],
  globe: ['M12 3.5a8.5 8.5 0 1 1 0 17a8.5 8.5 0 0 1 0-17', 'M3.5 12h17', 'M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5S9.6 5.8 12 3.5'],
  hand: ['M8 12V6.5a1.5 1.5 0 0 1 3 0V11', 'M11 10V5a1.5 1.5 0 0 1 3 0v5', 'M14 10V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5a5 5 0 0 1-4-2l-2.5-3.5a1.5 1.5 0 0 1 2.4-1.8L8 14'],
};

const FILLED = new Set(['play', 'pause']);

export function iconSVG(name, size = 18) {
  const paths = ICONS[name] || [];
  const filled = FILLED.has(name);
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="${filled ? 'currentColor' : 'none'}" stroke="${
    filled ? 'none' : 'currentColor'
  }" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${paths.map((d) => `<path d="${d}"/>`).join('')}</svg>`;
}

const cache = new Map();
export function drawIcon(ctx, name, x, y, size, color) {
  const paths = ICONS[name];
  if (!paths) return;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const d of paths) {
    let p = cache.get(d);
    if (!p) {
      p = new Path2D(d);
      cache.set(d, p);
    }
    if (FILLED.has(name)) ctx.fill(p);
    else ctx.stroke(p);
  }
  ctx.restore();
}
