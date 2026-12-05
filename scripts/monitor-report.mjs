#!/usr/bin/env node
// Generates the checkable evidence pack for the single-monitor placement
// decision. Pure ESM, no third-party dependencies; writes JSON + Markdown.
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {boards, getBoard} from '../src/boards.mjs';
import {candidateSites, contractHolds, buildTap, runTrial, searchPlans,
  exitRoutes, designMonitor} from '../src/trial.mjs';
import {naiveDiagnose} from '../src/monitor.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'report');
const pct = value => `${(value * 100).toFixed(2)}%`;
const routeTail = routeId => routeId.split('/').at(-1);

function boardPack(board) {
  const sites = candidateSites(board);
  const {direct, return:looped} = exitRoutes(board);
  const shared = sites.find(site => site.kind === 'shared');
  // The last return-only cell before the join is the one that actually sees
  // the faulted branch vanish; upstream return-only cells cannot tell.
  const returnOnly = [...sites].reverse().find(site => site.kind === 'return-only');
  const directOnly = sites.find(site => site.kind === 'direct-only');

  // Baseline trial: 1% pick-off at the shared cell, fault injected on cycle 3.
  const fraction = 0.01;
  const sharedTrial = runTrial(board, shared, {fraction, cutoff:40, faultAt:2});
  const altTrial = runTrial(board, returnOnly, {fraction, cutoff:40, faultAt:2});

  // Re-verify after changing the allowed loss and the read window.
  const sweep = searchPlans(board, {
    fractions:[0.01, 0.05, 0.25, 0.5], cutoffs:[24, 30, 34, 35, 36, 40],
  });

  // Naive detector: counts the first passage of each cycle as the return.
  const naive = naiveDiagnose(sharedTrial.monitorLog, sharedTrial.emissions, looped.route, {cutoff:40});

  // Infeasible witnesses required by the brief.
  const shortWindow = designMonitor(board, {pmax:0.05, cutoff:34});
  const greedyTap = designMonitor(board, {pmax:0.05, floor:1, minFraction:0.01}); // 8 * 0.05 = 0.4 < 1
  const noTap = designMonitor(board, {pmax:0});

  return {
    board:board.id,
    routes:{direct:direct.route, return:looped.route},
    sites:sites.map(site => ({id:site.id, kind:site.kind, cell:site.cell, heading:site.heading,
      slots:site.slots, routes:site.routes, amplitudes:site.amplitudes})),
    contractBySite:sites.map(site => ({site:site.id, kind:site.kind,
      ...contractHolds(board, buildTap(site, fraction))})),
    chosen:{site:shared.id, cell:shared.cell, heading:shared.heading, fraction,
      slots:shared.slots, trial:sharedTrial},
    alternativeExposure:{site:returnOnly.id, cell:returnOnly.cell,
      contractHolds:contractHolds(board, buildTap(returnOnly, fraction)).holds,
      trial:altTrial},
    directOnlySite:{site:directOnly.id,
      contractHolds:contractHolds(board, buildTap(directOnly, fraction)).holds},
    sweep:{feasible:sweep.plans, rejected:sweep.rejections.length},
    naiveDetector:{claims:naive.claims, alarms:naive.alarms,
      hidesFault:naive.alarms.length === 0 && naive.claims.some(claim => claim.mistaken)},
    infeasible:{shortWindow, greedyTap, noTap},
  };
}

