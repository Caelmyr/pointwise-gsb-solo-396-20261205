import assert from 'node:assert/strict';
import {test} from 'node:test';
import {boards, getBoard, inside, key, positionIndex} from '../src/boards.mjs';
import {send, turn, turnFromDegrees} from '../src/ports.mjs';
import {trace} from '../src/propagation.mjs';
import {complete, inspectReceivers} from '../src/receivers.mjs';
import {apply, evaluate, replay} from '../src/layout.mjs';
import {restore, serialize} from '../src/store.mjs';

const board = boards[0];
const rotate = id => ({id,action:'rotate'});
const phase = {id:'phase',action:'phase'};
const solvedMoves = [rotate('return-mirror'),rotate('lamp-mirror'),phase];
const mirror = rotation => ({kind:'mirror',rotation});
const source = {id:'src',kind:'source',x:0,y:2,heading:'E',amplitude:16};
const receiver = (id,x,y,inputs) => ({id,kind:'receiver',x,y,inputHeadings:inputs,target:'bright',threshold:1});
const loopBoard = {width:4,height:4,parts:[
  source,{id:'j',kind:'join',x:1,y:2,inputHeadings:['E','S'],outputHeading:'E'},
  {id:'f',kind:'splitter',x:2,y:2,branchTurn:-1},
  {id:'a',...mirror(0),x:3,y:2},{id:'b',...mirror(1),x:3,y:1},{id:'c',...mirror(0),x:1,y:1},
]};

test('look up the correct teaching board revision', () => assert.equal(getBoard('lower-deck').version,1));
test('deny a misspelled teaching bench', () => assert.throws(() => getBoard('unknown')));
test('coordinates at the exclusive grid edge fall outside', () => {
  assert.equal(inside(board,8,6),true);
  assert.equal(inside(board,9,6),false);
  assert.equal(inside(board,0,-1),false);
});
test('place the fork and dark receiver on actual occupied cells', () => {
  const cells = positionIndex(board.parts);
  assert.equal(cells.get(key(2,3)).id,'fork');
  assert.equal(cells.get(key(8,3)).id,'dark');
  assert.equal(cells.has(key(7,3)),false);
});
test('duplicate locations cannot replace a physical part', () => assert.throws(() => positionIndex([source,{...source,id:'other'}])));

test('TRAP-01 normalize negative turns and reject a partial turn', () => {
  assert.equal(turnFromDegrees(-90),turnFromDegrees(270));
  assert.equal(turn('E',-1),'N');
  assert.throws(() => turnFromDegrees(44));
});
test('TRAP-02 slash reflects two different approach directions to distinct outputs', () => {
  assert.deepEqual(['S','W','N','E'].map(heading => send(mirror(0),heading,9)[0].heading),['W','S','E','N']);
});
test('TRAP-03 split signed amplitude into independent half branches', () => {
  assert.deepEqual(send({kind:'splitter',rotation:1,branchTurn:-1},'S',-8),[{heading:'S',amplitude:-4},{heading:'E',amplitude:-4}]);
});
test('physical plate blocks cross-axis rays but flips both aligned headings', () => {
  const plate = {kind:'phase',axis:'E',flipped:true};
  assert.deepEqual(send(plate,'N',10),[]);
  assert.equal(send(plate,'W',10)[0].amplitude,-10);
});
test('a rotated joining block accepts only its rotated input headings', () => {
  const join = {kind:'join',inputHeadings:['E','S'],outputHeading:'E',rotation:1};
  assert.equal(send(join,'W',6)[0].heading,'S');
  assert.deepEqual(send(join,'E',6),[]);
});

test('TRAP-06 a directed loop terminates only its own branch', () => {
  const {stops} = trace(loopBoard);
  assert.deepEqual(stops.map(stop=>[stop.reason,stop.amplitude,stop.at]),[['loop',8,[2,2]],['edge',8,[2,-1]]]);
  assert.notEqual(stops[0].route,stops[1].route);
});
test('two real routes share an exit yet retain distinct paths and travel lengths', () => {
  const {beams} = evaluate(board,solvedMoves);
  const visits = beams.arrivals.get('dark');
  assert.deepEqual(visits.map(visit=>[visit.amplitude,visit.path.length]),[[-8,8],[8,12]]);
  assert.deepEqual(visits[0].path.at(-1).from,visits[1].path.at(-1).from);
  assert.notEqual(visits[0].route,visits[1].route);
});
test('a receiver reached through a sealed port gets no arrival', () => {
  const {stops,arrivals} = trace({width:3,height:3,parts:[source,receiver('r',2,2,['N'])]});
  assert.equal(arrivals.has('r'),false);
  assert.deepEqual(stops.map(stop=>stop.reason),['port']);
});
test('a ray entering from the allowed heading is absorbed before the edge', () => {
  const {stops,arrivals} = trace({width:3,height:3,parts:[source,receiver('r',2,2,['E'])]});
  assert.deepEqual(stops,[]);
  assert.deepEqual(arrivals.get('r')[0].at,[2,2]);
});
test('independent valid sources retain identity at the same receiver', () => {
  const dual = {width:4,height:4,parts:[source,{...source,id:'src2',x:2,y:0,heading:'S'},receiver('r',2,2,['E','S'])]};
  assert.deepEqual(trace(dual).arrivals.get('r').map(visit=>visit.source),['src','src2']);
});

