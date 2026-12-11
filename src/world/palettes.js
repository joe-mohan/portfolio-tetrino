import { rgb } from './rng.js';

// Block colours: what the tetrominoes are "made of". Colours multiply the paper (and the light),
// so '#ffffff' is plain paper. `tower` is the tower (and roof and crane); `city` is the
// neighbourhood: each building takes one of the five, and `vary` adds a little lightness
// difference between buildings. Pencil lines darken with the block colour.
export const BLOCKS = {
  paper: {
    label: 'Paper',
    tower: '#ffffff',
    city: ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff'],
    vary: 0,
  },
  stone: {
    label: 'Stone',
    tower: '#cfc6b8', // a shade darker than the paper: the tower reads as built, not drawn
    city: ['#ece6dc', '#dcdcd6', '#e8dccb', '#d9d6cf', '#e4e0d8'],
    vary: 0.08,
  },
  terracotta: {
    label: 'Terracotta',
    tower: '#c9ab8e',
    city: ['#e9c1a6', '#e6d3a3', '#c9d1b4', '#ccd5dc', '#e2cfc4'],
    vary: 0.08,
  },
  slate: {
    label: 'Slate',
    tower: '#9da3ad', // dark tower among pale neighbours
    city: ['#ebe5db', '#e3dccf', '#dfe2e3', '#e8ddd0', '#e2dfd8'],
    vary: 0.06,
  },
  colour: {
    label: 'Colour',
    tower: '#bdb5aa',
    city: ['#f2b8a2', '#f2d98c', '#a9d6c4', '#a9c4e8', '#d6b8e0'],
    vary: 0.05,
  },
};

/** Writes a palette into the shared uniforms (materials.js). */
export function applyBlocks(uniforms, name) {
  const p = BLOCKS[name] ?? BLOCKS.paper;
  uniforms.uTowerCol.value.set(...rgb(p.tower));
  p.city.forEach((c, i) => uniforms.uCityCols.value[i].set(...rgb(c)));
  uniforms.uCityVary.value = p.vary;
  return p;
}
