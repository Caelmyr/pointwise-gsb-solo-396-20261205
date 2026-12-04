import {getBoard} from './boards.mjs';
import {replay} from './layout.mjs';

export const storageKey = 'glass-relay/session-v1';
export function serialize(board, moves) {
  replay(board,moves);
  return JSON.stringify({format:1,board:board.id,boardVersion:board.version,moves});
}

export function restore(raw) {
  const payload = JSON.parse(raw);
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
  return {board,moves};
}
