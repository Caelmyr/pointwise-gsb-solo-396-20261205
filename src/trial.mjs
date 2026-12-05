import {key, positionIndex} from './boards.mjs';
import {evaluate} from './layout.mjs';
import {inspectReceivers} from './receivers.mjs';
import {faultParts, healthyMoves, healthyParts, schedule, simulate, tap, diagnose} from './monitor.mjs';

export const solvedMoves = healthyMoves;

// The two routes that share the destructive exit, tagged by the role their
// geometry plays. The direct branch never leaves the main eastward spine; the
// return branch is the one that loops around and comes back through the join.
export function exitRoutes(board, moves=solvedMoves) {
  const {beams} = evaluate(board, moves);
  const visits = beams.arrivals.get('dark');
  if (visits.length !== 2) throw new RangeError('The trial bench needs exactly two dark-exit routes.');
  // The direct branch stays on the eastward spine; the return branch turns N/S.
  const label = visit => visit.path.some(step => step.heading !== 'E') ? 'return' : 'direct';
  const tagged = visits.map(visit => ({route:visit.route, role:label(visit), visit}));
  const direct = tagged.find(entry => entry.role === 'direct');
  const looped = tagged.find(entry => entry.role === 'return');
  return {direct, return:looped};
}

// Candidate directed cells where the single monitor may mount. A site is a
// free grid cell (no fitted part) crossed from a specific heading by one or
// both dark-exit routes.
export function candidateSites(board, moves=solvedMoves) {
  const parts = healthyParts(board, moves);
  const occupied = positionIndex(parts);
  const {direct, return:looped} = exitRoutes(board, moves);
  const entries = (visit, role) => visit.path
    .map((step, index) => ({step, slot:index + 1}))
    .filter(({step}) => !occupied.has(key(step.to[0], step.to[1])))
    .map(({step, slot}) => ({cell:[step.to[0], step.to[1]], heading:step.heading, role,
      routeId:visit.route, slot, amplitude:step.amplitude}));
  const directEntries = entries(direct.visit, 'direct');
  const returnEntries = entries(looped.visit, 'return');
  const sharedKey = entry => `${entry.cell.join(',')}:${entry.heading}`;
  const directMap = new Map(directEntries.map(entry => [sharedKey(entry), entry]));
  const slotMap = (...entries) => Object.fromEntries(entries.map(e => [e.routeId, e.slot]));
  const ampMap = (...entries) => Object.fromEntries(entries.map(e => [e.routeId, e.amplitude]));
  const sites = [];
  for (const entry of returnEntries) {
    const mate = directMap.get(sharedKey(entry));
    if (mate) {
      sites.push({id:`shared-${entry.cell.join('-')}`, kind:'shared', cell:entry.cell, heading:entry.heading,
        slots:slotMap(entry, mate), amplitudes:ampMap(entry, mate), routes:[mate.routeId, entry.routeId]});
    } else {
      sites.push({id:`return-${entry.cell.join('-')}`, kind:'return-only', cell:entry.cell, heading:entry.heading,
        slots:slotMap(entry), amplitudes:ampMap(entry), routes:[entry.routeId]});
    }
  }
  for (const entry of directEntries) {
    if (!sites.some(site => sharedKey(siteEntry(site)) === sharedKey(entry))) {
      sites.push({id:`direct-${entry.cell.join('-')}`, kind:'direct-only', cell:entry.cell, heading:entry.heading,
        slots:slotMap(entry), amplitudes:ampMap(entry), routes:[entry.routeId]});
    }
  }
  return sites;
}
function siteEntry(site) {
  return {cell:site.cell, heading:site.heading};
}

// Re-score the main receivers after a tap is fitted during healthy operation.
function receiverStates(board, partsForCycle, pickoff) {
  const runs = simulate(board, {
    emissions:schedule(1, 1), partsForCycle, tap:pickoff, cutoff:Infinity,
  });
  const parts = partsForCycle(0);
  return inspectReceivers(parts, runs.arrivals);
}

