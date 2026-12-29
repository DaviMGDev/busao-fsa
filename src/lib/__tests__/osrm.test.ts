import { describe, expect, it } from 'vitest';
import {
  buildOsrmDrivingUrl,
  compassBearing,
  computeWaypointsBearings,
  countSharpUTurns,
  isValidOsrmBusRoute,
  subsamplePoints,
} from '../osrm';

describe('compassBearing', () => {
  it('computes cardinal compass bearings accurately', () => {
    expect(compassBearing([-12.26, -38.96], [-12.25, -38.96])).toBe(0); // North
    expect(compassBearing([-12.26, -38.96], [-12.26, -38.95])).toBe(90); // East
    expect(compassBearing([-12.26, -38.96], [-12.27, -38.96])).toBe(180); // South
    expect(compassBearing([-12.26, -38.96], [-12.26, -38.97])).toBe(270); // West
  });
});

describe('computeWaypointsBearings & buildOsrmDrivingUrl', () => {
  const stops: [number, number][] = [
    [-12.22, -38.96],
    [-12.21, -38.96],
    [-12.2, -38.96],
  ];

  it('produces one bearing,range pair per waypoint', () => {
    const str = computeWaypointsBearings(stops, 45);
    expect(str.split(';')).toEqual(['0,45', '0,45', '0,45']);
  });

  it('always includes continue_straight=true and optionally bearings', () => {
    const withB = buildOsrmDrivingUrl('https://router.project-osrm.org', stops, true);
    expect(withB).toContain('continue_straight=true');
    expect(withB).toContain('bearings=');

    const withoutB = buildOsrmDrivingUrl('https://router.project-osrm.org', stops, false);
    expect(withoutB).toContain('continue_straight=true');
    expect(withoutB).not.toContain('bearings=');
  });
});

describe('subsamplePoints', () => {
  it('preserves first and last stop on long routes', () => {
    const pts: [number, number][] = Array.from({ length: 45 }, (_, i) => [
      -12.28 + i * 0.002,
      -38.96,
    ]);
    const sampled = subsamplePoints(pts, 20);
    expect(sampled).toHaveLength(20);
    expect(sampled[0]).toEqual(pts[0]);
    expect(sampled[sampled.length - 1]).toEqual(pts[pts.length - 1]);
  });
});

describe('countSharpUTurns & isValidOsrmBusRoute', () => {
  const br116Stops: [number, number][] = [
    [-12.224, -38.963],
    [-12.216, -38.963],
    [-12.208, -38.963],
    [-12.201, -38.963],
  ];

  it('accepts a realistic northbound corridor route with slight street curvature', () => {
    const cleanRoute: [number, number][] = [
      [-12.224, -38.963],
      [-12.22, -38.9628],
      [-12.216, -38.963],
      [-12.212, -38.9631],
      [-12.208, -38.963],
      [-12.201, -38.963],
    ];
    expect(countSharpUTurns(cleanRoute)).toBe(0);
    expect(isValidOsrmBusRoute(cleanRoute, br116Stops)).toBe(true);
  });

  it('rejects the BR-116 123A paperclip U-turn regression', () => {
    // Simulates southbound backtrack -> U-turn north -> overshoot -> U-turn south back to stop
    const paperclipRoute: [number, number][] = [
      [-12.224, -38.963],
      [-12.227, -38.9631], // wrong-way backtrack south ~330m
      [-12.224, -38.9629], // U-turn heading north
      [-12.201, -38.9629], // climb north past destination
      [-12.198, -38.9629], // overshoot north ~330m
      [-12.201, -38.9631], // U-turn back south
    ];
    expect(countSharpUTurns(paperclipRoute)).toBeGreaterThanOrEqual(2);
    expect(isValidOsrmBusRoute(paperclipRoute, br116Stops)).toBe(false);
  });

  it('rejects routes whose endpoints snap more than 200m away from stops', () => {
    const driftedRoute: [number, number][] = [
      [-12.224, -38.966], // ~325m west of first stop
      [-12.216, -38.963],
      [-12.208, -38.963],
      [-12.201, -38.963],
    ];
    expect(isValidOsrmBusRoute(driftedRoute, br116Stops)).toBe(false);
  });
});
