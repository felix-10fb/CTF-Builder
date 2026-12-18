export type EventStatus = 'DRAFT' | 'UPCOMING' | 'LIVE' | 'ENDED';
export type ScoringMode = 'dynamic' | 'fixed';
export type ChallengeCategory = 'Web' | 'Crypto' | 'Pwn' | 'Forensics' | 'Misc';
export type ChallengeDifficulty = 'Easy' | 'Medium' | 'Hard';
export type SuitColor =
  | 'red'
  | 'blue'
  | 'lime'
  | 'cyan'
  | 'yellow'
  | 'purple'
  | 'orange'
  | 'pink'
  | 'coral'
  | 'teal';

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
  challengeCount?: number;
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

export interface AdminChallengeItem {
  id: string;
  eventId: string;
  title: string;
  description: string;
  category: ChallengeCategory;
  difficulty: ChallengeDifficulty;
  basePoints: number;
  minPoints: number;
  decay: number;
  currentPoints: number;
  solveCount: number;
  flagMode: 'static' | 'dynamic';
  dynamicPrefix: string;
  hasFlagConfigured: boolean;
  isActive: boolean;
  attachments: AttachmentItem[];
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

export interface SubmissionLogItem {
  id: string;
  submittedPreview: string;
  result: 'correct' | 'incorrect' | 'already_solved';
  createdAt: string;
  username: string;
  suitColor: string;
  teamName: string;
  challengeTitle: string;
  category: string;
}

export interface TeamRosterItem {
  id: string;
  name: string;
  inviteCode: string;
  suitColor: string;
  isSolo: boolean;
  memberCount: number;
  solveCount: number;
}