test('TRAP-04 opposite signed real arrivals cancel after superposition', () => {
  const [dark] = inspectReceivers([board.parts.at(-1)],new Map([['dark',[{amplitude:8},{amplitude:-8}]]]));
  assert.deepEqual([dark.amplitude,dark.intensity,dark.state,dark.passes],[0,0,'cancelled',true]);
});
test('TRAP-05 a zero reading from an unplugged dark port fails the bench', () => {
  const readings = inspectReceivers(board.parts,new Map([['bright',[{amplitude:16}]]]));
  assert.equal(readings[0].passes,true);
  assert.equal(readings[1].state,'unfed');
  assert.equal(complete(readings),false);
});
test('brightness squares the net amplitude and includes the boundary', () => {
  const [lamp] = inspectReceivers([board.parts.at(-2)],new Map([['bright',[{amplitude:-17},{amplitude:1}]]]));
  assert.deepEqual([lamp.amplitude,lamp.intensity,lamp.passes],[-16,256,true]);
});
test('two equal sign visits brighten instead of cancel', () => {
  const readings = inspectReceivers(board.parts,new Map([['dark',[{amplitude:8},{amplitude:8}]]]));
  assert.equal(readings.at(-1).intensity,256);
  assert.equal(readings.at(-1).passes,false);
});
test('a level without receivers cannot be solved by vacuous truth', () => assert.equal(complete([]),false));

test('first light requires mirrors and a real phase change', () => {
  assert.equal(evaluate(board,[]).solved,false);
  assert.equal(evaluate(board,solvedMoves.slice(0,2)).solved,false);
  assert.equal(evaluate(board,solvedMoves).solved,true);
});
test('lower deck mirrors the real optical route independently', () => {
  const lower = evaluate(getBoard('lower-deck'),solvedMoves);
  assert.equal(lower.solved,true);
  assert.ok(lower.beams.arrivals.get('dark')[1].path.some(step=>step.to[0]===6 && step.to[1]===5));
});
test('undo rebuilds the same real intensities and does not mutate the board', () => {
  const before = evaluate(board,solvedMoves.slice(0,-1));
  assert.equal(before.receivers.at(-1).intensity,256);
  assert.equal(board.parts.find(part=>part.id==='phase').flipped,false);
});
test('player cannot move a factory-fitted fork', () => assert.throws(() => apply(board.parts,rotate('fork'))));
test('four turns and two plate toggles restore the original part state', () => {
  const prior = positionIndex(board.parts);
  const repeated = [phase,phase,...Array.from({length:4},()=>rotate('return-mirror'))];
  const after = positionIndex(replay(board,repeated));
  assert.deepEqual(after,prior);
});

test('TRAP-07 a valid move plus an unknown part rejects the entire import', () => {
  const run = JSON.parse(serialize(board,[phase]));
  run.moves.push(rotate('phantom'));
  assert.throws(() => restore(JSON.stringify(run)));
  assert.equal(evaluate(board,[]).parts.find(part=>part.id==='phase').flipped,false);
});
test('saved moves restore receiver results along with the active bench', () => {
  const original = getBoard('lower-deck');
  const run = restore(serialize(original,solvedMoves));
  assert.equal(run.board.id,'lower-deck');
  assert.equal(evaluate(run.board,run.moves).solved,true);
});
test('an older board revision rejects an otherwise legal move list', () => {
  const run = JSON.parse(serialize(board,solvedMoves));
  run.boardVersion = 0;
  assert.throws(() => restore(JSON.stringify(run)));
});
test('unknown save format rejects a matching bench and revision', () => {
  const run = JSON.parse(serialize(board,[]));
  run.format = 2;
  assert.throws(() => restore(JSON.stringify(run)));
});
test('opened moves discard incidental fields and preserve order', () => {
  const run = JSON.parse(serialize(board,solvedMoves));
  run.moves[0].extra = 'ignored';
  assert.deepEqual(restore(JSON.stringify(run)).moves,solvedMoves);
});
