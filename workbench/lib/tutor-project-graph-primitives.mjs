import { createHash } from 'node:crypto';

export const identifier = s => typeof s === 'string' && s.length <= 64 && /^[\p{L}_][\p{L}\p{N}_ -]*$/u.test(s) ? s : undefined;
export const symbol = s => typeof s === 'string' && s.length <= 180 && s.split('.').length <= 8 && s.split('.').every(identifier) ? s : undefined;
export const sha = s => createHash('sha256').update(s,'utf8').digest('hex');
