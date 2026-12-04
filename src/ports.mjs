export const directions = Object.freeze(['N', 'E', 'S', 'W']);
export const offsets = Object.freeze({N:[0,-1], E:[1,0], S:[0,1], W:[-1,0]});

export function turn(direction, quarterTurns) {
  const index = directions.indexOf(direction);
  if (index < 0 || !Number.isInteger(quarterTurns)) throw new RangeError('Invalid direction or turn.');
  return directions[((index + quarterTurns) % 4 + 4) % 4];
}

export function turnFromDegrees(degrees) {
  if (!Number.isInteger(degrees) || degrees % 90) throw new RangeError('Use 90° turns.');
  return ((degrees / 90) % 4 + 4) % 4;
}

const slash = Object.freeze({N:'E', E:'N', S:'W', W:'S'});
const backslash = Object.freeze({N:'W', W:'N', S:'E', E:'S'});

export function send(part, heading, amplitude) {
  if (!part) return [{heading, amplitude}];
  const rotation = part.rotation ?? 0;
  switch (part.kind) {
    case 'mirror':
      return [{heading:(rotation % 2 === 0 ? slash : backslash)[heading], amplitude}];
    case 'splitter':
      if (heading !== turn('E', rotation)) return [];
      return [{heading, amplitude:amplitude / 2}, {heading:turn(heading, part.branchTurn), amplitude:amplitude / 2}];
    case 'join':
      if (!part.inputHeadings.some(direction => turn(direction, rotation) === heading)) return [];
      return [{heading:turn(part.outputHeading, rotation), amplitude}];
    case 'phase':
      if (turn(part.axis, rotation) !== heading && turn(part.axis, rotation + 2) !== heading) return [];
      return [{heading, amplitude:part.flipped ? -amplitude : amplitude}];
    default:
      return [];
  }
}
