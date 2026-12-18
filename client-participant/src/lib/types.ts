export type EventStatus = 'DRAFT' | 'UPCOMING' | 'LIVE' | 'ENDED';
export type ScoringMode = 'dynamic' | 'fixed';
export type ChallengeCategory = 'Web' | 'Crypto' | 'Pwn' | 'Forensics' | 'Misc';

export interface User {
  id: string;
  username: string;
  email: string;
  role: 'admin' | 'participant';
  suitColor: string;
}

export interface EventItem {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  startTime: string;
  endTime: string;
  isPublished: boolean;
  scoringMode: ScoringMode;
  themeColor: string;
  bannerMotif: 'skeld' | 'mira' | 'polus' | 'airship';
  maxTeamSize: number;
  status: EventStatus;
  teamCount?: number;
  solveCount?: number;
}

export interface AttachmentItem {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

export interface ChallengeItem {
  id: string;
  eventId: string;
  title: string;
  description: string;
  category: ChallengeCategory;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  basePoints: number;
  minPoints: number;
  decay: number;
  currentPoints: number;
  solveCount: number;
  flagMode: 'static' | 'dynamic';
  isActive: boolean;
  solvedByTeam: boolean;
  solveInfo: {
    solvedByUserId: string;
    solvedByUsername: string;
    solvedAt: string;
  } | null;
  attachments: AttachmentItem[];
}

export interface TeamDetails {
  id: string;
  name: string;
  inviteCode: string;
  suitColor: string;
  isSolo: boolean;
  captainUserId: string | null;
  members: Array<{
    userId: string;
    username: string;
    suitColor: string;
    joinedAt: string;
  }>;
  solves: Array<{
    challengeId: string;
    challengeTitle: string;
    category: string;
    solvedByUserId: string;
    solvedByUsername: string;
    isFirstBlood: boolean;
    solvedAt: string;
  }>;
}

export interface LeaderboardEntry {
  rank: number;
  teamId: string;
  teamName: string;
  suitColor: string;
  isSolo: boolean;
  score: number;
  solveCount: number;
  firstBloodCount: number;
  memberCount: number;
  lastSolveAt: string | null;
}

export interface SolveActivityItem {
  solveId: string;
  teamId: string;
  teamName: string;
  suitColor: string;
  solverUsername: string;
  challengeId: string;
  challengeTitle: string;
  category: string;
  points: number;
  isFirstBlood: boolean;
  createdAt: string;
}

export interface TeamHistorySeries {
  teamId: string;
  teamName: string;
  suitColor: string;
  points: Array<{
    timestamp: string;
    score: number;
    rank: number;
    challengeTitle: string;
  }>;
}

export interface ScoreboardPayload {
  eventId: string;
  scoringMode: ScoringMode;
  standings: LeaderboardEntry[];
  recentActivity: SolveActivityItem[];
  history: TeamHistorySeries[];
  updatedAt: string;
  cacheSource: 'redis-hit' | 'redis-hydrated';
}

export interface FlagSubmitResponse {
  status: 'correct' | 'incorrect' | 'already_solved' | 'rate_limited';
  message?: string;
  error?: string;
  pointsAwarded?: number;
  isFirstBlood?: boolean;
  remainingAttempts?: number;
  retryAfterSeconds?: number;
  scoreboard?: ScoreboardPayload;
}
