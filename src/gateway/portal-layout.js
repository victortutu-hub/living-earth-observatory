function smoothstep(a, b, value) {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * From this width / height on the two gates stand side by side (they fit from 1.01 on); below it one under the other. COS-V2-26: there is nothing in between. Until then the places slid from one to the other
 * between 1.15 and 1.55, and on the way (1200 x 915, 1024 x 768) the second gate stood over the name of the first. The same number is in shaders/portal-shaders.js.
 */
export const SIDE_BY_SIDE = 1.12;
/** The drawn ring ends at this part of outerR; beyond it there is only its light. */
export const RING_EDGE = 0.87;

export function getPortalSlotGeometry(
  viewportWidth = window.innerWidth,
  viewportHeight = window.innerHeight,
  slotCount = 2,
) {
  const aspect = viewportWidth / Math.max(viewportHeight, 1);
  const layout = aspect >= SIDE_BY_SIDE ? 1 : 0;
  const radius = (1 - layout) * 0.24 + layout * 0.345;
  const normalizedCenters = slotCount <= 1
    ? [{ x: 0, y: 0.035 }]
    : [
        { x: layout * -0.54, y: (1 - layout) * 0.42 + layout * 0.035 },
        { x: layout * 0.54, y: (1 - layout) * -0.32 + layout * 0.035 },
      ];
  const toScreen = (center) => ({
    x: ((center.x / aspect) + 1) * 0.5 * viewportWidth,
    y: (1 - ((center.y + 1) * 0.5)) * viewportHeight,
  });
  const visibleOuterRadius = radius * 1.34 * viewportHeight * 0.5;
  const hitRadius = radius * 1.18 * viewportHeight * 0.5;

  return normalizedCenters.map((center, index) => ({
    id: `slot-${index}`,
    index,
    ...toScreen(center),
    normalizedX: center.x,
    normalizedY: center.y,
    radius,
    r: hitRadius,
    outerR: visibleOuterRadius,
  }));
}

export function positionPortalLabels({ labels, mobile, geometry = getPortalSlotGeometry() }) {
  const height = window.innerHeight;
  // COS-V2-26: on a low screen the names stand nearer to the rings, so that Living Cosmos has room under them; from 1000 px on nothing changes
  const low = mobile ? (height < 700 ? 1 : 0) : 1 - smoothstep(800, 1000, height);
  const gap = (mobile ? 10 : 16) - low * (mobile ? 2 : 5);
  geometry.forEach((portal) => {
    const label = labels.get(portal.id);
    if (!label) return;
    label.style.left = `${portal.x}px`;
    label.style.top = `${portal.y + portal.outerR * (1 - low * (1 - RING_EDGE)) + gap}px`;
  });
}
