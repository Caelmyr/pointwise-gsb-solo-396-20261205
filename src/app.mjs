import {boards, getBoard, key, positionIndex} from './boards.mjs';
import {evaluate} from './layout.mjs';
import {inspectOrder, runSequence, workOrders} from './practice.mjs';
import {restore, serialize, serializePractice, storageKey} from './store.mjs';

const get = id => document.getElementById(id);
const grid = get('grid');
const canvas = get('rays');
const picker = get('bench');
const mark = {source:'◉',splitter:'◇',join:'⊸',receiver:'◎'};
const editableNames = {phase:'Phase plate','return-mirror':'Return mirror','lamp-mirror':'Lamp mirror','return-phase':'Return-arm phase plate','fork':'Main fork gate'};
const stepName = step => step.type === 'couple' ? 'Linked crank flips both plates'
  : step.type === 'gate' ? 'Fork gate toggled'
  : step.id === 'phase' ? 'Flip straight-arm plate' : 'Flip return-arm plate';
const signed = amplitude => amplitude > 0 ? `+${amplitude}` : `${amplitude === 0 ? 0 : amplitude}`;

let board = boards[0];
let moves = [];
let steps = [];
let viewIndex = 0;
let selectedRoute = null;
let result;
let shots = [];

const isPractice = () => board.kind === 'practice';
function useRecord(raw) {
  const restored = restore(raw);
  board = restored.board;
  moves = restored.moves ?? [];
  steps = restored.steps ?? [];
  viewIndex = steps.length;
  selectedRoute = null;
}
try { const saved = localStorage.getItem(storageKey); if (saved) useRecord(saved); } catch {}
for (const definition of boards) picker.add(new Option(definition.title,definition.id));

function recordStatus(text) { get('record-status').textContent = text; }
function save() {
  try {
    localStorage.setItem(storageKey,isPractice()
      ? serializePractice(board,steps,workOrders.map(order => inspectOrder(board,steps,order.id)))
      : serialize(board,moves));
  } catch { recordStatus('This browser could not save the setup locally.'); }
}
function revise(next) {
  moves = next;
  selectedRoute = null;
  recordStatus('');
  save();
  render();
}
function commitStep(step) {
  // Any branch from an earlier position discards every later record first,
  // then the whole rehearsal is recomputed from that point.
  steps = [...steps.slice(0,viewIndex),step];
  viewIndex = steps.length;
  selectedRoute = null;
  recordStatus('');
  save();
  render();
}

function symbol(part) {
  if (part.kind === 'mirror') return part.rotation % 2 ? '╲' : '╱';
  if (part.kind === 'phase') return part.flipped ? '−' : '+';
  if (part.kind === 'splitter' && part.gate) return part.gate === 'closed' ? '⊠' : '◇';
  return mark[part.kind];
}
function renderGrid(parts) {
  const byPosition = positionIndex(parts);
  const readings = isPractice() ? null : result.receivers;
  grid.style.setProperty('--columns', board.width);
  grid.style.setProperty('--rows', board.height);
  grid.replaceChildren();
  for (let y=0; y<board.height; y++) for (let x=0; x<board.width; x++) {
    const part = byPosition.get(key(x,y));
    const cell = document.createElement('div');
    cell.className = 'cell';
    if (part) {
      const interactive = part.editable && !isPractice();
      const item = document.createElement(interactive ? 'button' : 'span');
      item.className = `part ${part.kind}${part.gate === 'closed' ? ' shut' : ''}`;
      const reading = readings?.find(receiver => receiver.id === part.id);
      if (reading) item.dataset.receive = reading.state;
      item.textContent = symbol(part);
      const name = editableNames[part.id] ?? part.id.replaceAll('-',' ');
      item.title = `${name} (${x}, ${y})${part.kind === 'phase' ? (part.flipped ? ', inverted' : ', unchanged') : ''}${part.gate ? `, gate ${part.gate}` : ''}`;
      if (interactive) {
        item.type = 'button';
        item.setAttribute('aria-label', name);
        item.dataset.part = part.id;
        if (part.editable === 'phase') item.setAttribute('aria-pressed',String(part.flipped));
        item.onclick = () => {
          revise([...moves,{id:part.id,action:part.editable}]);
          grid.querySelector(`[data-part="${part.id}"]`)?.focus({preventScroll:true});
        };
      }
      cell.append(item);
    }
    grid.append(cell);
  }
}

