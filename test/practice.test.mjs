import assert from 'node:assert/strict';
import {test} from 'node:test';
import {boards, getBoard, key} from '../src/boards.mjs';
import {trace} from '../src/propagation.mjs';
import {evaluate} from '../src/layout.mjs';
import {
  applyStep, endLayout, getWorkOrder, inspectOrder, replaySteps, runSequence, snapshot, stepTypes, workOrders,
} from '../src/practice.mjs';
import {restore, serialize, serializePractice} from '../src/store.mjs';

const drill = getBoard('first-light-drill');
const plate = id => ({type:'phase',id});
const couple = {type:'couple'};
const gate = {type:'gate'};
const at = (visit,x,y) => visit.path.some(edge => edge.to[0] === x && edge.to[1] === y);

test('the two teaching boards are kept beside the new practice drill', () => {
  assert.deepEqual(boards.map(board => board.id),['first-light','lower-deck','first-light-drill']);
  assert.equal(getBoard('first-light').kind,'lesson');
  assert.equal(drill.kind,'practice');
});

test('the drill starts with both teaching mirrors set and the straight plate inverted', () => {
  const parts = Object.fromEntries(drill.parts.map(part => [part.id,part]));
  assert.equal(parts['return-mirror'].rotation,1);
  assert.equal(parts['lamp-mirror'].rotation,1);  assert.equal(parts.phase.flipped,true);
  assert.equal(parts['return-phase'].flipped,false);
  assert.equal(parts['return-phase'].axis,'S');
  assert.deepEqual([parts['return-phase'].x,parts['return-phase'].y],[6,2]);
  assert.equal(parts.fork.gate,'open');
  assert.equal(parts.fork.editable,'gate');
  assert.equal(getBoard('first-light').parts.find(part => part.id === 'fork').editable,undefined);
});

test('the return plate really intercepts south-bound light through cell (6,2)', () => {
  const shot = snapshot(drill,[]);
  const returning = shot.dark.visits.find(visit => at(visit,6,2));
  assert.ok(returning,'a dark arrival must traverse (6,2)');
  assert.equal(returning.amplitude,8);
});

test('the opening snapshot already holds two real opposing arrivals behind a zero dark port', () => {
  const shot = snapshot(drill,[]);
  assert.equal(shot.bright.intensity,256);
  assert.equal(shot.bright.passes,true);
  assert.equal(shot.dark.intensity,0);
  assert.equal(shot.dark.state,'cancelled');
  assert.equal(shot.blocked,false);
  assert.equal(shot.leak,false);
  assert.deepEqual(shot.dark.visits.map(visit => visit.amplitude),[-8,8]);
  assert.deepEqual(shot.plateStates,{phase:true,'return-phase':false});
});

test('the linked crank swaps inversion in one mechanical submission and restores identical readings', () => {
  const shots = runSequence(drill,[couple]);
  const end = shots[1];
  assert.deepEqual(end.plateStates,{phase:false,'return-phase':true});
  assert.equal(end.bright.intensity,256);
  assert.equal(end.dark.intensity,0);
  assert.equal(end.dark.state,'cancelled');
  assert.deepEqual(end.dark.visits.map(visit => visit.amplitude),[8,-8]);
  assert.equal(end.leak,false);
  // The two static states share brightness but keep separately drawn route signs.
  assert.notDeepEqual(shots[0].dark.visits.map(v => v.amplitude),shots[1].dark.visits.map(v => v.amplitude));
});

test('flipping either single plate leaks 256 with equal-sign arrivals, in either order', () => {
  const straightFirst = runSequence(drill,[plate('phase'),plate('return-phase')]);
  assert.deepEqual(straightFirst[1].dark.visits.map(v => v.amplitude),[8,8]);
  assert.equal(straightFirst[1].dark.intensity,256);
  assert.equal(straightFirst[1].dark.state,'lit');
  assert.equal(straightFirst[1].leak,true);
  assert.equal(straightFirst[2].dark.state,'cancelled');
  const returnFirst = runSequence(drill,[plate('return-phase'),plate('phase')]);
  assert.deepEqual(returnFirst[1].dark.visits.map(v => v.amplitude),[-8,-8]);
  assert.equal(returnFirst[1].dark.intensity,256);
  assert.equal(returnFirst[1].leak,true);
  assert.equal(returnFirst[2].dark.state,'cancelled');
});

