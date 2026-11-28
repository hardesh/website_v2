/**
 * Geometry of /images/horizon.jpg (1710 × 1160), measured once by eye.
 * Home's moving sky and the rise into Asteroid Field both draw against these numbers,
 * so they only line up with this photo.
 */
export const HORIZON_SRC = '/images/horizon.jpg';
export const HORIZON_ASPECT = 1710 / 1160;

/** Height of the Earth's edge, as a fraction of the image height, at horizontal position u (0 = left, 1 = right). */
export const limb = (u: number) => 0.543 + 0.035 * (2 * u - 1) * (2 * u - 1);
/** The edge's highest point (the middle), as a fraction of the image height. */
export const LIMB_TOP = 0.543;
/** Same point as a fraction of the image *width*: 0.543 / (1710 / 1160). */
export const LIMB_TOP_OF_WIDTH = LIMB_TOP / HORIZON_ASPECT;

/** On Asteroid Field the Earth's edge sits this far down the screen… */
export const RISE_LIMB_AT = 0.82;
/** …and the image is scaled up, if needed, so at least this much of the screen height is photo above the edge. */
export const RISE_MIN_SKY = 0.37;
/** Length of the rise (Home → Asteroid Field) and the fall back, in ms. Keep in sync with the CSS transitions. */
export const RISE_MS = 1300;

/** Width of the image on Asteroid Field for a viewport of vw × vh. Mirrors the CSS in AsteroidField.module.css. */
export const riseWidth = (vw: number, vh: number) => Math.max(vw, (RISE_MIN_SKY * vh) / LIMB_TOP_OF_WIDTH);

/** Height of 100svh in px (the small viewport: what the CSS on Asteroid Field uses). */
export function smallViewportHeight() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none';
  document.body.appendChild(probe);
  const h = probe.offsetHeight || window.innerHeight;
  probe.remove();
  return h;
}

/**
 * Transform that moves an element currently at `rect` to a box `targetWidth` wide whose top is at `targetTop`
 * (viewport px), horizontally centred on `centerX`. Assumes `transform-origin: 50% 0`.
 */
export function moveTo(rect: DOMRect, targetWidth: number, targetTop: number, centerX: number) {
  const s = targetWidth / rect.width;
  const x = centerX - (rect.left + rect.width / 2);
  const y = targetTop - rect.top;
  return `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(4)})`;
}
