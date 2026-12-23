// What stops a bullet, fitted to the props art/station.js draws. The big boxes in arena.js are for walking around.
// Each entry is [left, right, back, front, height] in metres from the prop's centre.
const crates = ({ w, d, h }) => [
  [-0.47 * w, 0.47 * w, -0.47 * d, 0.03 * d, 0.87],
  [-0.45 * w, 0.45 * w, 0.04 * d, 0.48 * d, 0.83],
  [-0.43 * w, 0.31 * w, -0.4 * d, 0.08 * d, h],
  [-0.14 * w, 0.38 * w, 0.08 * d, 0.44 * d, h - 0.1],
]
const wall = ({ w, d, h }) => [
  [-w / 2, w / 2, -0.2 * d, 0.2 * d, h],
  [-1.5, 1.5, 0.01 - d / 2, d / 2 - 0.01, 0.25],
  [-1.2, 1.2, 0.1 - d / 2, d / 2 - 0.1, 0.42],
  [-0.9, 0.9, 0.19 - d / 2, d / 2 - 0.19, 0.6],
]
const SOLID = {
  generator: ({ w, d }) => [
    [-w / 2, w / 2, 0.02 - d / 2, d / 2 - 0.02, 1.34],
    [-1.42, -0.05, -0.68, 0.68, 1.41],
    [0.22, 1.28, -0.48, 0.48, 1.42],
  ],
  relay: () => [
    [-1.6, 1.6, -0.75, 0.75, 0.34],
    [-1.22, -0.28, -0.4, 0.4, 1.12],
    [0.02, 1.54, -0.7, 0.7, 1.15],
  ],
  sandbags: wall,
  barricade: b => [...wall(b), [-1.05, -0.35, 0.24, 0.6, 0.7]],
  supplies: crates,
  pallet: crates,
  tank: () => [
    [-1.1, 1.1, -1.44, 1.44, 0.16],
    [-0.7, 0.38, -1.3, 0.54, 1.05],
    [-0.55, 0.23, -1.3, 0.54, 1.22],
    [-0.36, 0.04, -1.2, 0.44, 1.36],
    [-0.77, 0.77, 0.62, 1.3, 1.1],
  ],
  transformer: () => [
    [-1.4, 1.4, -0.8, 0.8, 0.26],
    [-1.15, 1.15, -0.55, 0.55, 1.24],
    [-1.07, 1.07, -0.72, 0.72, 1.1],
    ...[-0.72, 0, 0.72].map(x => [x - 0.1, x + 0.1, -0.1, 0.1, 1.45]),
  ],
}

export const solids = block => SOLID[block.kind](block).map(([left, right, back, front, h]) => ({
  minX: block.x + left, maxX: block.x + right, minZ: block.z + back, maxZ: block.z + front, h,
}))