test('the linked order passes the coupled process but rejects both single-plate processes', () => {
  const linked = inspectOrder(drill,[couple],'linked');
  assert.equal(linked.passes,true);
  assert.equal(linked.maxBlockedRun,0);
  assert.equal(linked.firstFault,null);
  for (const steps of [[plate('phase'),plate('return-phase')],[plate('return-phase'),plate('phase')]]) {
    const report = inspectOrder(drill,steps,'linked');
    assert.equal(report.passes,false);
    assert.equal(report.firstFault,1);
    assert.match(report.checks[1].problems[0],/leaked/);
  }
  // The coupled process cannot be replayed under a gate-only order.
  assert.equal(inspectOrder(drill,[couple],'gate-3').passes,false);
  assert.equal(inspectOrder(drill,[couple],'gate-3').firstFault,1);
});

test('the four-step gate process blocks only the dark-bound beam and marks blocked, never cancelled', () => {
  const steps = [gate,plate('phase'),plate('return-phase'),gate];
  const shots = runSequence(drill,steps);
  for (const index of [1,2,3]) {
    const shot = shots[index];
    assert.equal(shot.blocked,true);
    assert.equal(shot.dark.state,'blocked');
    assert.equal(shot.dark.cancelled,false);
    assert.equal(shot.dark.intensity,0);
    assert.equal(shot.dark.visits.length,0);
    assert.equal(shot.leak,false);
    assert.equal(shot.bright.intensity,256);
    assert.deepEqual(shot.gates.map(stop => stop.position),[key(2,3)]);
    assert.equal(shot.gates[0].amplitude,16);
  }
  const behindGate = shots[3];
  assert.deepEqual(behindGate.plateStates,{phase:false,'return-phase':true});
  const reopened = shots[4];
  assert.equal(reopened.blocked,false);
  assert.equal(reopened.dark.state,'cancelled');
  assert.deepEqual(reopened.dark.visits.map(v => v.amplitude),[8,-8]);
  assert.equal(reopened.gates.length,0);
});

test('a gate stop is a distinct stop reason recorded by the propagation trace', () => {
  const closed = replaySteps(drill,[gate]);
  const beams = trace(drill,closed);
  assert.deepEqual(beams.stops.map(stop => [stop.reason,stop.at]),[['gate',[2,3]]]);
  assert.equal(beams.arrivals.has('dark'),false);
});

test('the three-step gate order passes the four-step process and the two-step recheck names the over-limit step', () => {
  const steps = [gate,plate('phase'),plate('return-phase'),gate];
  const lenient = inspectOrder(drill,steps,'gate-3');
  assert.equal(lenient.passes,true);
  assert.equal(lenient.maxBlockedRun,3);
  assert.deepEqual(lenient.end.plates,{phase:false,'return-phase':true});
  assert.deepEqual(lenient.end.darkArrivals,[8,-8]);
  const strict = inspectOrder(drill,steps,'gate-2');
  assert.equal(strict.passes,false);
  assert.equal(strict.firstFault,3);
  assert.equal(strict.maxBlockedRun,3);
  assert.match(strict.checks[3].problems.find(Boolean),/over the 2-step limit/);
  // The linked order refuses the very first gate move.
  assert.equal(inspectOrder(drill,steps,'linked').firstFault,1);
  // The old single-plate order fails the gate orders immediately on its leak.
  assert.equal(inspectOrder(drill,[plate('phase'),plate('return-phase')],'gate-3').firstFault,1);
});

test('a blocked dark port with no arrivals cannot satisfy the dark receiver goal', () => {
  const report = inspectOrder(drill,[gate],'gate-3');
  assert.equal(report.checks[1].blocked,true);
  assert.equal(report.checks[1].leak,false);
  assert.equal(report.passes,false);
  assert.equal(report.firstFault,1);
  assert.match(report.checks[1].problems[0],/ending layout/);
  // Without the ending requirement the blocked step itself is legal under gate-3.
  const partial = inspectOrder(drill,[gate],'gate-3',{requireEnding:false});
  assert.equal(partial.passes,true);
  assert.equal(partial.firstFault,null);
  assert.deepEqual(partial.checks[1].problems,[]);
});

