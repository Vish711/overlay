import type { Mark } from './reactions.js';

// Pixel pets: the MottoMotto hippos.
//
// Every hippo is a 32 by 32 picture made of characters.
// Each character becomes a 2 by 2 block, so the pet is 64 by 64 on screen,
// the same size the movement, dragging and planner code expect.
//
//   #  the hippo's own color
//   d  the hippo's color, a little darker: spots, the jaw and the far legs
//   m  the hippo's color, lighter: the soles of the feet
//   n  the hippo's color, much darker: the knot of Wiggles' bow
//   q  gray: nostrils
//   k  outline and eyes, so a hippo shows up on any wallpaper
//   p  inside of the ears
//   b  blush
//   r  rose accent (cap, swim ring, bow, flower, heart)
//   w  white
//   y  butter yellow
//   g  sage green
//   .  empty, draw nothing
//
// Each hippo is seen from the side, facing right: a big blocky head in front
// with its own outline, the body and tail behind. drawPet flips it when it
// walks left. Only the top 26 rows are stored per hippo; walk() adds the
// legs and makes four frames: stand, one pair of legs lifted, stand, the other
// pair lifted.
//
// The shape ids (cat, dog, ...) are older than the hippos. They stay the same
// because each one picks how the pet moves in shared/movement.ts, and saved
// pets and the server use them too.

export interface Animal {
  name: string;
  shape: string;
  color: string;
}
export const SCALE = 2;
const SIZE = 32;

export const PETS: Animal[] = [
  { name: 'Snoozy', shape: 'cat', color: '#ff8000' },
  { name: 'Zoomy', shape: 'dog', color: '#47985b' },
  { name: 'Floaty', shape: 'ghost', color: '#4d1a1a' },
  { name: 'Wiggles', shape: 'fire', color: '#8a9daf' },
  { name: 'Dreamy', shape: 'star', color: '#8d6fc1' },
  { name: 'Huggy', shape: 'heart', color: '#c98b8b' }
];

// The hippo for a shape id. An unknown id is Snoozy, the first one,
// so the circle still has a picture instead of going blank.
export function hippoByShape(shape: string): Animal {
  for (let i = 0; i < PETS.length; i++) {
    if (PETS[i].shape === shape) return PETS[i];
  }
  return PETS[0];
}

// Enough of a server message to decide whose hippo the pink circle shows.
export interface HippoNote {
  type?: string;
  userId?: string;
  shape?: string;
  text?: string;
  pets?: Array<{ userId?: string; shape?: string }>;
}

// The hippo this account is using, from a pet line or the list sent on join.
// Null means leave the circle alone: a friend's pet, or a message that is not a pet.
export function myHippoShape(myId: string, msg: HippoNote): string | null {
  if (!myId || !msg) return null;
  if (msg.type === 'pet') {
    if (msg.userId !== myId || !msg.shape) return null;
    return hippoByShape(msg.shape).shape;
  }
  // Joining sends every pet at once. Take ours, and skip the others.
  if (msg.type === 'snapshot') {
    const pets = msg.pets || [];
    for (let i = 0; i < pets.length; i++) {
      const pet = pets[i];
      if (pet.userId === myId && pet.shape) return hippoByShape(pet.shape).shape;
    }
  }
  return null;
}

// The bottom 6 rows: all feet down, then each pair of legs lifted in turn.
const STAND = [
    '....k####kkkkkkkk####kkdddk.....',
    '....kmmmmkmmmmk.kmmmmkkmmmk.....',
    '.....kkkk.kkkk...kkkk..kkk......',
    '................................',
    '................................',
    '................................'
];
const STEP_A = [
    '....kmmmmkkkkkkkkmmmmkkdddk.....',
    '.....kkkkkmmmmk..kkkk.kmmmk.....',
    '..........kkkk.........kkk......',
    '................................',
    '................................',
    '................................'
];
const STEP_B = [
    '....k####kkkkkkkk####kkmmmk.....',
    '....kmmmmkkkkk..kmmmmk.kkk......',
    '.....kkkk........kkkk...........',
    '................................',
    '................................',
    '................................'
];

// Takes the top 26 rows of a hippo and returns its four walking frames.
function walk(top: string[]): string[][] {
  return [top.concat(STAND), top.concat(STEP_A), top.concat(STAND), top.concat(STEP_B)];
}

// One picture, shown twice, so the frame cycle does not swap in walking legs.
function still(picture: string[]): string[][] {
  return [picture, picture];
}

