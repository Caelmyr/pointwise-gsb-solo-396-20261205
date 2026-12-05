import assert from 'node:assert/strict';
import {test} from 'node:test';
import {boards, getBoard} from '../src/boards.mjs';
import {evaluate} from '../src/layout.mjs';
import {tap, simulate, schedule, healthyParts, faultParts, healthyMoves,
  diagnose, naiveDiagnose} from '../src/monitor.mjs';
import {candidateSites, contractHolds, buildTap, runTrial, searchPlans,
  exitRoutes, designMonitor, solvedMoves} from '../src/trial.mjs';

const board = boards[0];
const moves = solvedMoves;
const RETURN_ROUTE = 'emitter/lamp-split.1/fork.2';
const DIRECT_ROUTE = 'emitter/lamp-split.1/fork.1';

for (const bench of boards) {
  test(`${bench.id}: exactly one free shared directed cell carries both returns`, () => {
    const sites = candidateSites(bench);
    const shared = sites.filter(site => site.kind === 'shared');
    assert.equal(shared.length, 1);
    const [cell] = shared;
    assert.deepEqual(cell.cell, [7, 3]);
    assert.equal(cell.heading, 'E');
    assert.equal(cell.slots[DIRECT_ROUTE], 7);   // first passage of the direct branch
    assert.equal(cell.slots[RETURN_ROUTE], 11);  // the actual return slot
  });

  test(`${bench.id}: return-only and direct-only alternative cells are marked separately`, () => {
    const sites = candidateSites(bench);
    assert.ok(sites.some(site => site.kind === 'return-only'));
    assert.ok(sites.some(site => site.kind === 'direct-only'));
    const directOnly = sites.filter(site => site.kind === 'direct-only');
    for (const site of directOnly) assert.deepEqual(site.routes, [DIRECT_ROUTE]);
  });

  test(`${bench.id}: tapping the shared cell preserves the main-exit contract at every fraction below 1`, () => {
    const [shared] = candidateSites(bench).filter(site => site.kind === 'shared');
    for (const fraction of [0.01, 0.05, 0.25, 0.5, 0.9]) {
      const result = contractHolds(bench, buildTap(shared, fraction));
      assert.equal(result.holds, true, `fraction ${fraction}`);
      const dark = result.detail.find(reading => reading.id === 'dark');
      const bright = result.detail.find(reading => reading.id === 'bright');
      assert.equal(dark.state, 'cancelled');
      assert.equal(dark.amplitude, 0);
      assert.equal(bright.intensity, 256); // bright branch is never on the tapped spine
    }
  });

  test(`${bench.id}: every non-shared cell breaks the dark cancellation even at 1% loss`, () => {
    const sites = candidateSites(bench).filter(site => site.kind !== 'shared');
    for (const site of sites) {
      const result = contractHolds(bench, buildTap(site, 0.01));
      assert.equal(result.holds, false, site.id);
      const dark = result.detail.find(reading => reading.id === 'dark');
      assert.notEqual(dark.amplitude, 0);
    }
  });

  test(`${bench.id}: route-aware diagnosis receives two real returns and alarms on the missing third`, () => {
    const [shared] = candidateSites(bench).filter(site => site.kind === 'shared');
    const trial = runTrial(bench, shared, {fraction:0.05, cycles:3, interval:12, faultAt:2, cutoff:40});
    assert.equal(trial.healthyContract.holds, true);
    assert.deepEqual(trial.received.map(item => item.cycle), [0, 1]);
    for (const item of trial.received) {
      assert.equal(item.route, RETURN_ROUTE);
      assert.equal(item.time, item.expectedSlot);
      assert.equal(item.sign, 1);
    }
    assert.deepEqual(trial.missed.map(item => item.cycle), [2]);
    assert.equal(trial.alarms.length, 1);
    assert.deepEqual(trial.alarms[0], {cycle:2, time:35, reason:'return slot closed with no return reading'});
  });

  test(`${bench.id}: the direct branch's first passage at the shared cell is never counted as a return`, () => {
    const [shared] = candidateSites(bench).filter(site => site.kind === 'shared');
    const trial = runTrial(bench, shared, {fraction:0.05, cutoff:40, faultAt:2});
    // Three direct passages exist (one per emission), including during the fault.
    assert.equal(trial.directPassages.length, 3);
    assert.ok(trial.directPassages.every(entry => entry.route === DIRECT_ROUTE));
    // Yet none of them is listed as a received return.
    assert.equal(trial.received.some(item => item.route === DIRECT_ROUTE), false);
    assert.match(trial.evidenceRule, /return route id/);
  });

  test(`${bench.id}: the naive first-passage rule hides the fault (the trap, demonstrated)`, () => {
    const [shared] = candidateSites(bench).filter(site => site.kind === 'shared');
    const trial = runTrial(bench, shared, {fraction:0.05, cutoff:40, faultAt:2});
    const naive = naiveDiagnose(trial.monitorLog, trial.emissions, RETURN_ROUTE, {cutoff:40});
    assert.equal(naive.alarms.length, 0);
    assert.ok(naive.claims.every(claim => claim.mistaken));
    assert.ok(naive.claims.every(claim => claim.claimedRoute === DIRECT_ROUTE));
  });

  test(`${bench.id}: fault differs by position - shared cell keeps a reading, return-only cell goes silent`, () => {
    const sites = candidateSites(bench);
    const shared = sites.find(site => site.kind === 'shared');
    const returnOnly = [...sites].reverse().find(site => site.kind === 'return-only');
    const sharedTrial = runTrial(bench, shared, {fraction:0.05, cutoff:40, faultAt:2});
    const altTrial = runTrial(bench, returnOnly, {fraction:0.05, cutoff:40, faultAt:2});
    // Shared cell still sees the direct branch during the fault cycle.
    assert.ok(sharedTrial.monitorLog.some(entry => entry.cycle === 2 && entry.route === DIRECT_ROUTE));
    assert.equal(sharedTrial.monitorLog.filter(entry => entry.cycle === 2 && entry.route === RETURN_ROUTE).length, 0);
    // Return-only cell sees nothing at all during the fault cycle.
    assert.equal(altTrial.monitorLog.filter(entry => entry.cycle === 2).length, 0);
    // The alternative would alarm two steps earlier but fails the healthy contract.
    assert.equal(altTrial.alarms[0].time, sharedTrial.alarms[0].time - 2);
    assert.equal(contractHolds(bench, buildTap(returnOnly, 0.05)).holds, false);
  });

  test(`${bench.id}: the fault physically exits the bench and leaves a single dark arrival`, () => {
    const runs = simulate(bench, {emissions:schedule(1, 12), partsForCycle:() => faultParts(bench)});
    const dark = runs.arrivals.get('dark');
    assert.equal(dark.length, 1);
    assert.equal(dark[0].route, DIRECT_ROUTE);
    assert.equal(runs.stops.length, 1);
    assert.equal(runs.stops[0].reason, 'edge');
    assert.equal(runs.stops[0].route, RETURN_ROUTE);
  });

  test(`${bench.id}: cutoff sweep - the fault is exposed only when the read window reaches the return slot`, () => {
    const [shared] = candidateSites(bench).filter(site => site.kind === 'shared');
    assert.equal(runTrial(bench, shared, {fraction:0.05, cutoff:34, faultAt:2}).faultExposed, false);
    assert.equal(runTrial(bench, shared, {fraction:0.05, cutoff:35, faultAt:2}).faultExposed, true);
    const result = searchPlans(bench, {fractions:[0.01, 0.5], cutoffs:[24, 34, 35, 40]});
    assert.ok(result.plans.every(plan => plan.cutoff >= 35 && plan.site === 'shared-7-3'));
    assert.ok(result.rejections.some(r => r.reason === 'fault not exposed before the cutoff'));
    assert.ok(result.rejections.some(r => r.reason === 'main-exit contract broken'));
  });

  test(`${bench.id}: loss sweep - any fraction in (0,1) works at the shared cell`, () => {
    const result = searchPlans(bench, {fractions:[0.01, 0.05, 0.5, 0.9], cutoffs:[40]});
    const fractions = [...new Set(result.plans.map(plan => plan.fraction))].sort((a, b) => a - b);
    assert.deepEqual(fractions, [0.01, 0.05, 0.5, 0.9]);
  });

  test(`${bench.id}: designMonitor returns a checkable failure witness for each infeasible brief`, () => {
    const short = designMonitor(bench, {pmax:0.05, cutoff:34});
    assert.equal(short.feasible, false);
    assert.equal(short.context.returnSlot, 35);
    const noTap = designMonitor(bench, {pmax:0});
    assert.equal(noTap.feasible, false);
    assert.match(noTap.reason, /pmax/);
    const greedy = designMonitor(bench, {pmax:0.05, floor:1, minFraction:0.01});
    assert.equal(greedy.feasible, false);
    const sharedRejection = greedy.context.rejections.find(item => item.kind === 'shared');
    assert.equal(sharedRejection.reason, 'floor cannot be reached within pmax');
    assert.equal(sharedRejection.neededFraction, 0.125);
  });

  test(`${bench.id}: designMonitor recommends the shared cell at the smallest fraction`, () => {
    const plan = designMonitor(bench, {pmax:0.05, cutoff:40, minFraction:0.01});
    assert.equal(plan.feasible, true);
    assert.equal(plan.recommendation.site, 'shared-7-3');
    assert.equal(plan.recommendation.fraction, 0.01);
    assert.equal(plan.recommendation.earliestAlarm, 35);
    assert.ok(plan.rejections.length >= 7); // all seven other marked sites rejected
  });
}

