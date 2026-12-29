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
    background: '#f0f2ee',
    water: '#b9def2',
    waterway: '#97cce9',
    park: '#d6e9d9',
    landuse: '#e9ece6',
    building: '#e1e5df',
    buildingOutline: '#cfd5cc',
    roadMinor: '#ffffff',
    roadMinorCasing: '#dfe3dc',
    roadMajor: '#fdf8e6',
    roadMajorCasing: '#e3d5a5',
    roadHighway: '#fce28b',
    roadHighwayCasing: '#d97706',
    rail: '#c5ccc4',
    boundary: '#9ead9f',
    labelText: '#33413d',
    labelHalo: '#fafaf8',
  },
  dark: {
    background: '#090e11',
    water: '#0c2738',
    waterway: '#10354b',
    park: '#0f231c',
    landuse: '#0e171c',
    building: '#141f26',
    buildingOutline: '#1c2b34',
    roadMinor: '#1a2730',
    roadMinorCasing: '#111a20',
    roadMajor: '#253641',
    roadMajorCasing: '#141f26',
    roadHighway: '#354954',
    roadHighwayCasing: '#1b2830',
    rail: '#213038',
    boundary: '#2c3f49',
    labelText: '#97a8a2',
    labelHalo: '#090e11',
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
