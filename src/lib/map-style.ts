import type { StyleSpecification } from 'maplibre-gl';

export type MapTheme = 'light' | 'dark';

const POSITRON_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

let baseStylePromise: Promise<StyleSpecification> | null = null;

async function fetchBaseStyle(): Promise<StyleSpecification> {
  if (!baseStylePromise) {
    baseStylePromise = fetch(POSITRON_STYLE_URL).then((res) => {
      if (!res.ok) throw new Error(`Failed to fetch OpenFreeMap style: ${res.status}`);
      return res.json() as Promise<StyleSpecification>;
    });
  }
  return baseStylePromise;
}

const MAP_PALETTE = {
  light: {
    background: '#edf0f5',
    water: '#b8d8f8',
    waterway: '#93c5fd',
    park: '#d4e8dc',
    landuse: '#e5e9f0',
    building: '#dde2ea',
    buildingOutline: '#cbd3df',
    roadMinor: '#ffffff',
    roadMinorCasing: '#d5dbe5',
    roadMajor: '#fef9ec',
    roadMajorCasing: '#e5d4a6',
    roadHighway: '#fde68a',
    roadHighwayCasing: '#d97706',
    rail: '#bcc5d1',
    boundary: '#94a3b8',
    labelText: '#334155',
    labelHalo: '#f8fafc',
  },
  dark: {
    background: '#0b0e14',
    water: '#0c2340',
    waterway: '#133158',
    park: '#10241d',
    landuse: '#10151e',
    building: '#161b24',
    buildingOutline: '#1f2633',
    roadMinor: '#1d2431',
    roadMinorCasing: '#121721',
    roadMajor: '#293447',
    roadMajorCasing: '#161c28',
    roadHighway: '#3b4a62',
    roadHighwayCasing: '#1c2432',
    rail: '#242d3d',
    boundary: '#334155',
    labelText: '#94a3b8',
    labelHalo: '#0b0e14',
  },
} as const;

export async function getBusaoMapStyle(theme: MapTheme): Promise<StyleSpecification> {
  const base = await fetchBaseStyle();
  const style = JSON.parse(JSON.stringify(base)) as StyleSpecification;
  const p = MAP_PALETTE[theme];

  for (const layer of style.layers) {
    const id = layer.id;
    const paint = (layer.paint ?? {}) as Record<string, unknown>;

    if (layer.type === 'background') {
      paint['background-color'] = p.background;
    } else if (id === 'water') {
      paint['fill-color'] = p.water;
    } else if (id === 'waterway') {
      paint['line-color'] = p.waterway;
    } else if (id === 'park' || id === 'landcover_wood') {
      paint['fill-color'] = p.park;
    } else if (id === 'landuse_residential') {
      paint['fill-color'] = p.landuse;
    } else if (id === 'aeroway-area') {
      paint['fill-color'] = p.landuse;
    } else if (id === 'building') {
      paint['fill-color'] = p.building;
      paint['fill-outline-color'] = p.buildingOutline;
    } else if (id === 'highway_path') {
      paint['line-color'] = p.roadMinorCasing;
    } else if (id === 'highway_minor') {
      paint['line-color'] = p.roadMinor;
    } else if (id === 'highway_major_casing' || id === 'highway_major_subtle') {
      paint['line-color'] = p.roadMajorCasing;
    } else if (id === 'highway_major_inner') {
      paint['line-color'] = p.roadMajor;
    } else if (
      id === 'highway_motorway_casing' ||
      id === 'highway_motorway_bridge_casing' ||
      id === 'tunnel_motorway_casing' ||
      id === 'highway_motorway_subtle'
    ) {
      paint['line-color'] = p.roadHighwayCasing;
    } else if (
      id === 'highway_motorway_inner' ||
      id === 'highway_motorway_bridge_inner' ||
      id === 'tunnel_motorway_inner'
    ) {
      paint['line-color'] = p.roadHighway;
    } else if (id.startsWith('railway')) {
      paint['line-color'] = p.rail;
    } else if (id.startsWith('boundary')) {
      paint['line-color'] = p.boundary;
    } else if (layer.type === 'symbol') {
      paint['text-color'] = p.labelText;
      paint['text-halo-color'] = p.labelHalo;
      paint['text-halo-width'] = 1.25;
    }

    layer.paint = paint as typeof layer.paint;
  }

  return style;
}