test('a tap only intercepts its directed heading and otherwise leaves the beam untouched', () => {
  const pickoff = tap('m', 3, 3, 'N', 0.1);
  const runs = simulate(board, {
    emissions:schedule(1, 12),
    partsForCycle:() => healthyParts(board, moves),
    tap:pickoff,
  });
  // No beam ever enters (3,3) heading N, so the monitor stays silent and the
  // bench solves exactly as without a tap.
  assert.equal(runs.monitorLog.length, 0);
  assert.deepEqual(runs.arrivals.get('dark').map(v => v.amplitude), [-8, 8]);
});

test('a tap cannot share a cell with a fitted part', () => {
  const pickoff = tap('m', 6, 3, 'E', 0.1); // join occupies (6,3)
  assert.throws(() => simulate(board, {
    emissions:schedule(1, 12), partsForCycle:() => healthyParts(board, moves), tap:pickoff,
  }), /overlaps a fitted part/);
});

test('emission interval keeps successive cycles in disjoint time slots', () => {
  const [shared] = candidateSites(board).filter(site => site.kind === 'shared');
  const trial = runTrial(board, shared, {fraction:0.05, cycles:3, interval:12, cutoff:60, faultAt:2});
  const times = trial.monitorLog.map(entry => entry.time);
  assert.deepEqual(times, [7, 11, 19, 23, 31]); // no overlap; cycle 2 return at 35 absent
});