function drawFrom(paths) {
  const {width,height} = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = width * pixelRatio;
  canvas.height = height * pixelRatio;
  const context = canvas.getContext('2d');
  context.scale(pixelRatio,pixelRatio);
  context.lineWidth = 2.25;
  context.lineCap = 'round';
  const cellWidth = width / board.width;
  const cellHeight = height / board.height;
  const edges = new Map();
  for (const entry of paths) {
    if (selectedRoute && entry.route !== selectedRoute) continue;
    for (const step of entry.path) {
      const id = `${step.from}/${step.to}`;
      if (!edges.has(id)) edges.set(id,{...step,signs:new Set()});
      edges.get(id).signs.add(Math.sign(step.amplitude));
    }
  }
  for (const edge of edges.values()) {
    const horizontal = edge.from[1] === edge.to[1];
    for (const sign of edge.signs) {
      const spacing = edge.signs.size > 1 ? sign * 2.75 : 0;
      context.strokeStyle = sign < 0 ? '#ff806d' : '#66e0c3';
      context.setLineDash(sign < 0 ? [6,3] : []);
      context.beginPath();
      context.moveTo((edge.from[0]+0.5)*cellWidth+(horizontal?0:spacing),(edge.from[1]+0.5)*cellHeight+(horizontal?spacing:0));
      context.lineTo((edge.to[0]+0.5)*cellWidth+(horizontal?0:spacing),(edge.to[1]+0.5)*cellHeight+(horizontal?spacing:0));
      context.stroke();
    }
  }
}
function draw() {
  if (!result) return;
  drawFrom(result.beams.paths);
}

function routeButton(visit,label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'route';
  button.textContent = label;
  button.dataset.route = visit.route;
  button.setAttribute('aria-pressed',String(selectedRoute === visit.route));
  button.onclick = () => {
    selectedRoute = selectedRoute === visit.route ? null : visit.route;
    for (const other of document.querySelectorAll('.route')) other.setAttribute('aria-pressed',String(other.dataset.route === selectedRoute));
    get('show-all').disabled = !selectedRoute;
    draw();
  };
  return button;
}
function darkDescription(state) {
  return state === 'cancelled' ? 'Two real opposing arrivals cancelled'
    : state === 'blocked' ? 'Blocked: no arrival at the dark port (not a cancellation)'
    : state === 'unfed' ? 'No arrival at this port'
    : `Net amplitude ${signed(0)} · dark port leaked`;
}
function renderReceiverCard(receiver,override) {
  const card = document.createElement('article');
  card.dataset.receiver = receiver.id;
  card.dataset.state = override?.state ?? receiver.state;
  card.className = 'receiver-card';
  const title = document.createElement('h3');
  title.textContent = receiver.id === 'bright' ? 'Bright receiver' : 'Dark receiver';
  const number = document.createElement('strong');
  number.textContent = receiver.intensity;
  const condition = document.createElement('p');
  if (override) condition.textContent = override.description;
  else condition.textContent = receiver.state === 'cancelled' ? 'Opposite signs cancelled' : receiver.state === 'unfed' ? 'No arrival at this port' : `Net amplitude ${signed(receiver.amplitude)}`;
  const target = document.createElement('p');
  target.className = 'target';
  target.textContent = receiver.target === 'bright' ? `Goal ≥ ${receiver.threshold}` : 'Goal: two opposing arrivals, total 0';
  const passes = override ? override.passes : receiver.passes;
  if (passes) card.classList.add('passed');
  card.append(title,number,condition,target);
  for (const [index,visit] of receiver.visits.entries()) {
    card.append(routeButton(visit,`Ray ${index+1} · ${signed(visit.amplitude)} · ${visit.path.length} steps`));
  }
  return card;
}
function renderLessonReads() {
  get('verdict').textContent = result.solved ? 'Both receivers passed' : 'Both receivers are required';
  const reads = get('readings');
  reads.replaceChildren(...result.receivers.map(receiver => renderReceiverCard(receiver)));
  get('stop-count').textContent = result.beams.stops.length;
  get('stops').replaceChildren(...result.beams.stops.map(stop => routeButton(stop,`${{edge:'Exited bench',port:'Blocked port',loop:'Loop',gate:'Stopped by closed gate'}[stop.reason]} · ${signed(stop.amplitude)}`)));
}
function renderPracticeReads(shot) {
  const brightPart = board.parts.find(item => item.id === 'bright');
  const darkPart = board.parts.find(item => item.id === 'dark');
  get('verdict').textContent = shot.leak ? 'Dark port leak recorded on this step'
    : shot.blocked ? 'Dark port blocked: zero light, but no cancellation'
    : shot.dark.state === 'cancelled' ? 'Two real opposing arrivals at the dark port' : 'Reading recorded';
  const brightCard = renderReceiverCard({...brightPart,intensity:shot.bright.intensity,amplitude:shot.bright.amplitude,state:shot.bright.state,visits:shot.beams.arrivals.get('bright') ?? [],threshold:brightPart.threshold,target:'bright',passes:shot.bright.passes});
  const darkCard = renderReceiverCard({...darkPart,intensity:shot.dark.intensity,amplitude:shot.dark.amplitude,state:shot.dark.state,visits:shot.beams.arrivals.get('dark') ?? [],threshold:0,target:'dark',passes:shot.dark.state === 'cancelled'},
    {state:shot.dark.state,description:darkDescription(shot.dark.state),passes:shot.dark.state === 'cancelled'});
  get('readings').replaceChildren(brightCard,darkCard);
  get('stop-count').textContent = result.beams.stops.length;
  get('stops').replaceChildren(...result.beams.stops.map(stop => routeButton(stop,`${{edge:'Exited bench',port:'Blocked port',loop:'Loop',gate:'Stopped by closed gate'}[stop.reason]} · ${key(stop.at[0],stop.at[1])} · ${signed(stop.amplitude)}`)));
}

