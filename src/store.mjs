import {getBoard} from './boards.mjs';
import {replay} from './layout.mjs';
import {replaySteps, workOrders} from './practice.mjs';

export const storageKey = 'glass-relay/session-v1';
export function serialize(board, moves) {
  replay(board,moves);
  return JSON.stringify({format:1,board:board.id,boardVersion:board.version,moves});
}

const validStepType = new Set(workOrders.flatMap(() => ['phase','couple','gate']));
function cleanSteps(raw) {
  if (!Array.isArray(raw) || raw.length > 10000) throw new RangeError('This bench record is unsupported.');
  return raw.map(step => {
    if (step === null || typeof step !== 'object' || !validStepType.has(step.type)) {
      throw new RangeError('The record contains an invalid step.');
    }
    const cleaned = {type:step.type};
    if (typeof step.id === 'string') cleaned.id = step.id;
    return cleaned;
  });
}

// Practice records keep every submitted mechanical state, not just the result,
// so an order can re-judge the whole rehearsal later.
export function serializePractice(board, steps, reports=[]) {
  replaySteps(board,steps);
  return JSON.stringify({
    format:2, board:board.id, boardVersion:board.version, moves:[], steps, reports,
  });
}

export function restore(raw) {
  const payload = JSON.parse(raw);
  if (payload?.format === 2) {
    if (!Array.isArray(payload.steps) || payload.steps.length > 10000) {
      throw new RangeError('This bench record is unsupported.');
    }
    const board = getBoard(payload.board);
    if (board.kind !== 'practice' || board.version !== payload.boardVersion) {
      throw new RangeError('The bench version does not match.');
    }
    const steps = cleanSteps(payload.steps);
    replaySteps(board,steps);
    return {board, moves:[], steps};
  }
  if (payload?.format !== 1 || !Array.isArray(payload.moves) || payload.moves.length > 10000) {
    throw new RangeError('This bench record is unsupported.');
  }
  const board = getBoard(payload.board);
  if (board.version !== payload.boardVersion) throw new RangeError('The bench version does not match.');
  const moves = payload.moves.map(move => {
    if (typeof move?.id !== 'string' || typeof move.action !== 'string') throw new RangeError('The record contains an invalid move.');
    return {id:move.id,action:move.action};
  });
  replay(board,moves);
  return {board,moves,steps:[]};
}
