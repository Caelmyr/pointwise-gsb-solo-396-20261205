import {inside, key, positionIndex} from './boards.mjs';
import {offsets, send} from './ports.mjs';
import {replay} from './layout.mjs';

export const healthyMoves = [
  {id:'return-mirror', action:'rotate'},
  {id:'lamp-mirror', action:'rotate'},
  {id:'phase', action:'phase'},
];

// A monitor tap is a low-reflection pick-off mounted on one directed cell.
// It only intercepts beams that enter (x,y) with the monitored heading; every
// other beam passes untouched. The diverted fraction is recorded as a monitor
// reading and the onward beam keeps amplitude * (1 - fraction).
export const tap = (id, x, y, heading, fraction) =>
  Object.freeze({id, kind:'tap', x, y, heading, fraction});

// Contract-clearing part arrangement (both receivers pass on the teaching bench).
export function healthyParts(board, moves=healthyMoves) {
  return replay(board, moves);
}

// The field fault: the return mirror reverts one quarter turn, so the looped
// branch misses the bench on its return (one real return is absent).
export function faultParts(board, moves=healthyMoves) {
  return replay(board, moves).map(part =>
    part.id === 'return-mirror' ? {...part, rotation:((part.rotation ?? 0) + 3) % 4} : part);
}

const beamAt = (beam, extra={}) => ({
  source:beam.source, route:beam.route, amplitude:beam.amplitude, heading:beam.heading,
  path:beam.path.slice(), at:[beam.x, beam.y], bornAt:beam.bornAt, cycle:beam.cycle, ...extra,
});

// Time-stepped multi-emission simulation. Every edge costs one step; a beam
// emitted at time t0 that crosses n edges enters its next cell at t0 + n.
// `cutoff` only limits what the monitor is allowed to read; the light itself
// keeps propagating so main-exit contract checks stay physically honest.
export function simulate(board, {emissions, partsForCycle, tap:pickoff=null, cutoff=Infinity}) {
  if (!Array.isArray(emissions) || !emissions.length) throw new RangeError('Schedule at least one emission.');
  const stops = [];
  const arrivals = new Map();
  const monitorLog = [];
  const queue = [];
  for (const [cycle, emission] of emissions.entries()) {
    const parts = partsForCycle(cycle);
    const index = positionIndex(parts);
    const source = parts.find(part => part.kind === 'source');
    if (!source) throw new RangeError('The bench has no source.');
    if (pickoff && index.has(key(pickoff.x, pickoff.y))) {
      throw new RangeError(`Tap cell ${key(pickoff.x, pickoff.y)} overlaps a fitted part.`);
    }
    queue.push({
      x:source.x, y:source.y, heading:source.heading, amplitude:source.amplitude,
      source:source.id, route:source.id, path:[], seen:new Set(),
      bornAt:emission.time, cycle, index,
    });
  }
  for (let i = 0; i < queue.length; i++) {
    let beam = queue[i];
    for (;;) {
      const [dx, dy] = offsets[beam.heading];
      const x = beam.x + dx;
      const y = beam.y + dy;
      const time = beam.bornAt + beam.path.length + 1;
      beam.path.push({from:[beam.x, beam.y], to:[x, y], heading:beam.heading, amplitude:beam.amplitude, time});
      if (!inside(board, x, y)) { stops.push(beamAt(beam, {at:[x, y], time, reason:'edge'})); break; }
      const signature = `${key(x, y)}:${beam.heading}`;
      if (beam.seen.has(signature)) { stops.push(beamAt(beam, {at:[x, y], time, reason:'loop'})); break; }
      beam.seen.add(signature);
      if (pickoff && pickoff.x === x && pickoff.y === y && pickoff.heading === beam.heading) {
        if (time <= cutoff) {
          monitorLog.push({
            time, cycle:beam.cycle, route:beam.route, cell:[x, y], heading:beam.heading,
            beamAmplitude:beam.amplitude, read:beam.amplitude * pickoff.fraction,
            sign:Math.sign(beam.amplitude),
          });
        }
        beam = {...beam, x, y, amplitude:beam.amplitude * (1 - pickoff.fraction)};
        continue;
      }
      const part = beam.index.get(key(x, y));
      if (part?.kind === 'receiver' && part.inputHeadings.includes(beam.heading)) {
        if (!arrivals.has(part.id)) arrivals.set(part.id, []);
        arrivals.get(part.id).push(beamAt(beam, {at:[x, y], time}));
        break;
      }
      const outputs = send(part, beam.heading, beam.amplitude);
      if (!outputs.length) { stops.push(beamAt(beam, {at:[x, y], time, reason:'port'})); break; }
      if (outputs.length > 1) {
        for (const [branch, output] of outputs.entries()) {
          queue.push({
            ...beam, x, y, ...output,
            route:`${beam.route}/${part.id}.${branch + 1}`,
            path:beam.path.slice(), seen:new Set(beam.seen),
          });
        }
        break;
      }
      beam = {...beam, x, y, ...outputs[0]};
    }
  }
  return {arrivals, stops, monitorLog};
}

export function schedule(cycles, interval) {
  return Array.from({length:cycles}, (_, cycle) => ({time:cycle * interval}));
}

// Route-aware diagnosis: a return is only recognised by its own route id and
// its expected time slot. The direct branch's first passage at a shared cell
// can never be quoted as return evidence.
export function diagnose(monitorLog, site, emissions, returnRouteId, {cutoff=Infinity} = {}) {
  const received = [];
  const missed = [];
  const alarms = [];
  const directPassages = [];
  for (const [cycle, emission] of emissions.entries()) {
    const returnSlot = emission.time + site.slots[returnRouteId];
    const cycleLog = monitorLog.filter(entry => entry.cycle === cycle);
    for (const entry of cycleLog) {
      if (entry.route !== returnRouteId) directPassages.push(entry);
    }
    const returns = cycleLog.filter(entry => entry.route === returnRouteId);
    if (returns.length) {
      received.push({cycle, route:returnRouteId, time:returns[0].time, expectedSlot:returnSlot,
        read:returns[0].read, sign:returns[0].sign});
    } else if (returnSlot <= cutoff) {
      missed.push({cycle, route:returnRouteId, expectedSlot:returnSlot});
      alarms.push({cycle, time:returnSlot, reason:'return slot closed with no return reading'});
    } else {
      missed.push({cycle, route:returnRouteId, expectedSlot:returnSlot, unobservable:true});
    }
  }
  return {received, missed, alarms, directPassages,
    evidenceRule:'only readings carrying the return route id count as returns'};
}

// Deliberately naive reference: treats the first passage of each cycle at the
// shared cell as the return. It exists so tests can prove this mis-attribution
// hides the fault and is therefore rejected.
export function naiveDiagnose(monitorLog, emissions, returnRouteId, {cutoff=Infinity} = {}) {
  const claims = [];
  const alarms = [];
  for (const [cycle, emission] of emissions.entries()) {
    const first = monitorLog.find(entry => entry.cycle === cycle && entry.time <= cutoff);
    if (first) claims.push({cycle, claimedRoute:first.route, actualReturnRoute:returnRouteId,
      mistaken:first.route !== returnRouteId, time:first.time});
    else alarms.push({cycle, time:emission.time, reason:'no passage at all'});
  }
  return {claims, alarms};
}
