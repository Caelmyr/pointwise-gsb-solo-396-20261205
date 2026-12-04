import {trace} from './propagation.mjs';
import {complete, inspectReceivers} from './receivers.mjs';

export function apply(parts, move) {
  const part = parts.find(item => item.id === move?.id);
  if (!part || part.editable !== move.action) throw new RangeError('This move is unavailable.');
  const change = move.action === 'rotate' ? {rotation:((part.rotation ?? 0) + 1) % 4} : {flipped:!part.flipped};
  return parts.map(item => item === part ? {...part,...change} : item);
}

export function replay(board, moves) {
  return moves.reduce(apply,board.parts);
}

export function evaluate(board, moves) {
  const parts = replay(board,moves);
  const beams = trace(board,parts);
  const receivers = inspectReceivers(parts,beams.arrivals);
  return {parts,beams,receivers,solved:complete(receivers)};
}
