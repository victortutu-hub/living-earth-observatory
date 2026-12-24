// COS-06g: the figures of the constellations and asterisms in the sky of a star, pure (no DOM, no three.js, no request).
// The figures are INTERPRETIVE: a cultural convention (Stellarium, sky culture "modern", CC BY-SA 4.0), not a physical grouping.
// Their ends were matched to the stars of this data by identifier only (tools/build-cosmos.mjs, cosmos-figures.json); a line is
// drawn only when both of its ends are stars of this data. In the Time mode the lines follow their stars (PREDICTED); a line with
// a star moved across the sky only (COS-06h: no radial velocity measured) is approximate, dotted; a line with a star that is not
// moved (a radial velocity probably wrong, or no proper motion) is kept and marked.

export const FIGURES_TEXT = Object.freeze({
  interpretive: 'figures of the constellations: a cultural convention, not a physical grouping; most of their stars lie at very different distances',
  predicted: 'in time, the figures follow their stars; dotted: approximate (a star without a measured radial velocity, moved across the sky only); dash-dot: a star not moved',
  partial: 'dashed amber: a star of the figure that is not in this data (beyond 100 pc, or not matched by its identifier); not moved',
});

/**
 * The figures of cosmos-figures.json, ready to draw. -> { figures: [{ name, kind, state, segments: [[a, b]] }], missing, counts }
 * a, b: a star index (>= 0) or -(k + 1) for missing[k].
 */
export function createFigures(json) {
  const figures = json.figures.map((f) => {
    const segments = []; for (const line of f.lines) for (let k = 1; k < line.length; k += 1) if (line[k - 1] !== line[k]) segments.push([line[k - 1], line[k]]);
    return { id: f.id, name: f.name, kind: f.kind, state: f.state, segments };
  });
  return { figures, missing: json.missing, counts: json.counts, source: json.source };
}

/** The place of a missing end (pc, from the Sun): its Hipparcos direction and distance; null when none is given. */
export function missingPlace(m) {
  return m?.dir && m.distPc ? m.dir.map((v) => v * m.distPc) : null;
}

/**
 * What is drawn. count: the stars of the set loaded now; partial: "Show partial figures"; moving: per star 1 when it is moved in
 * space, 2 across the sky only, 0 not moved (cosmos-motion), null before the motions; inTime: the time shown is not now.
 * -> { lines: [{ figure, a, b, style }], figures: [index of the figures with a line drawn], notLoaded: n }
 * style: 'line' (both stars here), 'approximate' (COS-06h: one of them moved across the sky only, in time), 'still' (one of them
 * not moved, in time; before 'approximate'), 'missing' (one end not in this data).
 */
export function figureLines(set, { count, partial = false, moving = null, inTime = false }) {
  const lines = []; const shown = []; let notLoaded = 0;
  set.figures.forEach((f, n) => {
    if (f.state === 'absent' || (!partial && f.state !== 'complete')) return;
    let any = false;
    for (const [a, b] of f.segments) {
      if (a >= count || b >= count) { notLoaded += 1; continue; }
      if (a < 0 || b < 0) {
        if (!partial || (a < 0 && b < 0)) continue;
        const m = set.missing[-(a < 0 ? a : b) - 1]; if (!missingPlace(m)) continue;
        lines.push({ figure: n, a, b, style: 'missing' }); continue;
      }
      const still = inTime && moving && (!moving[a] || !moving[b]); const approximate = inTime && moving && (moving[a] === 2 || moving[b] === 2);
      lines.push({ figure: n, a, b, style: still ? 'still' : approximate ? 'approximate' : 'line' }); any = true;
    }
    if (any) shown.push(n);
  });
  return { lines, figures: shown, notLoaded };
}

/** The sentence of the panel: how many figures are drawn, and why the others are not. */
export function figuresNote(set, { partial, count, total }) {
  const c = set.counts; const complete = c.constellations.complete + c.asterisms.complete; const part = c.constellations.partial + c.asterisms.partial;
  const absent = c.constellations.absent + c.asterisms.absent;
  const lead = partial
    ? `${complete} complete and ${part} partial figures, out of ${c.figures}; ${absent} have no star in this data.`
    : `${complete} figures of ${c.figures} have all their stars in this data (within 100 pc); only they are drawn.`;
  return count < total ? `${lead} Load all the stars for the figures beyond 25 pc.` : lead;
}