test('tap fraction is validated per single passage', () => {
  const [shared] = candidateSites(board).filter(site => site.kind === 'shared');
  assert.throws(() => buildTap(shared, 0), /\(0, 1\)/);
  assert.throws(() => buildTap(shared, 1), /\(0, 1\)/);
});

test('the pre-existing bench contract and module tests remain green', () => {
  assert.equal(evaluate(board, moves).solved, true);
  assert.equal(evaluate(getBoard('lower-deck'), moves).solved, true);
  assert.deepEqual(healthyMoves, moves);
  const {direct, return:looped} = exitRoutes(board);
  assert.equal(direct.route, DIRECT_ROUTE);
  assert.equal(looped.route, RETURN_ROUTE);
});

test('diagnose marks a return unobservable rather than false-alarming before the cutoff', () => {
  const [shared] = candidateSites(board).filter(site => site.kind === 'shared');
  const trial = runTrial(board, shared, {fraction:0.05, cycles:3, interval:12, faultAt:2, cutoff:30});
  assert.equal(trial.faultExposed, false);
  assert.equal(trial.missed.find(item => item.cycle === 2).unobservable, true);
  // Healthy cycles inside the window are still honestly reported.
  assert.equal(trial.received.length, 2);
  const log = simulate(board, {
    emissions:schedule(3, 12),
    partsForCycle:cycle => cycle === 2 ? faultParts(board, moves) : healthyParts(board, moves),
    tap:buildTap(shared, 0.05), cutoff:30,
  });
  const verdict = diagnose(log.monitorLog, shared, schedule(3, 12), RETURN_ROUTE, {cutoff:30});
  assert.equal(verdict.alarms.length, 0);
});
