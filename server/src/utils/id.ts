import crypto from 'node:crypto';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const AVATAR_COLORS = [
  '#38bdf8', // sky
  '#818cf8', // indigo
  '#f472b6', // pink
  '#fb923c', // orange
  '#34d399', // emerald
  '#facc15', // yellow
  '#a78bfa', // violet
  '#2dd4bf', // teal
  '#f87171', // red
  '#60a5fa', // blue
];

export function generateUuid(): string {
  return crypto.randomUUID();
}

export function generateToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateRoomCode(length = 6): string {
  const randomBytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ROOM_CODE_ALPHABET[randomBytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

export function pickAvatarColor(index: number): string {
  return AVATAR_COLORS[index % AVATAR_COLORS.length];
}
