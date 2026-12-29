import { describe, expect, it } from 'vitest';
import {
  decodePolyline,
  encodePolyline,
  slicePolylineBetweenStops,
} from '../polyline';

describe('polyline codec', () => {
  it('round-trips coordinates within precision 5 (1e-5 deg)', () => {
    const original: [number, number][] = [
      [-12.2664, -38.9663],
      [-12.2598, -38.9615],
      [-12.2528, -38.9384],
      [-12.1997, -38.9722],
    ];
    const encoded = encodePolyline(original);
    const decoded = decodePolyline(encoded);

    expect(decoded).toHaveLength(original.length);
    for (let i = 0; i < original.length; i++) {
      expect(Math.abs(decoded[i][0] - original[i][0])).toBeLessThan(1.5e-5);
      expect(Math.abs(decoded[i][1] - original[i][1])).toBeLessThan(1.5e-5);
    }
  });
});

describe('slicePolylineBetweenStops', () => {
  const lShaped: [number, number][] = [
    [-12.26, -38.97],
    [-12.26, -38.96],
    [-12.26, -38.95],
    [-12.25, -38.95],
    [-12.24, -38.95],
  ];

  it('extracts forward sub-segment preserving corner turns', () => {
    const sliced = slicePolylineBetweenStops(
      lShaped,
      [-12.26, -38.965],
      [-12.245, -38.95]
    );
    expect(sliced).not.toBeNull();
    expect(sliced!.length).toBeGreaterThanOrEqual(4);
    // Corner vertex (-12.26, -38.95) must be preserved
    expect(
      sliced!.some(([lat, lon]) => Math.abs(lat + 12.26) < 1e-4 && Math.abs(lon + 38.95) < 1e-4)
    ).toBe(true);
  });

  it('returns null when stops are far from the polyline (>60m)', () => {
    // ~150m off-ramp offset must return null instead of drawing a diagonal shortcut
    const sliced = slicePolylineBetweenStops(
      lShaped,
      [-12.2614, -38.965],
      [-12.245, -38.95]
    );
    expect(sliced).toBeNull();
  });

  it('connects seamlessly to board/alight stops within curb offset (10–60m)', () => {
    const board: [number, number] = [-12.2603, -38.965]; // ~33m south
    const alight: [number, number] = [-12.245, -38.9497]; // ~33m east
    const sliced = slicePolylineBetweenStops(lShaped, board, alight);
    expect(sliced).not.toBeNull();
    expect(sliced![0]).toEqual(board);
    expect(sliced![sliced!.length - 1]).toEqual(alight);
  });
});