function renderTimeline(activeIndex) {
  const list = get('timeline-list');
  list.replaceChildren();
  shots.forEach((shot,index) => {
    const item = document.createElement('li');
    item.className = `moment${index === activeIndex ? ' active' : ''}${shot.leak ? ' leak' : ''}${shot.blocked ? ' blocked' : ''}${shot.dark.state === 'cancelled' ? ' cancelled' : ''}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'moment-button';
    const tag = index === 0 ? 'Start' : `Step ${index}`;
    const label = index === 0 ? 'Initial layout' : stepName(steps[index-1]);
    const status = shot.leak ? 'leak' : shot.blocked ? 'blocked' : shot.dark.state === 'cancelled' ? 'cancelled' : 'lit';
    button.innerHTML = `<span class="moment-tag">${tag}</span><span class="moment-label">${label}</span><span class="moment-state ${status}">${status}</span>`;
    button.setAttribute('aria-current',String(index === activeIndex));
    button.onclick = () => { viewIndex = index; selectedRoute = null; render(); };
    item.append(button);
    list.append(item);
  });
  get('step-prev').disabled = activeIndex === 0;
  get('step-next').disabled = activeIndex === shots.length - 1;
  get('step-branch').disabled = activeIndex === shots.length - 1;
}

function routeEvidence(visit) {
  return `${visit.route} · ${visit.signed} · ${visit.steps} steps · last cell ${visit.from.join(',')}`;
}
function renderSnapshot(shot) {
  const panel = get('snapshot');
  panel.replaceChildren();
  const head = document.createElement('h4');
  head.textContent = shot.index === 0 ? 'Start layout (before any step)' : `Step ${shot.index} · ${stepName(steps[shot.index-1])}`;
  const rows = [
    ['Bright port intensity', String(shot.bright.intensity)],
    ['Dark port intensity', String(shot.dark.intensity)],
    ['Dark port condition', darkDescription(shot.dark.state)],
    ['Real dark arrivals', shot.dark.visits.length ? shot.dark.visits.map(v => v.signed).join(', ') : 'none'],
    ['Plate positions', Object.entries(shot.plateStates).map(([id,flipped]) => `${id} ${flipped ? 'inverted (−)' : 'unchanged (+)'}`).join(' · ')],
    ['Fork gate', shot.gateState],
    ['Leak recorded', shot.leak ? 'yes' : 'no'],
    ['Cut-off points', shot.gates.length ? shot.gates.map(g => `${g.position} (${signed(g.amplitude)})`).join(', ') : (shot.strayStops.length ? shot.strayStops.map(s => `${s.position} ${s.reason}`).join(', ') : 'none')],
  ];
  const dl = document.createElement('dl');
  for (const [term,value] of rows) {
    const dt = document.createElement('dt'); dt.textContent = term;
    const dd = document.createElement('dd'); dd.textContent = value;
    dl.append(dt,dd);
  }
  const evidenceHead = document.createElement('p');
  evidenceHead.className = 'evidence-head';
  evidenceHead.textContent = 'Per-route evidence';
  const evidenceList = document.createElement('ul');
  evidenceList.className = 'evidence';
  for (const visit of shot.dark.visits) {
    const li = document.createElement('li');
    li.textContent = `dark · ${routeEvidence(visit)}`;
    evidenceList.append(li);
  }
  for (const visit of shot.bright.visits) {
    const li = document.createElement('li');
    li.textContent = `bright · ${routeEvidence(visit)}`;
    evidenceList.append(li);
  }
  for (const gate of shot.gates) {
    const li = document.createElement('li');
    li.textContent = `cut · ${gate.position} · ${signed(gate.amplitude)} · ${gate.route}`;
    evidenceList.append(li);
  }
  panel.append(head,dl,evidenceHead,evidenceList);
}

function renderOrders() {
  const root = get('orders');
  const list = get('order-list');
  list.replaceChildren();
  for (const order of workOrders) {
    const report = inspectOrder(board,steps,order.id);
    const card = document.createElement('article');
    card.className = `order-card${report.passes ? ' passed' : ''}`;
    const title = document.createElement('h3');
    title.textContent = order.title;
    const verdict = document.createElement('p');
    verdict.className = 'order-verdict';
    if (report.passes) verdict.textContent = 'Passes on the current rehearsal.';
    else if (report.firstFault === 0) verdict.textContent = 'Fails: the ordered ending layout was never reached.';
    else verdict.textContent = `Fails first at step ${report.firstFault}.`;
    const detail = document.createElement('p');
    detail.className = 'order-detail';
    detail.textContent = `${order.summary} Longest blocked run recorded: ${report.maxBlockedRun}.`;
    if (!report.passes) {
      const fault = report.checks[report.firstFault] ?? report.checks[0];
      const why = document.createElement('ul');
      why.className = 'order-problems';
      for (const problem of fault.problems) {
        const li = document.createElement('li'); li.textContent = problem; why.append(li);
      }
      card.append(title,verdict,detail,why);
    } else card.append(title,verdict,detail);
    list.append(card);
  }
}

function render() {
  picker.value = board.id;
  get('bench-name').textContent = board.title;
  get('bench-brief').textContent = isPractice()
    ? 'Move the dark-port cancellation from the straight arm to the return arm. Bright port must stay at 256; the dark port must never glow.'
    : 'Turn the mirrors and flip the phase plate to pass both receivers.';
  get('drill-console').hidden = !isPractice();
  get('timeline').hidden = !isPractice();
  get('orders').hidden = !isPractice();
  get('undo').disabled = isPractice() ? steps.length === 0 : moves.length === 0;
  get('reset').disabled = isPractice() ? steps.length === 0 : moves.length === 0;
  get('show-all').disabled = !selectedRoute;
  if (isPractice()) {
    shots = runSequence(board,steps);
    const shot = shots[viewIndex] ?? shots.at(-1);
    viewIndex = shot.index;
    result = {beams:shot.beams,receivers:[]};
    renderGrid(shot.parts);
    renderPracticeReads(shot);
    renderTimeline(viewIndex);
    renderSnapshot(shot);
    renderOrders();
  } else {
    result = evaluate(board,moves);
    renderGrid(result.parts);
    renderLessonReads();
  }
  draw();
}

picker.onchange = () => {
  board = getBoard(picker.value);
  moves = []; steps = []; viewIndex = 0; selectedRoute = null;
  save(); render();
};
get('undo').onclick = () => {
  if (isPractice()) {
    steps = steps.slice(0,-1);
    viewIndex = steps.length;
  } else moves = moves.slice(0,-1);
  selectedRoute = null; save(); render();
};
get('reset').onclick = () => { moves = []; steps = []; viewIndex = 0; selectedRoute = null; save(); render(); };
get('show-all').onclick = () => { selectedRoute = null; render(); };
get('step-prev').onclick = () => { if (viewIndex > 0) { viewIndex -= 1; selectedRoute = null; render(); } };
get('step-next').onclick = () => { if (viewIndex < shots.length - 1) { viewIndex += 1; selectedRoute = null; render(); } };
get('step-branch').onclick = () => {
  if (viewIndex >= steps.length) return;
  steps = steps.slice(0,viewIndex);
  selectedRoute = null;
  recordStatus(`Branching from ${viewIndex === 0 ? 'the start' : `step ${viewIndex}`}; every later record is now recomputed on the next submit.`);
  save();
  render();
};
for (const button of document.querySelectorAll('.drill-actions button')) {
  button.onclick = () => commitStep(JSON.parse(button.dataset.step));
}
get('export').onclick = () => {
  const payload = isPractice()
    ? serializePractice(board,steps,workOrders.map(order => inspectOrder(board,steps,order.id)))
    : serialize(board,moves);
  const url = URL.createObjectURL(new Blob([payload],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${board.id}-${isPractice() ? 'rehearsal' : 'setup'}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};
get('import').onclick = () => get('file').click();
get('file').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try { useRecord(await file.text()); save(); render(); recordStatus(isPractice() ? 'Rehearsal opened.' : 'Setup opened.'); }
  catch { recordStatus('Could not open this setup.'); }
  finally { event.target.value = ''; }
};
new ResizeObserver(draw).observe(canvas);
render();
