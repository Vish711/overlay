// Pixel pets.
//
// Every animal is a 16 by 16 picture made of characters.
// Each character becomes a 4 by 4 block, so the pet is 64 by 64 on screen.
//
//   #  the pet's own color
//   e  eye
//   w  white
//   y  yellow
//   o  a small accent, such as a nose
//   .  empty, draw nothing
//
// Each animal has two pictures. We swap them to make it look like it is walking.

export interface Animal {
  name: string;
  shape: string;
  color: string;
}
export const SCALE = 4;
const SIZE = 16;

export const PETS: Animal[] = [
  { name: 'Cat', shape: 'cat', color: '#ff6b6b' },
  { name: 'Dog', shape: 'dog', color: '#4ecdc4' },
  { name: 'Ghost', shape: 'ghost', color: '#ffe66d' },
  { name: 'Fire', shape: 'fire', color: '#ff8a5c' },
  { name: 'Star', shape: 'star', color: '#a29bfe' },
  { name: 'Heart', shape: 'heart', color: '#fd79a8' }
];

const ART: { [shape: string]: string[][] } = {
  cat: [
    [
      '................',
      '...##......##...',
      '..#oo#....#oo#..',
      '..#..######..#..',
      '...##########...',
      '...###e##e###...',
      '...##########...',
      '...####oo####...',
      '....########....',
      '....###..###....',
      '...##......##...',
      '................',
      '................',
      '................',
      '................',
      '................'
    ],
    [
      '................',
      '...##......##...',
      '..#oo#....#oo#..',
      '..#..######..#..',
      '...##########...',
      '...###e##e###...',
      '...##########...',
      '...####oo####...',
      '....########....',
      '.....######.....',
      '....##....##....',
      '................',
      '................',
      '................',
      '................',
      '................'
    ]
  ],
  dog: [
    [
      '................',
      '..###......###..',
      '..#o#......#o#..',
      '..##############',
      '...###e####e###.',
      '...##########o#.',
      '....###########.',
      '....###....###..',
      '...##......##...',
      '....##....##....',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................'
    ],
    [
      '................',
      '..###......###..',
      '..#o#......#o#..',
      '..##############',
      '...###e####e###.',
      '...##########o#.',
      '....###########.',
      '.....######.....',
      '....##....##....',
      '...##......##...',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................'
    ]
  ],
  ghost: [
    [
      '................',
      '.....######.....',
      '...##########...',
      '..############..',
      '..###e####e###..',
      '..############..',
      '..###ww##ww###..',
      '..############..',
      '..############..',
      '..##..##..##..##',
      '..#..##..##..#..',
      '................',
      '................',
      '................',
      '................',
      '................'
    ],
    [
      '................',
      '.....######.....',
      '...##########...',
      '..############..',
      '..###e####e###..',
      '..############..',
      '..###ww##ww###..',
      '..############..',
      '..##..##..##..##',
      '..#..##..##..#..',
      '...##..##..##...',
      '................',
      '................',
      '................',
      '................',
      '................'
    ]
  ],
  fire: [
    [
      '................',
      '................',
      '.......##.......',
      '......#yy#......',
      '.....#yyyy#.....',
      '....#yy##yy#....',
      '...#yyy##yyy#...',
      '...##yyyyyy##...',
      '....#yyyyyy#....',
      '.....##yyy##....',
      '.......#y#......',
      '.......##.......',
      '................',
      '................',
      '................',
      '................'
    ],
    [
      '................',
      '......#yy#......',
      '.....#yyyy#.....',
      '....#yy##yy#....',
      '...#yyy##yyy#...',
      '...##yyyyyy##...',
      '....#yyyyyy#....',
      '.....##yyy##....',
      '.......#y#......',
      '.......##.......',
      '......#yy#......',
      '................',
      '................',
      '................',
      '................',
      '................'
    ]
  ],
  star: [
    [
      '................',
      '.......##.......',
      '......####......',
      '.....######.....',
      '..############..',
      '.##############.',
      '..############..',
      '.....######.....',
      '......####......',
      '.......##.......',
      '....##....##....',
      '...##......##...',
      '................',
      '................',
      '................',
      '................'
    ],
    [
      '................',
      '.......##.......',
      '......####......',
      '.....######.....',
      '..############..',
      '.######ww######.',
      '..############..',
      '.....######.....',
      '......####......',
      '.......##.......',
      '....##....##....',
      '...##......##...',
      '................',
      '................',
      '................',
      '................'
    ]
  ],
  heart: [
    [
      '................',
      '................',
      '...###....###...',
      '..#####..#####..',
      '.##############.',
      '.##############.',
      '..############..',
      '...##########...',
      '....########....',
      '.....######.....',
      '......####......',
      '.......##.......',
      '................',
      '................',
      '................',
      '................'
    ],
    [
      '................',
      '................',
      '...###....###...',
      '..#####..#####..',
      '.######ww######.',
      '.##############.',
      '..############..',
      '...##########...',
      '....########....',
      '.....######.....',
      '......####......',
      '.......##.......',
      '................',
      '................',
      '................',
      '................'
    ]
  ]
};