// Contract check over the healthy schedule: bright threshold still met and the
// dark exit is a real cancellation of two opposite-signed arrivals.
export function contractHolds(board, pickoff, moves=solvedMoves) {
  const readings = receiverStates(board, () => healthyParts(board, moves), pickoff);
  const detail = readings.map(reading => ({
    id:reading.id, target:reading.target, state:reading.state,
    amplitude:reading.amplitude, intensity:reading.intensity,
    visits:reading.visits.length, passes:reading.passes,
  }));
  return {holds:readings.every(reading => reading.passes), detail};
}

export function buildTap(site, fraction) {
  if (!(fraction > 0) || fraction >= 1) throw new RangeError('Tap fraction must stay in (0, 1).');
  return tap(`monitor-${site.id}`, site.cell[0], site.cell[1], site.heading, fraction);
}

// Full trial: healthy schedule first, then a fault injected in the given cycle.
export function runTrial(board, site, {fraction, cycles=3, interval=12, faultAt=2, cutoff=Infinity, moves=solvedMoves} = {}) {
  const pickoff = buildTap(site, fraction);
  const emissions = schedule(cycles, interval);
  const partsForCycle = cycle => cycle === faultAt
    ? faultParts(board, moves) : healthyParts(board, moves);
  const healthy = simulate(board, {emissions:schedule(1, interval),
    partsForCycle:() => healthyParts(board, moves), tap:pickoff, cutoff:Infinity});
  const trial = simulate(board, {emissions, partsForCycle, tap:pickoff, cutoff});
  const {return:looped} = exitRoutes(board, moves);
  const verdict = diagnose(trial.monitorLog, site, emissions, looped.route, {cutoff});
  const healthyContract = contractHolds(board, pickoff, moves);
  const faultStops = trial.stops.filter(stop => stop.cycle === faultAt);
  return {
    site:site.id, kind:site.kind, fraction, cutoff, faultAt, emissions,
    healthyContract,
    healthyDarkArrivals:(healthy.arrivals.get('dark') ?? []).map(visit => ({
      route:visit.route, amplitude:visit.amplitude, sign:Math.sign(visit.amplitude), time:visit.time})),
    monitorLog:trial.monitorLog,
    received:verdict.received, missed:verdict.missed, alarms:verdict.alarms,
    directPassages:verdict.directPassages.map(entry => ({cycle:entry.cycle, route:entry.route, time:entry.time})),
    evidenceRule:verdict.evidenceRule,
    faultStops:faultStops.map(stop => ({reason:stop.reason, at:stop.at, route:stop.route, amplitude:stop.amplitude, time:stop.time})),
    faultExposed:verdict.alarms.length > 0,
  };
}

// Search every marked site and every admissible fraction/cutoff for plans that
// simultaneously preserve the main-exit contract and expose the fault.
export function searchPlans(board, {fractions, cutoffs, cycles=3, interval=12, faultAt=2, moves=solvedMoves} = {}) {
  const sites = candidateSites(board, moves);
  const plans = [];
  const rejections = [];
  for (const site of sites) {
    for (const fraction of fractions) {
      const pickoff = buildTap(site, fraction);
      const contract = contractHolds(board, pickoff, moves);
      if (!contract.holds) {
        rejections.push({site:site.id, kind:site.kind, fraction, reason:'main-exit contract broken', detail:contract.detail});
        continue;
      }
      for (const cutoff of cutoffs) {
        const result = runTrial(board, site, {fraction, cycles, interval, faultAt, cutoff, moves});
        if (result.faultExposed) {
          const earliestAlarm = Math.min(...result.alarms.map(alarm => alarm.time));
          plans.push({site:site.id, kind:site.kind, fraction, cutoff,
            earliestAlarm, monitorLoadPerCycle:result.monitorLog.length === 0 ? 0
              : result.monitorLog.filter(entry => entry.cycle !== faultAt).length / Math.max(1, faultAt)});
        } else {
          rejections.push({site:site.id, kind:site.kind, fraction, cutoff,
            reason:'fault not exposed before the cutoff'});
        }
      }
    }
  }
  return {plans, rejections, sites:sites.map(({id, kind, cell, heading, slots, routes}) =>
    ({id, kind, cell, heading, slots, routes}))};
}

