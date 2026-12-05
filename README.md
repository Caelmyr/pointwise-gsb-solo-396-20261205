# Glass Relay

Start a local static server with `python3 -m http.server` from this directory, then open its address. Choose a teaching bench, turn its two adjustable mirrors, and toggle the phase plate. Each receiver's ray rows isolate the corresponding physical route. Positive and negative contributions retain independent identities where they share the exit.

## Plate-swap drill

The **First light · plate-swap drill** bench keeps the two teaching boards untouched and rehearses moving the dark-port cancellation from the straight arm to the return arm. It starts with both teaching mirrors already set: the straight-arm plate at (4,3) inverts, and a second plate at (6,2) sits in the south-bound return arm without inverting. The goal is to swap those roles while the bright port stays at 256 and the dark port never glows.

Each console button submits exactly one mechanical state, and every step is re-traced from the source with its brightness, real arrival signs, cut-off positions and leak flag recorded:

- **Linked crank** flips both plates in a single atomic step, so no half-turned layout is ever traced.
- Single plate flips can be rehearsed too; either ordering leaks 256 through the dark port with equal-sign arrivals (+8,+8 or −8,−8), and the linked-crank order rejects that sequence even when both ends read zero.
- The main fork gate at (2,3) only cuts the beam split off after the bright branch, so the bright port keeps reading 256. Shut steps are marked **blocked**, never as cancellation: the dark port receives no arrivals and the beam stops at (2,3).

Three work orders judge any recorded sequence: the linked-crank order (no cut beam at all), the three-step gate order, and a stricter two-step recheck that names the exact over-limit step when the same four-step gate process is replayed. The timeline lets you review the start and every later moment, branch from an earlier position (records after it are recomputed), undo, reset, and export or reopen the full rehearsal with per-step readings, per-route evidence, cut-off points and order verdicts.

Run the domain tests with `node --test`. Set `GLASS_PLAYWRIGHT` to the absolute module directory for Playwright and `GLASS_CHROME` to a Chromium executable if your local setup uses external dependencies. The browser tests start their own loopback preview and write screenshots and JSON evidence to `GLASS_EVIDENCE` when that variable is set.
