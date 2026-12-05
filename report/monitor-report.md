# Glass Relay — 单监视器取光方案与证据

生成时间：2026-12-05T06:46:28.631Z

## 台座 First light (first-light)

### 1. 两条真实回返（同暗出口、独立身份）
- 直达支 `fork.1`：全程向东，暗出口 −8（经翻相板）。
- 回返支 `fork.2`：绕环经 join 回主轴，暗出口 +8。

### 2. 标明的可装有向格
- `return-2-2` [2,2] 朝 N，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":3}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `return-3-1` [3,1] 朝 E，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":5}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `return-4-1` [4,1] 朝 E，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":6}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `return-5-1` [5,1] 朝 E，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":7}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `return-6-2` [6,2] 朝 S，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":9}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `shared-7-3` [7,3] 朝 E，类型 shared，进入时刻 {"emitter/lamp-split.1/fork.2":11,"emitter/lamp-split.1/fork.1":7}，振幅 {"emitter/lamp-split.1/fork.2":8,"emitter/lamp-split.1/fork.1":-8}
- `direct-3-3` [3,3] 朝 E，类型 direct-only，进入时刻 {"emitter/lamp-split.1/fork.1":3}，振幅 {"emitter/lamp-split.1/fork.1":8}
- `direct-5-3` [5,3] 朝 E，类型 direct-only，进入时刻 {"emitter/lamp-split.1/fork.1":5}，振幅 {"emitter/lamp-split.1/fork.1":-8}

### 3. 各格对主出口合同的影响（取光比例 1%）
- return-2-2 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- return-3-1 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- return-4-1 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- return-5-1 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- return-6-2 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- shared-7-3 (shared)：合同 保持；bright 强度 256，dark 状态 cancelled（净幅 0，到达 2 路）
- direct-3-3 (direct-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 0.08000000000000007，到达 2 路）
- direct-5-3 (direct-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 0.08000000000000007，到达 2 路）

### 4. 推荐方案与故障试盘（第 3 次回返缺失）
- 放置：shared-7-3 [7,3] 朝 E，每次最多分走 1.00%。
- 健康合同：保持（bright=256，dark 两路对消为 0）。
- 真实接收的回返：第 1 次（route=fork.2，t=11，读值=0.08）；第 2 次（route=fork.2，t=23，读值=0.08）。
- 同格的第一次经过（直达支，禁止作为故障证据）：第 1 次 t=7 fork.1；第 2 次 t=19 fork.1；第 3 次 t=31 fork.1。
- 故障报警：[{"cycle":2,"time":35,"reason":"return slot closed with no return reading"}]；出界佐证：[{"reason":"edge","at":[6,-1],"route":"emitter/lamp-split.1/fork.2","amplitude":8,"time":34}]。

### 5. 备选位置上的不同故障表征
- 备选 return-6-2 [6,2]（join 前最后一格，仅回返支经过）：主出口合同保持=false；故障下它在 t=33 空槽报警，比共用格的 t=35 早 2 步——更早报警的代价是健康运行时暗出口不再对消，合同被破坏。
- 共用格的故障表征是"同格仍有读数，但少了回返身份 fork.2 的那一条（只剩直达 fork.1）"；备选格的表征是"整格无读数"。
- 直达专用格 direct-3-3：合同保持=false，且结构上看不到回返，永远无法报此故障。

### 6. 改变允许损耗 / 截读时间的复验
- 可行参数组合数：12；被拒组合数：40。
- 各截读时间下的可行档：C=35 → 4 档；C=36 → 4 档；C=40 → 4 档。
- 结论：截读 C≥35（故障回返槽 t=35）且 0<比例<1 时共用格方案恒成立；C≤34 全部被拒。

### 7. 朴素判据的反例（把同路第一次经过当回返）
- 朴素判据每周期都把 `fork.1` 误判为回返，误判次数=3，报警数=0，故障被掩盖=true。

### 8. 可核失败样例
- 截读过短（C=34 < 回返槽 35）：feasible=false，原因：the read window closes before the faulted return slot, so a missing return can never be observed
- 探测下限过高（floor=1，pmax=0.05，最大可读仅 8×0.05=0.4）：feasible=false，逐格拒收：return-2-2: main-exit contract broken；return-3-1: main-exit contract broken；return-4-1: main-exit contract broken；return-5-1: main-exit contract broken；return-6-2: main-exit contract broken；shared-7-3: floor cannot be reached within pmax；direct-3-3: main-exit contract broken；direct-5-3: main-exit contract broken
- 不允许任何取光（pmax=0）：feasible=false，原因：no legal tap fraction: pmax must lie in (0, 1)

## 台座 Lower deck (lower-deck)

### 1. 两条真实回返（同暗出口、独立身份）
- 直达支 `fork.1`：全程向东，暗出口 −8（经翻相板）。
- 回返支 `fork.2`：绕环经 join 回主轴，暗出口 +8。

### 2. 标明的可装有向格
- `return-2-4` [2,4] 朝 S，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":3}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `return-3-5` [3,5] 朝 E，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":5}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `return-4-5` [4,5] 朝 E，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":6}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `return-5-5` [5,5] 朝 E，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":7}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `return-6-4` [6,4] 朝 N，类型 return-only，进入时刻 {"emitter/lamp-split.1/fork.2":9}，振幅 {"emitter/lamp-split.1/fork.2":8}
- `shared-7-3` [7,3] 朝 E，类型 shared，进入时刻 {"emitter/lamp-split.1/fork.2":11,"emitter/lamp-split.1/fork.1":7}，振幅 {"emitter/lamp-split.1/fork.2":8,"emitter/lamp-split.1/fork.1":-8}
- `direct-3-3` [3,3] 朝 E，类型 direct-only，进入时刻 {"emitter/lamp-split.1/fork.1":3}，振幅 {"emitter/lamp-split.1/fork.1":8}
- `direct-5-3` [5,3] 朝 E，类型 direct-only，进入时刻 {"emitter/lamp-split.1/fork.1":5}，振幅 {"emitter/lamp-split.1/fork.1":-8}

