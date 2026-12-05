import {inside, key, positionIndex} from './boards.mjs';
import {offsets, send, turn} from './ports.mjs';

export function trace(board, parts=board.parts) {
  const index = positionIndex(parts);
  const queue = parts.filter(part => part.kind === 'source').map(part => ({
    x:part.x, y:part.y, heading:part.heading, amplitude:part.amplitude, source:part.id,
    route:part.id, path:[], seen:new Set(),
  }));
  const stops = [];
  const arrivals = new Map();
  for (let i = 0; i < queue.length; i++) {
    let beam = queue[i];
    for (;;) {
      const [dx,dy] = offsets[beam.heading];
      const x = beam.x + dx;
      const y = beam.y + dy;
      const step = {from:[beam.x,beam.y], to:[x,y], heading:beam.heading, amplitude:beam.amplitude};
      beam.path.push(step);
      const {source, route, amplitude, heading, path} = beam;
      const reading = {source, route, amplitude, heading, path, at:[x,y]};
      if (!inside(board,x,y)) { stops.push({...reading,reason:'edge'}); break; }
      const signature = `${key(x,y)}:${heading}`;
      if (beam.seen.has(signature)) { stops.push({...reading,reason:'loop'}); break; }
      beam.seen.add(signature);
      const part = index.get(key(x,y));
      if (part?.kind === 'splitter' && part.gate === 'closed' && heading === turn('E', part.rotation ?? 0)) {
        stops.push({...reading,reason:'gate'});
        break;
      }
      if (part?.kind === 'receiver' && part.inputHeadings.includes(heading)) {
        if (!arrivals.has(part.id)) arrivals.set(part.id, []);
        arrivals.get(part.id).push(reading);
        break;
      }
      const outputs = send(part,heading,amplitude);
      if (!outputs.length) { stops.push({...reading,reason:'port'}); break; }
      if (outputs.length > 1) {
        for (const [branch,output] of outputs.entries()) {
          queue.push({...beam,x,y,...output,route:`${route}/${part.id}.${branch + 1}`,path:path.slice(),seen:new Set(beam.seen)});
        }
        break;
      }
      beam = {...beam,x,y,...outputs[0]};
    }
  }
  return {arrivals,stops, paths:[...stops,...Array.from(arrivals.values()).flat()]};
}