test('cutting a step and choosing a different next step recomputes every later record', () => {
  const steps = [gate,plate('phase'),plate('return-phase'),gate];
  const before = runSequence(drill,steps);
  const cut = steps.slice(0,2);
  const after = runSequence(drill,[...cut,couple]);
  assert.equal(after.length,4);
  assert.equal(after[2].blocked,true);
  assert.equal(after[3].blocked,true);
  assert.equal(after[3].dark.state,'blocked');
  assert.deepEqual(after[3].plateStates,{phase:true,'return-phase':true});
  assert.notDeepEqual(before[3].plateStates,after[3].plateStates);
  // Releasing the gate while both plates invert lights the dark port: the
  // truncated branch must be finished, not silently treated as a cancellation.
  const released = runSequence(drill,[...cut,couple,gate]);
  assert.equal(released[4].dark.state,'lit');
  assert.equal(released[4].dark.intensity,256);
  // Both orders reject this mixed rework, each for its own rule.
  assert.equal(inspectOrder(drill,[...cut,couple,gate],'linked').firstFault,1);
  assert.equal(inspectOrder(drill,[...cut,couple,gate],'gate-3').checks[3].problems.some(text => text.includes('linked-crank')),true);
  // The gate order accepts finishing the swap behind the gate and reopening.
  const gateFinish = runSequence(drill,[...cut,plate('return-phase'),gate]);
  assert.deepEqual(gateFinish[4].plateStates,{phase:false,'return-phase':true});
  assert.equal(gateFinish[4].dark.state,'cancelled');
  assert.equal(inspectOrder(drill,[...cut,plate('return-phase'),gate],'gate-3').passes,true);
});

test('unknown step types and gate moves on a teaching bench are rejected', () => {
  assert.throws(() => applyStep(drill.parts,{type:'teleport'}));
  assert.throws(() => applyStep(getBoard('first-light').parts,gate));
  assert.throws(() => applyStep(drill.parts,plate('lamp-mirror')));
});

test('practice records round-trip with every step and recheck under swapped orders', () => {
  const steps = [gate,plate('phase'),plate('return-phase'),gate];
  const restored = restore(serializePractice(drill,steps));
  assert.equal(restored.board.id,drill.id);
  assert.deepEqual(restored.steps,steps);
  const reopened = inspectOrder(restored.board,restored.steps,'gate-2');
  assert.equal(reopened.firstFault,3);
  const raw = JSON.parse(serializePractice(drill,[couple]));
  raw.steps.push({type:'couple',extra:'discarded'});
  assert.deepEqual(restore(JSON.stringify(raw)).steps,[couple,couple]);
  const broken = {...raw,steps:[{type:'weld'}]};
  assert.throws(() => restore(JSON.stringify(broken)));
});

test('format 1 teaching records still restore unchanged', () => {
  const lesson = getBoard('first-light');
  const restored = restore(serialize(lesson,[{id:'phase',action:'phase'}]));
  assert.equal(restored.board.id,'first-light');
  assert.deepEqual(restored.moves,[{id:'phase',action:'phase'}]);
  assert.deepEqual(restored.steps,[]);
  assert.equal(evaluate(restored.board,restored.moves).solved,false);
});

test('the ordered ending layout demands the swapped plates and two real arrivals', () => {
  const pass = inspectOrder(drill,[couple],'linked');
  assert.equal(pass.passes,true);
  assert.deepEqual(pass.end.darkArrivals,[8,-8]);
  const stuck = inspectOrder(drill,[],'linked');
  assert.equal(stuck.passes,false);
  assert.equal(stuck.firstFault,0);
});

test('all three work orders are addressable and describe distinct permissions', () => {
  assert.deepEqual(workOrders.map(order => order.id),['linked','gate-3','gate-2']);
  assert.throws(() => getWorkOrder('nonexistent'));
  assert.equal(stepTypes.couple.coupled,true);
  assert.equal(stepTypes.gate.blocked,true);
});

test('end layout helper reports the live plate positions and both dark arrivals', () => {
  assert.deepEqual(endLayout(drill,[couple]),{
    plates:{phase:false,'return-phase':true},
    darkArrivals:[8,-8],
    brightIntensity:256,
    darkState:'cancelled',
  });
});
