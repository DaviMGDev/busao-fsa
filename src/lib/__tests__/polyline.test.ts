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

  it('returns null when stops are far from the polyline (>250m)', () => {
    const sliced = slicePolylineBetweenStops(
      lShaped,
      [-12.263, -38.965], // ~330m south
      [-12.245, -38.95]
    );
    expect(sliced).toBeNull();
  });

  it('stays strictly on the road polyline (never pulls bus line off-road)', () => {
    const board: [number, number] = [-12.2606, -38.965]; // ~66m south of road
    const alight: [number, number] = [-12.245, -38.9494]; // ~66m east of road
    const sliced = slicePolylineBetweenStops(lShaped, board, alight);
    expect(sliced).not.toBeNull();
    // Start point must lie ON segment y=-12.26 (projected), not at raw off-road board coord
    expect(Math.abs(sliced![0][0] + 12.26)).toBeLessThan(1e-5);
    expect(Math.abs(sliced![0][1] + 38.965)).toBeLessThan(1e-4);
    // End point must lie ON segment x=-38.95 (projected), not at raw off-road alight coord
    expect(Math.abs(sliced![sliced!.length - 1][1] + 38.95)).toBeLessThan(1e-5);
    expect(Math.abs(sliced![sliced!.length - 1][0] + 12.245)).toBeLessThan(1e-4);
  });
});
