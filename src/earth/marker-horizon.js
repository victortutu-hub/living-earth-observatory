// Geographic visibility is separate from whether an event exists in a feed.
export function smoothstep(edge0, edge1, value) {
    const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

/** The facing (marker direction . camera direction) at which a marker raised to markerRadius dips below the limb. */
export function horizonFacingThreshold({ earthRadius = 2, markerRadius = 2.13, cameraDistance }) {
    if (!(earthRadius > 0 && markerRadius > earthRadius && cameraDistance > earthRadius)) return 0;
    const a = markerRadius * markerRadius * cameraDistance * cameraDistance;
    const b = -2 * earthRadius * earthRadius * markerRadius * cameraDistance;
    const c = earthRadius * earthRadius * (markerRadius * markerRadius + cameraDistance * cameraDistance) - a;
    return (-b - Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
}

/** LOT 78: the facing at which the event's own ground point (on the globe, radius earthRadius) reaches the limb: R / D. */
export function groundHorizonFacing({ earthRadius = 2, cameraDistance }) {
    return cameraDistance > earthRadius ? earthRadius / cameraDistance : 1;
}

/**
 * LOT 78: the facing below which a marker raised to markerRadius is drawn outside the globe's silhouette (in space).
 * The silhouette is seen at the angle L = asin(R / D) from the view axis; a point at radius r and angle a from the
 * camera direction (seen from the centre) lies on it when a = asin(R / r) - L. For r = R this is the ground horizon
 * (cos a = R / D); for a raised marker it is further in front: markers 900 km up stand off the limb before their
 * place reaches it (the outer ~8 % of the disc's radius at the default distance 6.65).
 */
export function silhouetteFacing({ earthRadius = 2, markerRadius = earthRadius, cameraDistance }) {
    const ground = groundHorizonFacing({ earthRadius, cameraDistance });
    if (!(markerRadius > earthRadius) || !(cameraDistance > earthRadius)) return ground;
    return Math.max(ground, Math.cos(Math.asin(earthRadius / markerRadius) - Math.asin(earthRadius / cameraDistance)));
}

/**
 * LOT 78: a marker is shown only while it is drawn on the disc: never for a place on the far hemisphere, never off the
 * limb in space. Before, the weight was 0.5 at the horizon of the raised marker (behind the limb), so far-side events
 * stood in space next to the disc (the orange wildfire markers of the tour's Himalaya shot, v4 1009Z at 26.7 s). Now:
 * 0 at the silhouette facing, 1 `transition` in front of it.
 */
export function markerHorizonWeight({ markerDirection, cameraDirection, earthRadius = 2, markerRadius = earthRadius, cameraDistance, transition = 0.06 }) {
    const facing = markerDirection.x * cameraDirection.x + markerDirection.y * cameraDirection.y + markerDirection.z * cameraDirection.z;
    const edge = silhouetteFacing({ earthRadius, markerRadius, cameraDistance });
    return smoothstep(edge, edge + transition, facing);
}
