// Brand colours, one per scene. Kept in a tiny module (no three.js) so the page's panels and lift
// can use them before the 3D world has loaded.

export const RED = '#d13639';
export const PURPLE = '#7b3fe4';
export const ORANGE = '#f08a24';
export const TEAL = '#1fb8a6';
export const PAPRIKA = '#c8553d';
export const RACING = '#f2b705';
export const PLAY = '#3b82d6';
export const SHOOTER = '#1e9e5a';
export const AGENCY = '#caff60'; // 1minus1 brand colour

/** Scene key -> accent colour */
export const accents = {
  riot: RED,
  evo: PURPLE,
  studio: ORANGE,
  lobby: TEAL,
  forza: RACING,
  ttgames: PLAY,
  ttk: SHOOTER,
  agency: AGENCY,
  kitchen: PAPRIKA,
};
