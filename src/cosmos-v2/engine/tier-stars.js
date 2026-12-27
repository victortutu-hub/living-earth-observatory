// COS-V2-15: the stars of the first tier alone (within 100 pc), for the opening. NOT DEPLOYED (the engine of Living Cosmos v2).
//
// The cubes of the level set that the edge of 100 pc cuts hold three times as many stars as are inside it, and with only that tier on the others are
// never drawn. stars-100-<cube>.bin (tools/cosmos-v2/pack-loading.mjs), one small file per cube, holds a bit per star of the cube (inside or not) and
// the records of those inside, the same bytes as in the packs: the same stars, at the same numbers, in a third of the bytes. They are read whole, not
// as parts of one file: the opening reads all of them, and the browser keeps parts of a file only now and then (docs/cosmos-v2-loading.md). Pure but for the reads.
export const TIER_STARS_FORMAT = 'luminomorphism.cosmos-v2-tier-stars/2';
export const cubeFile = (block) => `stars-100-${block}.bin`;
/** meta: stars-100.json ({ cubes: [{ block, stars }] }); index: index.json; whole(name) -> ArrayBuffer; put(block, bits, records). */
export function createTierStars({ meta, index, whole, put, concurrency = 8 }) {
  if (meta.format !== TIER_STARS_FORMAT) throw new Error(`the stars of the first tier: format ${meta.format}, expected ${TIER_STARS_FORMAT}`);
  if (meta.levelsBuiltAt !== index.builtAt) throw new Error('the stars of the first tier were made for another set of stars');
  const cubes = new Map(meta.cubes.map((c) => [c.block, { ...c, bits: Math.ceil(index.blocks[c.block].count / 8) }])); const held = new Set(); const asked = new Map(); const stats = { requests: 0, bytes: 0 };
  async function load(b) {
    const c = cubes.get(b); const bytes = new Uint8Array(await whole(cubeFile(b))); if (bytes.length !== c.bits + c.stars * meta.recordBytes) throw new Error(`${cubeFile(b)}: ${bytes.length} bytes, expected ${c.bits + c.stars * meta.recordBytes}`);
    stats.requests += 1; stats.bytes += bytes.length; put(b, bytes.subarray(0, c.bits), bytes.subarray(c.bits)); held.add(b);
  }
  return {
    held, stats, holds: (b) => cubes.has(b),
    /** Forgets what is held: another tier is on, the cubes are those of the packs again. */
    forget() { held.clear(); },
    async ensure(blocks) {
      const mine = blocks.filter((b) => !held.has(b) && !asked.has(b)); const waits = new Set(blocks.map((b) => asked.get(b)).filter(Boolean)); let i = 0;
      const run = () => Promise.all(Array.from({ length: Math.min(concurrency, mine.length) }, async () => { while (i < mine.length) { const b = mine[i]; i += 1; await load(b); } }));
      if (mine.length) { const all = run(); for (const b of mine) asked.set(b, all); const free = () => { for (const b of mine) asked.delete(b); }; all.then(free, free); waits.add(all); }
      await Promise.all(waits);
    },
  };
}
