import {key} from './boards.mjs';
import {trace} from './propagation.mjs';
import {inspectReceivers} from './receivers.mjs';

export const stepTypes = Object.freeze({
  phase:{id:'phase', label:'Flip one phase plate', coupled:false, blocked:false},
  couple:{id:'couple', label:'Linked crank: flip both plates together', coupled:true, blocked:false},
  gate:{id:'gate', label:'Close or open the main fork gate', coupled:false, blocked:true},
});

const phaseIds = parts => parts.filter(part => part.kind === 'phase').map(part => part.id);
const findPart = (parts,id) => {
  const part = parts.find(item => item.id === id);
  if (!part) throw new RangeError('This move is unavailable.');
  return part;
};
function togglePlate(parts,id) {
  const part = findPart(parts,id);
  if (part.kind !== 'phase' || part.editable !== 'phase') throw new RangeError('This part is not a phase plate.');
  return parts.map(item => item === part ? {...part,flipped:!part.flipped} : item);
}
function toggleGate(parts,id='fork') {
  const part = findPart(parts,id);
  if (part.kind !== 'splitter' || part.editable !== 'gate') throw new RangeError('This bench has no main-fork gate.');
  const gate = part.gate === 'closed' ? 'open' : 'closed';
  return parts.map(item => item === part ? {...part,gate} : item);
}

// One submitted mechanical state per step: the linked crank flips both plates
// atomically, so no half-turned layout is ever traced.
export function applyStep(parts,step) {
  if (!step || typeof step.type !== 'string') throw new RangeError('The record contains an invalid step.');
  switch (step.type) {
    case 'phase': return togglePlate(parts,step.id);
    case 'couple': return phaseIds(parts).reduce((next,id) => togglePlate(next,id),parts);
    case 'gate': return toggleGate(parts,step.id ?? 'fork');
    default: throw new RangeError(`Unknown step type ${step.type}.`);
  }
}

export function replaySteps(board,steps) {
  return steps.reduce((parts,step) => applyStep(parts,step),board.parts);
}

function darkMode(receiver) {
  if (receiver.state === 'unfed') return 'blocked';
  if (receiver.cancelled) return 'cancelled';
  return 'lit';
}

function evidence(beams,id) {
  const visits = beams.arrivals.get(id) ?? [];
  return visits.map(visit => ({
    route:visit.route,
    amplitude:visit.amplitude,
    signed:String(visit.amplitude > 0 ? `+${visit.amplitude}` : visit.amplitude),
    steps:visit.path.length,
    from:visit.path.at(-1).from,
    path:visit.path.map(edge => ({from:edge.from,to:edge.to,heading:edge.heading,amplitude:edge.amplitude})),
  }));
}

export function snapshot(board,steps) {
  const parts = replaySteps(board,steps);
  const beams = trace(board,parts);
  const receivers = inspectReceivers(parts,beams.arrivals);
  const byId = Object.fromEntries(receivers.map(item => [item.id,item]));
  const bright = byId.bright;
  const dark = byId.dark;
  const gate = parts.find(part => part.kind === 'splitter' && part.editable === 'gate');
  const darkVisits = beams.arrivals.get('dark') ?? [];
  const blocked = darkVisits.length === 0;
  const strayStops = beams.stops.filter(stop => stop.reason !== 'gate');
  const leak = darkMode(dark) === 'lit' || strayStops.length > 0;
  return {
    index:steps.length,
    parts:parts.map(part => ({...part})),
    bright:{
      intensity:bright.intensity, amplitude:bright.amplitude, state:bright.state, passes:bright.passes,
      visits:evidence(beams,'bright'),
    },
    dark:{
      intensity:dark.intensity, amplitude:dark.amplitude, state:darkMode(dark), cancelled:dark.cancelled,
      visits:evidence(beams,'dark'),
    },
    blocked,
    leak,
    gates:[...beams.stops.filter(stop => stop.reason === 'gate').map(stop => ({
      at:stop.at, position:key(stop.at[0],stop.at[1]), amplitude:stop.amplitude, heading:stop.heading, route:stop.route,
    }))],
    strayStops:[...strayStops.map(stop => ({
      reason:stop.reason, at:stop.at, position:key(stop.at[0],stop.at[1]), amplitude:stop.amplitude,
    }))],
    plateStates:Object.fromEntries(parts.filter(part => part.kind === 'phase').map(part => [part.id,part.flipped])),
    gateState:gate ? gate.gate : 'open',
    beams,
  };
}

