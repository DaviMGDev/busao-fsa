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
    background: '#eef3f1',
    water: '#bae0f5',
    waterway: '#9cd0ee',
    park: '#d6ecdf',
    landuse: '#e6eeeb',
    building: '#dfe7e4',
    buildingOutline: '#cfd9d5',
    roadMinor: '#ffffff',
    roadMinorCasing: '#dde4e1',
    roadMajor: '#fef9e7',
    roadMajorCasing: '#e6d9a8',
    roadHighway: '#fde68a',
    roadHighwayCasing: '#d97706',
    rail: '#c4d0cb',
    boundary: '#9eb2ac',
    labelText: '#334155',
    labelHalo: '#f8fafc',
  },
  dark: {
    background: '#0c1418',
    water: '#0e2a3b',
    waterway: '#12384f',
    park: '#10261f',
    landuse: '#101b20',
    building: '#162229',
    buildingOutline: '#1f3038',
    roadMinor: '#1d2c35',
    roadMinorCasing: '#131e24',
    roadMajor: '#293d47',
    roadMajorCasing: '#162229',
    roadHighway: '#3b525c',
    roadHighwayCasing: '#1e2d34',
    rail: '#24353d',
    boundary: '#30464f',
    labelText: '#9cb0aa',
    labelHalo: '#0b1215',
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
