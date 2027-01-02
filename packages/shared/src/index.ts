import { z } from 'zod';

export const PHASES = ['LOBBY', 'SELECT_QUESTIONER', 'SELECT_ANSWERER', 'CHOOSING', 'ASKING_LIVE', 'RESPONDING', 'CONFIRMING', 'ROUND_END', 'FINISHED', 'PAUSED'] as const;
export type Phase = (typeof PHASES)[number];
export type Choice = 'truth' | 'dare';
export type Role = 'admin' | 'player';
export const COMFORT = ['chill', 'party', 'deep'] as const;
export const AVATAR_COLORS = ['#E8B36B', '#7FD1B9', '#9DB7F0', '#E59AA7', '#C7D38A', '#B8C4C0'] as const;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const TRUTH_LIMIT = 2;

export interface Me { id: string; username: string; displayName: string; color: string; role: Role; mustChangePassword: boolean; createdAt: string }
export interface AdminUser extends Me { status: 'active' | 'disabled' }
export type ClientPlatform = 'mobile' | 'desktop' | 'web';
export interface MemberView { userId: string; name: string; color: string; platform: ClientPlatform; ready: boolean; connected: boolean; sittingOut: boolean; waiting: boolean; isHost: boolean }
export interface Turn { id: string; questionerId: string | null; answererId: string | null; choice: Choice | null; autoDare: boolean }
export interface RoomView {
  id: string; code: string; name: string; maxPlayers: number; comfort: (typeof COMFORT)[number];
  roundLimit: number | null; privacy: 'code' | 'approval'; locked: boolean; hostId: string;
  version: number; phaseVersion: number; phase: Phase; pausedFrom: Phase | null; pauseReason: 'host' | 'players' | null;
  deadline: number | null; serverNow: number; animSeed: number; completedRounds: number;
  members: MemberView[]; pending: { userId: string; name: string }[];
  turn: Turn | null; lastOutcome: 'completed' | 'cancelled' | null; truthBlocked: boolean;
  /** Sent only when a game has finished. */
  recap?: RecapRow[];
}
export interface ChatMessage { id: string; clientId: string; senderId: string; senderName: string; color: string; text: string; createdAt: string }

const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,20}$/, 'Use 3–20 lowercase letters, numbers or _');
const displayName = z.string().trim().min(1).max(20);
export const passwordSchema = z.string().min(10, 'At least 10 characters').max(72);
export const loginSchema = z.object({ username: z.string().trim().toLowerCase().min(1).max(20), password: z.string().min(1).max(72) });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(72), newPassword: passwordSchema });
/** A title players pick for themselves: plain text, no control characters. */
export const titleSchema = z.object({ title: z.string().trim().max(24).regex(/^[^\p{Cc}<>]*$/u) });
export const profileSchema = z.object({ displayName, color: z.enum(AVATAR_COLORS) });
export const createUserSchema = z.object({ username, displayName, role: z.enum(['admin', 'player']), adminPassword: z.string().max(72).optional() });
export const updateUserSchema = z.object({ username: username.optional(), displayName: displayName.optional(), role: z.enum(['admin', 'player']).optional(), status: z.enum(['active', 'disabled']).optional(), adminPassword: z.string().max(72).optional() });
export const deleteUserSchema = z.object({ confirmUsername: z.string() });
export const roomSettingsSchema = z.object({
  name: z.string().trim().min(1).max(32), maxPlayers: z.number().int().min(2).max(10), comfort: z.enum(COMFORT),
  roundLimit: z.number().int().min(1).max(100).nullable(), privacy: z.enum(['code', 'approval']),
});
export type RoomSettings = z.infer<typeof roomSettingsSchema>;
export const joinSchema = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z2-9]{6}$/) });
export const reportSchema = z.object({ reportedId: z.uuid(), roomId: z.uuid().nullable(), reason: z.string().trim().min(3).max(300) });

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), ready: z.boolean() }),
  z.object({ type: z.literal('sitOut'), sittingOut: z.boolean() }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('choose'), choice: z.enum(['truth', 'dare']) }),
  z.object({ type: z.literal('asked') }),
  z.object({ type: z.literal('done') }),
  z.object({ type: z.literal('confirm') }),
  z.object({ type: z.literal('notYet') }),
  z.object({ type: z.literal('skip') }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('end') }),
  z.object({ type: z.literal('backToLobby') }),
  z.object({ type: z.literal('lock'), locked: z.boolean() }),
  z.object({ type: z.literal('settings'), settings: roomSettingsSchema }),
  z.object({ type: z.literal('kick'), userId: z.uuid(), ban: z.boolean() }),
  z.object({ type: z.literal('admit'), userId: z.uuid(), allow: z.boolean() }),
  z.object({ type: z.literal('leave') }),
]);
export type Action = z.infer<typeof actionSchema>;
export const actionEnvelope = z.object({ roomId: z.uuid(), version: z.number().int().nonnegative(), actionId: z.uuid(), action: actionSchema });
export const enterSchema = z.object({ roomId: z.uuid(), platform: z.enum(['mobile', 'desktop', 'web']).optional() });
export const chatSchema = z.object({ roomId: z.uuid(), clientId: z.uuid(), text: z.string().trim().min(1).max(500) });
export interface Person { id: string; name: string; color: string }
export interface DmMessage { id: string; clientId: string; from: string; to: string; text: string; createdAt: string; readAt: string | null }
const dmText = z.string().trim().min(1).max(500);
export const dmSendSchema = z.object({ to: z.uuid(), clientId: z.uuid(), text: dmText });
export const dmWithSchema = z.object({ with: z.uuid() });
export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string; message: string };

export interface RecapRow { userId: string; name: string; truths: number; dares: number; asked: number }
export interface ProfileStats { rooms: number; truths: number; dares: number; asked: number }
export const inviteSchema = z.object({ roomId: z.uuid(), to: z.uuid() });
export interface Invite { roomId: string; code: string; roomName: string; fromName: string }