export function runSequence(board,steps) {
  return [snapshot(board,[]),...steps.map((_,index) => snapshot(board,steps.slice(0,index+1)))];
}

export function endLayout(board,steps) {
  const last = runSequence(board,steps).at(-1);
  return {
    plates:last.plateStates,
    darkArrivals:last.dark.visits.map(visit => visit.amplitude),
    brightIntensity:last.bright.intensity,
    darkState:last.dark.state,
  };
}

export const workOrders = Object.freeze([
  Object.freeze({id:'linked', title:'Linked-crank order', coupled:true, gates:false, maxBlockedRun:0,
    summary:'One mechanical submission per step; the beam must never be cut.'}),
  Object.freeze({id:'gate-3', title:'Main-gate order · three shut steps', coupled:false, gates:true, maxBlockedRun:3,
    summary:'No linked crank; the main fork gate may stay shut for at most three consecutive steps.'}),
  Object.freeze({id:'gate-2', title:'Main-gate recheck · two shut steps', coupled:false, gates:true, maxBlockedRun:2,
    summary:'No linked crank; the main fork gate may stay shut for at most two consecutive steps.'}),
]);

export function getWorkOrder(id) {
  const order = workOrders.find(item => item.id === id);
  if (!order) throw new RangeError('Unknown work order.');
  return order;
}

function endsCorrectly(board,shot) {
  const goal = board.goal;
  const plates = Object.entries(goal.plates).every(([id,flipped]) => shot.plateStates[id] === flipped);
  const arrivals = shot.dark.visits.map(visit => visit.amplitude);
  const sameTwo = goal.darkArrivals.length === arrivals.length
    && [...goal.darkArrivals].sort((a,b) => a-b).join(',') === [...arrivals].sort((a,b) => a-b).join(',');
  const signs = arrivals.some(value => value > 0) && arrivals.some(value => value < 0);
  return plates && sameTwo && signs && shot.bright.intensity === goal.brightThreshold;
}

// Recheck any recorded sequence under any order. Every submitted step is judged
// on its real layout; blocked steps are named explicitly and never count as
// cancellation. The violating step is reported, not just the final verdict.
export function inspectOrder(board,steps,orderId,{requireEnding=true}={}) {
  const order = getWorkOrder(orderId);
  const shots = runSequence(board,steps);
  const checks = [];
  let blockedRun = 0;
  for (const [index,shot] of shots.entries()) {
    const problems = [];
    const step = index === 0 ? null : steps[index-1];
    if (step) {
      if (step.type === 'couple' && !order.coupled) problems.push('linked-crank step is not allowed');
      if (step.type === 'gate' && !order.gates) problems.push('main-fork gate is not allowed');
    }
    if (shot.bright.intensity < board.goal.brightThreshold) problems.push(`bright port reads ${shot.bright.intensity}, below ${board.goal.brightThreshold}`);
    if (shot.dark.state === 'lit') problems.push(`dark port leaked at intensity ${shot.dark.intensity}`);
    if (shot.strayStops.length) problems.push('a ray left the bench or hit a sealed port');
    if (shot.blocked) blockedRun += 1; else blockedRun = 0;
    if (blockedRun > order.maxBlockedRun) problems.push(`blocked run reached ${blockedRun}, over the ${order.maxBlockedRun}-step limit`);
    checks.push({index,step,blocked:shot.blocked,leak:shot.leak,blockedRun,problems,passes:problems.length === 0});
  }
  if (requireEnding) {
    const endPasses = endsCorrectly(board,shots.at(-1));
    if (!endPasses) {
      checks.at(-1).problems.push('the ending layout does not match the ordered plate positions and two real arrivals');
      checks.at(-1).passes = false;
    }
  }
  const firstFault = checks.find(check => !check.passes) ?? null;
  return {
    order:order.id,
    passes:checks.every(check => check.passes),
    maxBlockedRun:Math.max(0,...checks.map(check => check.blockedRun)),
    firstFault:firstFault ? firstFault.index : null,
    end:endLayout(board,steps),
    checks,
  };
}