// A checkable failure witness when no admissible plan exists.
export function failureWitness(board, reason, context) {
  return Object.freeze({feasible:false, reason, context,
    check:'rerun runTrial/searchPlans with these exact parameters; every admissible choice is listed in rejections'});
}

// Constraints taken straight from the field brief:
//   pmax   - largest fraction the single tap may take on any one passage
//   cutoff - latest time the monitor is allowed to read
//   floor  - smallest monitor reading the detector can reliably see (read time)
// Returns either the least-invasive admissible plan or a fully checkable witness.
export function designMonitor(board, {pmax, cutoff=Infinity, floor=0, minFraction=null,
  cycles=3, interval=12, faultAt=2, moves=solvedMoves} = {}) {
  if (!(pmax > 0) || pmax >= 1) {
    return failureWitness(board, 'no legal tap fraction: pmax must lie in (0, 1)', {pmax});
  }
  const sites = candidateSites(board, moves);
  const {return:looped} = exitRoutes(board, moves);
  // The reference return slot is the one at the shared directed cell, which is
  // where the only contract-safe monitor can mount (11 steps after emission).
  const sharedSite = sites.find(site => site.kind === 'shared');
  if (!sharedSite) return failureWitness(board, 'the two dark-exit routes share no free directed cell', {pmax});
  const returnSlot = sharedSite.slots[looped.route] + interval * faultAt;
  const context = {pmax, cutoff, floor, minFraction, cycles, interval, faultAt,
    returnSlot, sharedCell:sharedSite.cell};
  if (cutoff < returnSlot) {
    return failureWitness(board,
      'the read window closes before the faulted return slot, so a missing return can never be observed',
      {...context, earliestPossibleAlarm:returnSlot});
  }
  // With no detector floor the smallest physically meaningful fraction is the
  // caller-supplied minimum, defaulting to the full allowance pmax.
  const smallest = minFraction ?? pmax;
  const admissible = [];
  const rejections = [];
  for (const site of sites) {
    const pickoff = buildTap(site, pmax);
    const contract = contractHolds(board, pickoff, moves);
    if (!contract.holds) {
      rejections.push({site:site.id, kind:site.kind, reason:'main-exit contract broken',
        dark:contract.detail.find(reading => reading.id === 'dark')});
      continue;
    }
    // Smallest fraction at this site that keeps every allowed reading above the
    // detector floor; tapped readings scale linearly with fraction.
    const weakestBeam = Math.min(...Object.values(site.amplitudes).map(Math.abs));
    const needed = floor === 0 ? smallest : Math.max(smallest, floor / weakestBeam);
    if (needed > pmax) {
      rejections.push({site:site.id, kind:site.kind, reason:'floor cannot be reached within pmax',
        neededFraction:needed, pmax, weakestBeam, floor});
      continue;
    }
    const trial = runTrial(board, site, {fraction:needed, cycles, interval, faultAt, cutoff, moves});
    if (!trial.faultExposed) {
      rejections.push({site:site.id, kind:site.kind, reason:'fault not exposed before the cutoff'});
      continue;
    }
    admissible.push({site:site.id, kind:site.kind, cell:site.cell, heading:site.heading,
      fraction:needed, cutoff, earliestAlarm:Math.min(...trial.alarms.map(alarm => alarm.time)),
      passagesPerCycle:site.routes.length, trial});
  }
  if (!admissible.length) return failureWitness(board, 'every marked site fails; see rejections', {context, rejections});
  // Least invasive first: fewest passages tapped per cycle, then smallest fraction.
  admissible.sort((a, b) => (a.passagesPerCycle - b.passagesPerCycle) || (a.fraction - b.fraction));
  const best = admissible[0];
  return {
    feasible:true, recommendation:{
      site:best.site, cell:best.cell, heading:best.heading, fraction:best.fraction,
      cutoff, earliestAlarm:best.earliestAlarm, passagesPerCycle:best.passagesPerCycle,
    },
    alternatives:admissible.slice(1).map(({site, kind, cell, heading, fraction, earliestAlarm, passagesPerCycle}) =>
      ({site, kind, cell, heading, fraction, earliestAlarm, passagesPerCycle})),
    rejections, context,
  };
}
