const part = (id, kind, x, y, settings={}) => Object.freeze({id, kind, x, y, ...settings});
const receiver = (id, x, y, heading, target, threshold) =>
  part(id, 'receiver', x, y, {inputHeadings:Object.freeze([heading]), target, threshold});

function lesson(id, title, direction) {
  const upper = direction === -1;
  const bendY = upper ? 1 : 5;
  const lampY = upper ? 5 : 1;
  const side = upper ? 'S' : 'N';
  return Object.freeze({id, title, kind:'lesson', width:9, height:7, version:1, parts:Object.freeze([
    part('emitter','source',0,3,{heading:'E',amplitude:32}),
    part('lamp-split','splitter',1,3,{branchTurn:-direction}),
    part('fork','splitter',2,3,{branchTurn:direction}),
    part('phase','phase',4,3,{axis:'E',flipped:false,editable:'phase'}),
    part('first-mirror','mirror',2,bendY,{rotation:upper ? 0 : 1}),
    part('return-mirror','mirror',6,bendY,{rotation:upper ? 0 : 1,editable:'rotate'}),
    part('join','join',6,3,{inputHeadings:Object.freeze(['E',side]),outputHeading:'E'}),
    part('lamp-mirror','mirror',1,lampY,{rotation:upper ? 0 : 1,editable:'rotate'}),
    receiver('bright',3,lampY,'E','bright',256),
    receiver('dark',8,3,'E','dark',0),
  ])});
}

export const boards = Object.freeze([
  lesson('first-light','First light',-1),
  lesson('lower-deck','Lower deck',1),
  practice('first-light-drill'),
]);

// Plate-swap drill: the straight-arm plate already inverts the dark cancellation,
// a second non-inverting plate sits in the south-bound return arm, and the main
// fork can shut its gate to stop only the beam that feeds the dark port.
function practice(id) {
  return Object.freeze({
    id, title:'First light · plate-swap drill', kind:'practice', width:9, height:7, version:1,
    goal:Object.freeze({
      plates:Object.freeze({phase:false,'return-phase':true}),
      darkArrivals:Object.freeze([8,-8]),
      brightThreshold:256,
    }),
    parts:Object.freeze([
      part('emitter','source',0,3,{heading:'E',amplitude:32}),
      part('lamp-split','splitter',1,3,{branchTurn:1}),
      part('fork','splitter',2,3,{branchTurn:-1,gate:'open',editable:'gate'}),
      part('phase','phase',4,3,{axis:'E',flipped:true,editable:'phase'}),
      part('first-mirror','mirror',2,1,{rotation:0}),
      part('return-mirror','mirror',6,1,{rotation:1,editable:'rotate'}),
      part('return-phase','phase',6,2,{axis:'S',flipped:false,editable:'phase'}),
      part('join','join',6,3,{inputHeadings:Object.freeze(['E','S']),outputHeading:'E'}),
      part('lamp-mirror','mirror',1,5,{rotation:1,editable:'rotate'}),
      receiver('bright',3,5,'E','bright',256),
      receiver('dark',8,3,'E','dark',0),
    ]),
  });
}

export function getBoard(id) {
  const board = boards.find(entry => entry.id === id);
  if (!board) throw new RangeError('Unknown bench.');
  return board;
}

export function key(x,y) { return `${x},${y}`; }
export function inside(board,x,y) { return x >= 0 && y >= 0 && x < board.width && y < board.height; }
export function positionIndex(parts) {
  const index = new Map();
  for (const part of parts) {
    const position = key(part.x,part.y);
    if (index.has(position)) throw new RangeError(`Two parts at ${position}.`);
    index.set(position,part);
  }
  return index;
}