const ART: { [shape: string]: string[][] } = {
  // Snoozy: the orange face. Same drawing on both frames.
  cat: still([
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '........###......###............',
    '........#z#......#z#............',
    '........############............',
    '.........#wwu##uww#.............',
    '.........#wzz##zzw#.............',
    '.........##########.............',
    '.........##########.............',
    '........############............',
    '.......##############...........',
    '.......##############...........',
    '.......###uu####uu###...........',
    '.......##############...........',
    '........############............',
    '.........##########.............',
    '..........########..............',
    '...........ww..ww...............',
    '...........ww..ww...............',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ]),
  // Zoomy: the green side-view picture. Same drawing on both frames.
  dog: still([
    '................................',
    '................................',
    '................................',
    '...........##.........#.........',
    '..........#jj#.#####.#j#........',
    '..........##j#########j#........',
    '...........####z####z##.........',
    '...........###zsz##zsz#.........',
    '..........#####z####z###........',
    '.........################.......',
    '.........######ssssssssss.......',
    '.#############sshssssshsss......',
    '.############hssshssshssss......',
    '#############hssssssssssss......',
    '#############hhsssssssssh.......',
    '##############hhhsssshhhh.......',
    '################hhhhhhh.........',
    'h###################h...........',
    'h##################hh...........',
    'hhh###############hh............',
    '..h###############h.............',
    '..hh#hhhhhhhhhhhh#h.............',
    '..hh#h...h#hh..h##h.............',
    '..hh#h...h##h..h##h.............',
    '..hh#h...h##h..h##h.............',
    '...hhh...h##h..hhhh.............',
    '.........hhhh...................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ]),
  // Floaty: the brown face. Same drawing on both frames.
  ghost: still([
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '........###......###............',
    '........#z#......#z#............',
    '........############............',
    '.........#wwv##vww#.............',
    '.........#wzz##zzw#.............',
    '.........##########.............',
    '.........##########.............',
    '........############............',
    '.......##############...........',
    '.......##############...........',
    '.......###ii####ii###...........',
    '.......##############...........',
    '........############............',
    '.........##########.............',
    '..........########..............',
    '...........ww..ww...............',
    '...........ww..ww...............',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ]),
  // Wiggles: the blue side-view picture. Same drawing on both frames.
  fire: still([
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '...............oooo........oooo.',
    '..............ott#ooooooooo#ttoo',
    '..............oooo#########oooo.',
    '................o###########o...',
    '................o###########oo..',
    '................o###e######eoo..',
    '................o############o..',
    '...........ooo..o#############oo',
    '.........oooooooo##############o',
    '.......oo######ooo#############o',
    '......oo############e##########o',
    '.....oo###########o###eeeeeeeeeo',
    '....o#############o##########oo.',
    'oo..o##############o########oo..',
    '.o..o################ooooooo....',
    '..oo#######################o....',
    '...o#######################o....',
    '...o#######################o....',
    '...o#######################oo...',
    '....o#######################o...',
    '....o#######################o...',
    '....o####oooooo####o########o...',
    '.....o###o####o####oooooooo#o...',
    '.....o###o####oo###o...o####o...',
    '.....o###o####oo###o...o####o...',
    '.....ooooooooooooooo...oooooo...'
  ]),
  // Dreamy: the purple side-view picture. Same drawing on both frames.
  star: still([
    '................................',
    '................................',
    '................................',
    '...........##.........#.........',
    '..........#jj#.#####.#j#........',
    '..........##j#########j#........',
    '...........####z####z##.........',
    '...........###zcz##zcz#.........',
    '..........#####z####z###........',
    '.........################.......',
    '.........######cccccccccc.......',
    '.#############ccacccccaccc......',
    '.############acccacccacccc......',
    '#############acccccccccccc......',
    '#############aaccccccccca.......',
    '##############aaaccccaaaa.......',
    '################aaaaaaa.........',
    'a###################a...........',
    'a##################aa...........',
    'aaa###############aa............',
    '..a###############a.............',
    '..aa#aaaaaaaaaaaa#a.............',
    '..aa#a...a#aa..a##a.............',
    '..aa#a...a##a..a##a.............',
    '..aa#a...a##a..a##a.............',
    '...aaa...a##a..aaaa.............',
    '.........aaaa...................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ]),
  // Huggy: the pink side-view picture. Same drawing on both frames.
  heart: still([
    '................................',
    '................................',
    '................................',
    '..................t........t....',
    '..................t........t....',
    '..................tt......tt....',
    '...............oooott....ttoooo.',
    '..............ott#ooooooooo#ttoo',
    '..............oooo#########oooo.',
    '................o####f####f#o...',
    '................o##tttf#tft#oo..',
    '................o###ett#t##eoo..',
    '................o############o..',
    '...........ooo..o#############oo',
    '.........oooooooo##############o',
    '.......oo#####tooo#############o',
    '......oo#######ttt##e##########o',
    '.....ooo#########to###eeeeeeeeeo',
    '....o#############o##########oo.',
    'oo..o##############o########oo..',
    '.o..o###############tooooooo....',
    '..oot######################o....',
    '...ot######################o....',
    '...ot######################o....',
    '...ot######################oo...',
    '....ot######################o...',
    '....ot######################o...',
    '....ot###oooooot###o########o...',
    '.....ot##ottttot###oooooooo#o...',
    '.....ot##ottttoot##o...ottt#o...',
    '.....otttottttoot##o...ot###o...',
    '.....ooooooooooooooo...oooooo...'
  ])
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

// Mixes a #rrggbb color toward another one. amount 0 keeps it, 1 gives the other.
function mix(color: string, toward: number, amount: number): string {
  let out = '#';
  for (let i = 1; i < 7; i += 2) {
    const value = parseInt(color.slice(i, i + 2), 16);
    const mixed = Math.round(value + (toward - value) * amount);
    out += mixed.toString(16).padStart(2, '0');
  }
  return out;
}

// The muzzle, spot and nostril shades, worked out once per color.
const shades = new Map<string, { light: string; spot: string; dark: string }>();

function shadesOf(color: string): { light: string; spot: string; dark: string } {
  let found = shades.get(color);
  if (!found) {
    const valid = /^#[0-9a-fA-F]{6}$/.test(color);
    found = valid
      ? { light: mix(color, 255, 0.45), spot: mix(color, 0, 0.22), dark: mix(color, 0, 0.55) }
      : { light: color, spot: color, dark: '#3d322b' };
    shades.set(color, found);
  }
  return found;
}

function paintOf(ch: string, color: string): string {
  if (ch === '#') return color;
  if (ch === 'd') return shadesOf(color).spot;
  if (ch === 'm') return shadesOf(color).light;
  if (ch === 'n') return shadesOf(color).dark;
  if (ch === 'q') return '#7d7873';
  if (ch === 'k') return '#3d322b';
  if (ch === 'e') return '#555555';
  if (ch === 'f') return '#747474';
  if (ch === 'o') return '#838383';
  if (ch === 't') return '#cd7070';
  if (ch === 'a') return '#3a1b71';
  if (ch === 'c') return '#bbaed3';
  if (ch === 'j') return '#c1a66f';
  if (ch === 'u') return '#ff9999';
  if (ch === 'z') return '#000000';
  if (ch === 'h') return '#1b7131';
  if (ch === 's') return '#84b691';
  if (ch === 'i') return '#00a0ff';
  if (ch === 'v') return '#bf4040';
  if (ch === 'p') return '#e3b2ab';
  if (ch === 'b') return '#e8958f';
  if (ch === 'r') return '#d98c8c';
  if (ch === 'w') return '#ffffff';
  if (ch === 'y') return '#f2d98b';
  if (ch === 'g') return '#9db59a';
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

// Pictures that sit around a hippo: under it (puddle, dust) or over it (stars, moon, hearts).
// groundX and groundY are its feet on the floor, not the hopped drawing position.
export function drawMarks(ctx: CanvasRenderingContext2D, marks: Mark[], groundX: number, groundY: number, layer: 'under' | 'over'): void {
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i];
    const under = mark.kind === 'puddle' || mark.kind === 'dust';
    if (layer === 'under' ? !under : under) continue;
    ctx.save();
    ctx.translate(groundX + mark.dx, groundY + mark.dy);
    ctx.globalAlpha = Math.max(0, Math.min(1, mark.alpha));
    if (mark.kind === 'puddle') {
      ctx.fillStyle = '#8ec4d4';
      ctx.beginPath();
      ctx.ellipse(0, 0, mark.size, Math.max(3, mark.size * 0.28), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f7fcfe';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(-mark.size * 0.15, -1, mark.size * 0.45, Math.max(2, mark.size * 0.1), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (mark.kind === 'dust') {
      ctx.fillStyle = '#c8b6a4';
      ctx.beginPath();
      ctx.ellipse(0, 0, mark.size, mark.size * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (mark.kind === 'star') {
      ctx.rotate(mark.rot);
      ctx.fillStyle = '#f2d98b';
      ctx.beginPath();
      const spikes = 4;
      for (let s = 0; s < spikes * 2; s++) {
        const radius = s % 2 === 0 ? mark.size : mark.size * 0.4;
        const ang = (s / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
        const px = Math.cos(ang) * radius;
        const py = Math.sin(ang) * radius;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    } else if (mark.kind === 'squiggle') {
      ctx.strokeStyle = '#3d322b';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-mark.size / 2, 0);
      ctx.quadraticCurveTo(0, -7 * mark.rot, mark.size / 2, 2 * mark.rot);
      ctx.stroke();
    } else if (mark.kind === 'speed') {
      ctx.strokeStyle = '#3d322b';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      const dir = mark.rot < 0 ? -1 : 1;
      for (let line = 0; line < 3; line++) {
        const y = (line - 1) * 5;
        ctx.beginPath();
        ctx.moveTo(dir * -mark.size / 2, y);
        ctx.lineTo(dir * mark.size / 2, y);
        ctx.stroke();
      }
    } else if (mark.kind === 'moon') {
      ctx.fillStyle = '#f2d98b';
      ctx.beginPath();
      ctx.arc(0, 0, mark.size, 0.5, Math.PI * 1.7, false);
      ctx.arc(mark.size * 0.4, -mark.size * 0.15, mark.size * 0.78, Math.PI * 1.5, 0.7, true);
      ctx.fill();
    } else {
      const size = mark.size;
      ctx.fillStyle = '#d9a5a0';
      ctx.beginPath();
      ctx.moveTo(0, size * 0.9);
      ctx.bezierCurveTo(-size * 1.3, 0, -size * 0.6, -size * 0.9, 0, -size * 0.25);
      ctx.bezierCurveTo(size * 0.6, -size * 0.9, size * 1.3, 0, 0, size * 0.9);
      ctx.fill();
    }
    ctx.restore();
  }
}
