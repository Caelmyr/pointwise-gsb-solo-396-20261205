import {boards, getBoard, key, positionIndex} from './boards.mjs';
import {evaluate} from './layout.mjs';
import {restore, serialize, storageKey} from './store.mjs';

const get = id => document.getElementById(id);
const grid = get('grid');
const canvas = get('rays');
const picker = get('bench');
const mark = {source:'◉',splitter:'◇',join:'⊸',receiver:'◎'};
const editableNames = {phase:'Phase plate','return-mirror':'Return mirror','lamp-mirror':'Lamp mirror'};
let board = boards[0];
let moves = [];
let selectedRoute = null;
let result;

function useRecord(raw) {
  const restored = restore(raw);
  board = restored.board;
  moves = restored.moves;
  selectedRoute = null;
}
try { const saved = localStorage.getItem(storageKey); if (saved) useRecord(saved); } catch {}
for (const definition of boards) picker.add(new Option(definition.title,definition.id));

function recordStatus(text) { get('record-status').textContent = text; }
function save() {
  try { localStorage.setItem(storageKey,serialize(board,moves)); }
  catch { recordStatus('This browser could not save the setup locally.'); }
}
function revise(next) {
  moves = next;
  selectedRoute = null;
  recordStatus('');
  save();
  render();
}
const signed = amplitude => amplitude > 0 ? `+${amplitude}` : `${amplitude === 0 ? 0 : amplitude}`;
function symbol(part) {
  if (part.kind === 'mirror') return part.rotation % 2 ? '╲' : '╱';
  if (part.kind === 'phase') return part.flipped ? '−' : '+';
  return mark[part.kind];
}
function renderGrid() {
  const byPosition = positionIndex(result.parts);
  grid.style.setProperty('--columns', board.width);
  grid.style.setProperty('--rows', board.height);
  grid.replaceChildren();
  for (let y=0; y<board.height; y++) for (let x=0; x<board.width; x++) {
    const part = byPosition.get(key(x,y));
    const cell = document.createElement('div');
    cell.className = 'cell';
    if (part) {
      const item = document.createElement(part.editable ? 'button' : 'span');
      item.className = `part ${part.kind}`;
      const reading = result.receivers.find(receiver => receiver.id === part.id);
      if (reading) item.dataset.receive = reading.state;
      item.textContent = symbol(part);
      const name = editableNames[part.id] ?? part.id.replaceAll('-',' ');
      item.title = `${name} (${x}, ${y})${part.kind === 'phase' ? (part.flipped ? ', inverted' : ', unchanged') : ''}`;
      if (part.editable) {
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

function draw() {
  if (!result) return;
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
  for (const entry of result.beams.paths) {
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
function renderReads() {
  get('verdict').textContent = result.solved ? 'Both receivers passed' : 'Both receivers are required';
  const reads = get('readings');
  reads.replaceChildren();
  for (const receiver of result.receivers) {
    const card = document.createElement('article');
    card.dataset.receiver = receiver.id;
    card.dataset.state = receiver.state;
    card.className = 'receiver-card';
    const title = document.createElement('h3');
    title.textContent = receiver.id === 'bright' ? 'Bright receiver' : 'Dark receiver';
    const number = document.createElement('strong');
    number.textContent = receiver.intensity;
    const condition = document.createElement('p');
    condition.textContent = receiver.state === 'cancelled' ? 'Opposite signs cancelled' : receiver.state === 'unfed' ? 'No arrival at this port' : `Net amplitude ${signed(receiver.amplitude)}`;
    const target = document.createElement('p');
    target.className = 'target';
    target.textContent = receiver.target === 'bright' ? `Goal ≥ ${receiver.threshold}` : 'Goal: two opposing arrivals, total 0';
    if (receiver.passes) card.classList.add('passed');
    card.append(title,number,condition,target);
    for (const [index,visit] of receiver.visits.entries()) {
      card.append(routeButton(visit,`Ray ${index+1} · ${signed(visit.amplitude)} · ${visit.path.length} steps`));
    }
    reads.append(card);
  }
  get('stop-count').textContent = result.beams.stops.length;
  get('stops').replaceChildren(...result.beams.stops.map(stop => routeButton(stop,`${{edge:'Exited bench',port:'Blocked port',loop:'Loop'}[stop.reason]} · ${signed(stop.amplitude)}`)));
}
function render() {
  result = evaluate(board,moves);
  picker.value = board.id;
  get('bench-name').textContent = board.title;
  get('undo').disabled = moves.length === 0;
  get('reset').disabled = moves.length === 0;
  get('show-all').disabled = !selectedRoute;
  renderGrid();
  renderReads();
  draw();
}

picker.onchange = () => {board = getBoard(picker.value); revise([]);};
get('undo').onclick = () => revise(moves.slice(0,-1));
get('reset').onclick = () => revise([]);
get('show-all').onclick = () => {selectedRoute = null; render();};
get('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([serialize(board,moves)],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${board.id}-setup.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};
get('import').onclick = () => get('file').click();
get('file').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try { useRecord(await file.text()); save(); render(); recordStatus('Setup opened.'); }
  catch { recordStatus('Could not open this setup.'); }
  finally { event.target.value = ''; }
};
new ResizeObserver(draw).observe(canvas);
render();