// Returns a list of pictures that are not 16 by 16. Empty means the art is fine.
export function checkArt(): string[] {
  const problems: string[] = [];
  const shapes = Object.keys(ART);
  for (let s = 0; s < shapes.length; s++) {
    const shape = shapes[s];
    const frames = ART[shape];
    for (let f = 0; f < frames.length; f++) {
      if (frames[f].length !== SIZE) {
        problems.push(shape + ' frame ' + f + ' has ' + frames[f].length + ' rows');
      }
      for (let y = 0; y < frames[f].length; y++) {
        if (frames[f][y].length !== SIZE) {
          problems.push(shape + ' frame ' + f + ' row ' + y + ' is ' + frames[f][y].length);
        }
      }
    }
  }
  return problems;
}

// Return a 16×16 grid of CSS colors for a given shape and frame.
// Uses the animal's color from PETS. Empty pixels are ''.
export function pixelsOf(shape: string, frame: number): string[][] {
  const pet = PETS.find(function (p) { return p.shape === shape; });
  if (!pet) return emptyGrid();
  const frames = ART[shape] || ART.cat;
  const rows = frames[Math.abs(frame) % frames.length];
  const grid: string[][] = [];
  for (let y = 0; y < SIZE; y++) {
    const row: string[] = [];
    for (let x = 0; x < SIZE; x++) {
      const ch = rows[y] ? rows[y].charAt(x) : '.';
      row.push(paintOf(ch, pet.color));
    }
    grid.push(row);
  }
  return grid;
}

function emptyGrid(): string[][] {
  const grid: string[][] = [];
  for (let y = 0; y < SIZE; y++) {
    grid.push(Array(SIZE).fill(''));
  }
  return grid;
}

function paintOf(ch: string, color: string): string {
  if (ch === '#') return color;
  if (ch === 'e') return '#1b1b1b';
  if (ch === 'w') return '#ffffff';
  if (ch === 'y') return '#ffe566';
  if (ch === 'o') return '#ffd1c4';
  return '';
}

export function frameCount(shape: string): number {
  const frames = ART[shape] || ART.cat;
  return frames.length;
}

// Move to the pet's center, flip if it faces left, then draw each
// colored character as a 4x4 block.
export function drawPet(ctx: CanvasRenderingContext2D, shape: string, frame: number, color: string, x: number, y: number, facing: number): void {
  const frames = ART[shape] || ART.cat;
  const rows = frames[Math.abs(frame) % frames.length];
  ctx.save();
  ctx.translate(Math.round(x + (SIZE * SCALE) / 2), Math.round(y + (SIZE * SCALE) / 2));
  if (facing < 0) ctx.scale(-1, 1);
  ctx.translate(-(SIZE * SCALE) / 2, -(SIZE * SCALE) / 2);
  for (let row = 0; row < rows.length; row++) {
    const line = rows[row];
    for (let col = 0; col < line.length; col++) {
      const paint = paintOf(line.charAt(col), color);
      if (!paint) continue;
      ctx.fillStyle = paint;
      ctx.fillRect(col * SCALE, row * SCALE, SCALE, SCALE);
    }
  }
  ctx.restore();
}

