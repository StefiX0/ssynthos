/**
 * SYNTH OS v2.0 — Monochrome Deep Space Parallax Starfield
 * Pure carbon-black (#06070A) canvas with multi-depth layers of crisp pure-white
 * (#FFFFFF) stars shifted via GPU-composited translate3d + lerp smoothing in
 * requestAnimationFrame. No colored nebulae or tinted background clouds.
 */

const LAYER_SPECS = [
  { count: 190, minR: 0.45, maxR: 0.9,  minAlpha: 0.16, maxAlpha: 0.44, depth: 10, seed: 101 },
  { count: 95,  minR: 0.8,  maxR: 1.35, minAlpha: 0.34, maxAlpha: 0.72, depth: 24, seed: 307 },
  { count: 38,  minR: 1.15, maxR: 1.9,  minAlpha: 0.58, maxAlpha: 0.95, depth: 44, seed: 719 }
];

function createPRNG(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function drawStarLayer(canvas, spec) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.clientWidth || window.innerWidth + 96;
  const height = canvas.clientHeight || window.innerHeight + 96;

  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const rand = createPRNG(spec.seed);

  for (let i = 0; i < spec.count; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const r = spec.minR + rand() * (spec.maxR - spec.minR);
    const alpha = spec.minAlpha + rand() * (spec.maxAlpha - spec.minAlpha);

    ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function initSpaceParallax(containerId = 'synth-space-canvas') {
  let container = document.getElementById(containerId);
  if (!container) {
    container = document.createElement('div');
    container.id = containerId;
    container.className = 'synth-space-canvas';
    container.setAttribute('aria-hidden', 'true');
    document.body.prepend(container);
  }

  container.innerHTML = '';

  const parallaxTargets = [];

  const starCanvases = LAYER_SPECS.map((spec) => {
    const layer = document.createElement('div');
    layer.className = 'synth-space-layer';

    const canvas = document.createElement('canvas');
    canvas.className = 'synth-stars-canvas';
    layer.appendChild(canvas);
    container.appendChild(layer);

    parallaxTargets.push({ el: layer, depth: spec.depth });
    return { canvas, spec };
  });

  const redrawAll = () => {
    starCanvases.forEach(({ canvas, spec }) => drawStarLayer(canvas, spec));
  };
  redrawAll();

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(redrawAll, 140);
  });

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) return;

  let targetX = 0;
  let targetY = 0;
  let currentX = 0;
  let currentY = 0;
  let hasPointerInput = false;
  let rafId = null;

  window.addEventListener(
    'pointermove',
    (e) => {
      hasPointerInput = true;
      const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      targetX = Math.max(-1, Math.min(1, nx));
      targetY = Math.max(-1, Math.min(1, ny));
    },
    { passive: true }
  );

  const lerpFactor = 0.055;

  const animate = (timestamp) => {
    if (!document.hidden) {
      if (!hasPointerInput) {
        targetX = Math.sin(timestamp * 0.00018) * 0.22;
        targetY = Math.cos(timestamp * 0.00014) * 0.16;
      }

      currentX += (targetX - currentX) * lerpFactor;
      currentY += (targetY - currentY) * lerpFactor;

      for (let i = 0; i < parallaxTargets.length; i++) {
        const { el, depth } = parallaxTargets[i];
        const tx = (-currentX * depth).toFixed(2);
        const ty = (-currentY * depth).toFixed(2);
        el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      }
    }
    rafId = requestAnimationFrame(animate);
  };

  rafId = requestAnimationFrame(animate);

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initSpaceParallax());
} else {
  initSpaceParallax();
}
