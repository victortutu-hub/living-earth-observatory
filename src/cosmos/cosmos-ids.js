// COS-04c: the Gaia DR4 source_id of every star (assets/cosmos/cosmos-ids.bin), pure (no DOM, no request). One signed 64-bit integer per
// star, little-endian, in the order of the star data; 0 for the stars that Gaia DR4 does not give. The file is asked for only
// when a star without a name is chosen or a Gaia number is searched.

const LARGEST = 2n ** 63n - 1n;

/** The digits of a text that looks like a Gaia number (10 digits or more, with or without "Gaia DR4" before them), or null. */
export const gaiaNumber = (text) => /^(?:gaia\s*(?:dr4)?\s*)?(\d{10,})$/i.exec(String(text).trim())?.[1] ?? null;

export function createGaiaIds(buffer, count) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length !== count * 8) throw new Error(`cosmos: ${bytes.length} bytes of identifiers for ${count} stars`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  return {
    /** As text: the numbers are larger than a Number can hold. null for a star that DR4 does not give. */
    at(i) { if (!Number.isInteger(i) || i < 0 || i >= count) return null; const id = view.getBigInt64(i * 8, true); return id === 0n ? null : String(id); },
    /** The index of the star with this source_id, or null. */
    find(digits) {
      const id = BigInt(digits); if (id <= 0n || id > LARGEST) return null;
      const low = Number(id & 0xffffffffn); const high = Number(id >> 32n);
      for (let i = 0; i < count; i += 1) if (view.getUint32(i * 8, true) === low && view.getUint32(i * 8 + 4, true) === high) return i;
      return null;
    },
  };
}