### 3. 各格对主出口合同的影响（取光比例 1%）
- return-2-4 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- return-3-5 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- return-4-5 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- return-5-5 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- return-6-4 (return-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 -0.08000000000000007，到达 2 路）
- shared-7-3 (shared)：合同 保持；bright 强度 256，dark 状态 cancelled（净幅 0，到达 2 路）
- direct-3-3 (direct-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 0.08000000000000007，到达 2 路）
- direct-5-3 (direct-only)：合同 破坏；bright 强度 256，dark 状态 lit（净幅 0.08000000000000007，到达 2 路）

### 4. 推荐方案与故障试盘（第 3 次回返缺失）
- 放置：shared-7-3 [7,3] 朝 E，每次最多分走 1.00%。
- 健康合同：保持（bright=256，dark 两路对消为 0）。
- 真实接收的回返：第 1 次（route=fork.2，t=11，读值=0.08）；第 2 次（route=fork.2，t=23，读值=0.08）。
- 同格的第一次经过（直达支，禁止作为故障证据）：第 1 次 t=7 fork.1；第 2 次 t=19 fork.1；第 3 次 t=31 fork.1。
- 故障报警：[{"cycle":2,"time":35,"reason":"return slot closed with no return reading"}]；出界佐证：[{"reason":"edge","at":[6,7],"route":"emitter/lamp-split.1/fork.2","amplitude":8,"time":34}]。

### 5. 备选位置上的不同故障表征
- 备选 return-6-4 [6,4]（join 前最后一格，仅回返支经过）：主出口合同保持=false；故障下它在 t=33 空槽报警，比共用格的 t=35 早 2 步——更早报警的代价是健康运行时暗出口不再对消，合同被破坏。
- 共用格的故障表征是"同格仍有读数，但少了回返身份 fork.2 的那一条（只剩直达 fork.1）"；备选格的表征是"整格无读数"。
- 直达专用格 direct-3-3：合同保持=false，且结构上看不到回返，永远无法报此故障。

### 6. 改变允许损耗 / 截读时间的复验
- 可行参数组合数：12；被拒组合数：40。
- 各截读时间下的可行档：C=35 → 4 档；C=36 → 4 档；C=40 → 4 档。
- 结论：截读 C≥35（故障回返槽 t=35）且 0<比例<1 时共用格方案恒成立；C≤34 全部被拒。

### 7. 朴素判据的反例（把同路第一次经过当回返）
- 朴素判据每周期都把 `fork.1` 误判为回返，误判次数=3，报警数=0，故障被掩盖=true。

### 8. 可核失败样例
- 截读过短（C=34 < 回返槽 35）：feasible=false，原因：the read window closes before the faulted return slot, so a missing return can never be observed
- 探测下限过高（floor=1，pmax=0.05，最大可读仅 8×0.05=0.4）：feasible=false，逐格拒收：return-2-4: main-exit contract broken；return-3-5: main-exit contract broken；return-4-5: main-exit contract broken；return-5-5: main-exit contract broken；return-6-4: main-exit contract broken；shared-7-3: floor cannot be reached within pmax；direct-3-3: main-exit contract broken；direct-5-3: main-exit contract broken
- 不允许任何取光（pmax=0）：feasible=false，原因：no legal tap fraction: pmax must lie in (0, 1)

## 最终建议
唯一同时保住主出口合同并能暴露缺返故障的，是共用有向格 shared-7-3 [7,3] 朝 E。
取允许的最小比例（试盘 1%），截读时间覆盖故障周期的回返槽（t=35，即两个发射间隔 24 + 11）。
仅当监视器读数的 route 身份等于回返支且该槽为空时报警；直达支第 7 步的第一次经过永远不得作为证据。
