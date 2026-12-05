export type ParticipantSide = 'left' | 'right';

export type CountdownDuration = 2 | 3 | 5;

export type CaptureFilter = 'normal' | 'high-contrast';

export interface SessionPresence {
  leftOnline: number;
  rightOnline: number;
}

export interface BoothSession {
  id: string;
  createdAt: string;
  updatedAt: string;
  leftPhotos: (string | null)[];
  rightPhotos: (string | null)[];
  leftCompleted: boolean;
  rightCompleted: boolean;
  friendJoined: boolean;
  friendJoinedAt: string | null;
  completedAt: string | null;
  leftCity: string;
  rightCity: string;
  presence: SessionPresence;
}

export interface LyricStanza {
  poseIndex: number;
  lines: string[];
  poseHint: string;
}

export const SONG_LYRICS: LyricStanza[] = [
  {
    poseIndex: 0,
    lines: ['LAST CHRISTMAS', 'I GAVE U MY', 'HEART'],
    poseHint: 'Make half a heart toward the center',
  },
  {
    poseIndex: 1,
    lines: ['BUT THE VERY', 'NXT DAY U GAVE', 'IT AWAY'],
    poseHint: 'Look and smile toward your friend',
  },
  {
    poseIndex: 2,
    lines: ['THIS YEAR TO', 'SAVE ME FROM', 'TEARS'],
    poseHint: 'Hand on cheek / peace sign',
  },
  {
    poseIndex: 3,
    lines: ['ILL GIVE IT TO', 'SOMEONE', 'SPECIAL'],
    poseHint: 'Lean in together at the center',
  },
];