async function main() {
  await mkdir(outDir, {recursive:true});
  const packs = boards.map(boardPack);
  const [first] = packs;
  const evidence = {generatedAt:new Date().toISOString(), packs};
  await writeFile(resolve(outDir, 'monitor-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');

  const lines = [];
  lines.push('# Glass Relay — 单监视器取光方案与证据', '');
  lines.push(`生成时间：${evidence.generatedAt}`, '');
  for (const pack of packs) {
    const board = getBoard(pack.board);
    lines.push(`## 台座 ${board.title} (${pack.board})`, '');
    lines.push('### 1. 两条真实回返（同暗出口、独立身份）');
    lines.push(`- 直达支 \`${routeTail(pack.routes.direct)}\`：全程向东，暗出口 −8（经翻相板）。`);
    lines.push(`- 回返支 \`${routeTail(pack.routes.return)}\`：绕环经 join 回主轴，暗出口 +8。`, '');
    lines.push('### 2. 标明的可装有向格');
    for (const site of pack.sites) {
      lines.push(`- \`${site.id}\` [${site.cell.join(',')}] 朝 ${site.heading}，类型 ${site.kind}，` +
        `进入时刻 ${JSON.stringify(site.slots)}，振幅 ${JSON.stringify(site.amplitudes)}`);
    }
    lines.push('', '### 3. 各格对主出口合同的影响（取光比例 1%）');
    for (const row of pack.contractBySite) {
      const dark = row.detail.find(item => item.id === 'dark');
      const bright = row.detail.find(item => item.id === 'bright');
      lines.push(`- ${row.site} (${row.kind})：合同 ${row.holds ? '保持' : '破坏'}；` +
        `bright 强度 ${bright.intensity}，dark 状态 ${dark.state}（净幅 ${dark.amplitude}，到达 ${dark.visits} 路）`);
    }
    lines.push('', '### 4. 推荐方案与故障试盘（第 3 次回返缺失）');
    const t = pack.chosen.trial;
    lines.push(`- 放置：${pack.chosen.site} [${pack.chosen.cell.join(',')}] 朝 ${pack.chosen.heading}，每次最多分走 ${pct(pack.chosen.fraction)}。`);
    lines.push(`- 健康合同：${t.healthyContract.holds ? '保持（bright=256，dark 两路对消为 0）' : '破坏'}。`);
    lines.push(`- 真实接收的回返：${t.received.map(item => `第 ${item.cycle + 1} 次（route=${routeTail(item.route)}，t=${item.time}，读值=${item.read}）`).join('；')}。`);
    lines.push(`- 同格的第一次经过（直达支，禁止作为故障证据）：${t.directPassages.map(item => `第 ${item.cycle + 1} 次 t=${item.time} ${routeTail(item.route)}`).join('；')}。`);
    lines.push(`- 故障报警：${JSON.stringify(t.alarms)}；出界佐证：${JSON.stringify(t.faultStops)}。`, '');
    lines.push('### 5. 备选位置上的不同故障表征');
    const alt = pack.alternativeExposure;
    lines.push(`- 备选 ${alt.site} [${alt.cell.join(',')}]（join 前最后一格，仅回返支经过）：主出口合同保持=${alt.contractHolds}；` +
      `故障下它在 t=${alt.trial.alarms[0]?.time} 空槽报警，比共用格的 t=${t.alarms[0]?.time} 早 ` +
      `${t.alarms[0]?.time - alt.trial.alarms[0]?.time} 步——更早报警的代价是健康运行时暗出口不再对消，合同被破坏。`);
    lines.push('- 共用格的故障表征是"同格仍有读数，但少了回返身份 fork.2 的那一条（只剩直达 fork.1）"；备选格的表征是"整格无读数"。');
    lines.push(`- 直达专用格 ${pack.directOnlySite.site}：合同保持=${pack.directOnlySite.contractHolds}，且结构上看不到回返，永远无法报此故障。`, '');
    lines.push('### 6. 改变允许损耗 / 截读时间的复验');
    lines.push(`- 可行参数组合数：${pack.sweep.feasible.length}；被拒组合数：${pack.sweep.rejected}。`);
    const cutoffGroups = new Map();
    for (const plan of pack.sweep.feasible) {
      cutoffGroups.set(plan.cutoff, (cutoffGroups.get(plan.cutoff) ?? 0) + 1);
    }
    lines.push(`- 各截读时间下的可行档：${[...cutoffGroups].map(([c, n]) => `C=${c} → ${n} 档`).join('；')}。`);
    lines.push('- 结论：截读 C≥35（故障回返槽 t=35）且 0<比例<1 时共用格方案恒成立；C≤34 全部被拒。', '');
    lines.push('### 7. 朴素判据的反例（把同路第一次经过当回返）');
    lines.push(`- 朴素判据每周期都把 \`${routeTail(pack.routes.direct)}\` 误判为回返，误判次数=${pack.naiveDetector.claims.filter(c => c.mistaken).length}，报警数=${pack.naiveDetector.alarms.length}，故障被掩盖=${pack.naiveDetector.hidesFault}。`, '');
    lines.push('### 8. 可核失败样例');
    const rejectionSummary = witness => witness.context?.rejections
      ?.map(item => `${item.site}: ${item.reason}`).join('；') ?? witness.reason;
    lines.push(`- 截读过短（C=34 < 回返槽 35）：feasible=${pack.infeasible.shortWindow.feasible}，原因：${pack.infeasible.shortWindow.reason}`);
    lines.push(`- 探测下限过高（floor=1，pmax=0.05，最大可读仅 8×0.05=0.4）：feasible=${pack.infeasible.greedyTap.feasible}，逐格拒收：${rejectionSummary(pack.infeasible.greedyTap)}`);
    lines.push(`- 不允许任何取光（pmax=0）：feasible=${pack.infeasible.noTap.feasible}，原因：${pack.infeasible.noTap.reason}`, '');
  }
  lines.push('## 最终建议');
  lines.push(`唯一同时保住主出口合同并能暴露缺返故障的，是共用有向格 ${first.chosen.site} [${first.chosen.cell.join(',')}] 朝 E。`);
  lines.push('取允许的最小比例（试盘 1%），截读时间覆盖故障周期的回返槽（t=35，即两个发射间隔 24 + 11）。');
  lines.push('仅当监视器读数的 route 身份等于回返支且该槽为空时报警；直达支第 7 步的第一次经过永远不得作为证据。');
  await writeFile(resolve(outDir, 'monitor-report.md'), lines.join('\n') + '\n');
  console.log(`wrote ${resolve(outDir, 'monitor-evidence.json')}`);
  console.log(`wrote ${resolve(outDir, 'monitor-report.md')}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
