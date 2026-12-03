const bitPattern = /^%?QX?(\d+)\.([0-7])$/iu;
const spanPattern = /^%?Q([BWD])(\d+)$/iu;
const widths = Object.freeze({B: 8, W: 16, D: 32});

/** Parse only the v1 normalized process-image Q forms. Intervals are half-open bit ranges. */
export function parseOutputAddress(value) {
  if (typeof value !== 'string') return null;
  const bit = bitPattern.exec(value);
  const span = spanPattern.exec(value);
  const selected = bit ?? span;
  if (!selected || selected[0] !== value) return null;
  const byteOffset = Number(bit ? bit[1] : span[2]);
  const bitOffset = bit ? Number(bit[2]) : null;
  const size = bit ? 1 : widths[span[1].toUpperCase()];
  const startBit = byteOffset * 8 + (bitOffset ?? 0);
  const endBitExclusive = startBit + size;
  if (!Number.isSafeInteger(byteOffset) || !Number.isSafeInteger(endBitExclusive)) return null;
  const address = bit ? `%Q${byteOffset}.${bitOffset}` : `%Q${span[1].toUpperCase()}${byteOffset}`;
  return {address, byteOffset, bitOffset, startBit, endBitExclusive};
}

export const overlaps = (a, b) => a.startBit < b.endBitExclusive && b.startBit < a.endBitExclusive;
