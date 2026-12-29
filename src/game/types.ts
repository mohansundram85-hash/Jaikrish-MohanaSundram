export type Letter = 'A' | 'B' | 'C';
export type CellValue = Letter | null;
export type PlayerSide = 'player' | 'rival';
export type Difficulty = 'gentle' | 'club' | 'master';
export type RuleMode = 'alternating';
export type GameScreen =
  | 'TITLE'
  | 'PLAYING'
  | 'ROBOT'
  | 'ROOMS'
  | 'SOCIAL'
  | 'TOURNAMENTS'
  | 'CHALLENGES'
  | 'ACADEMY'
  | 'PROFILE'
  | 'STANDINGS'
  | 'NOTIFICATIONS'
  | 'SETTINGS';
export type MoveGrade = 'Brilliant' | 'Best' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Blunder';
export type AcademyTier = 'Foundation' | 'Tactics' | 'Strategy' | 'Master';

export interface Triad {
  id: string; // canonical "minIdx-midIdx-maxIdx"
  cells: [number, number, number]; // ordered in reading order [start, mid, end]
  letters: 'ABC' | 'CBA';
  owner: PlayerSide;
  moveNumber: number;
}

export interface ThreatOpportunity {
  targetIndex: number;
  targetRow: number;
  targetCol: number;
  replyLetter: Letter;
  points: number;
  triads: Array<{
    cells: [number, number, number];
    letters: 'ABC' | 'CBA';
  }>;
  anchorCells: number[]; // existing filled cells involved in the threat
  patternLabel: string; // e.g., "A _ C bridge" or "A B _ line"
}

export interface CandidateMove {
  index: number;
  row: number;
  col: number;
  letter: Letter;
  immediatePts: number;
  immediateTriads: Array<{
    cells: [number, number, number];
    letters: 'ABC' | 'CBA';
  }>;
  giftsCreated: ThreatOpportunity[];
  totalGiftPoints: number;
  maxSingleGiftPoints: number;
  evalScore: number;
}

export interface TeacherAnalysis {
  moveNumber: number;
  side: PlayerSide;
  actualMove: {
    index: number;
    row: number;
    col: number;
    letter: Letter;
    immediatePts: number;
    giftsCreated: ThreatOpportunity[];
    totalGiftPoints: number;
    evalScore: number;
  };
  bestMove: CandidateMove;
  missedWin: CandidateMove | null;
  grade: MoveGrade;
  delta: number; // bestEval - actualEval
  headline: string;
  explanation: string;
  safeMovesRemaining: number;
  boardSnapshotBefore: CellValue[];
  triadKeysBefore: string[];
}

export interface MoveRecord {
  moveNumber: number;
  side: PlayerSide;
  index: number;
  row: number;
  col: number;
  letter: Letter;
  pointsScored: number;
  triadsFormed: Triad[];
  keptTurn: boolean;
  analysis: TeacherAnalysis | null; // filled for player moves
}

export interface HintData {
  tier: 1 | 2 | 3;
  headline: string;
  detail: string;
  highlightIndex: number | null;
  highlightLetter: Letter | null;
  previewTriads: Array<{
    cells: [number, number, number];
    letters: 'ABC' | 'CBA';
  }>;
}

export interface BoardOverlay {
  kind: 'mistake' | 'best' | 'gift' | 'hint' | 'lesson';
  index: number;
  letter?: Letter;
  label?: string;
}

export interface BoardLineOverlay {
  cells: [number, number, number];
  kind: 'mistake-gift' | 'missed-best' | 'hint';
}

export interface AcademyLesson {
  id: string;
  order: number;
  tier: AcademyTier;
  title: string;
  subtitle: string;
  goalText: string;
  conceptSummary: string;
  setupCells: Array<{ row: number; col: number; letter: Letter }>;
  existingTriadOwners?: Array<{ cells: [number, number, number]; owner: PlayerSide }>;
  evaluator:
    | { type: 'min_score'; minPoints: number }
    | { type: 'safe_move'; mustBeZeroGifts: true; requireSpecificLetter?: Letter }
    | { type: 'avoid_blunder'; maxGiftPoints: number }
    | { type: 'exact_best'; minPoints?: number }
    | { type: 'forced_sacrifice'; maxReplyPoints: number };
  hints: [string, string, string];
  solutionExplain: string;
  xpReward: number;
}

export type RankTitle =
  | 'Novice'
  | 'Apprentice'
  | 'Tactician'
  | 'Strategist'
  | 'Academy Scholar'
  | 'Master';

export interface PlayerProfileData {
  ownerId: string;
  username: string;
  usernameKey: string;
  rankTitle: RankTitle;
  xp: number;
  rating: number;
  matchesPlayed: number;
  matchesWon: number;
  bestScore: number;
  bestCombo: number;
  totalTriads: number;
  bestMoveCount: number;
  mistakeCount: number;
  blunderCount: number;
  starsTotal: number;
  lessonsCompleted: string[];
  lessonStars: Record<string, number>;
  achievements: string[];
  isLocalGuest?: boolean;
}

export interface MatchSummaryRecord {
  id: string;
  ownerId: string;
  status?: 'active' | 'completed';
  difficulty: Difficulty;
  ruleMode: RuleMode;
  playerScore: number;
  rivalScore: number;
  outcome: 'in_progress' | 'win' | 'loss' | 'draw';
  bestCombo: number;
  bestMoves: number;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
  totalMoves: number;
  createdAtLabel: string;
}

export interface GameRoomData {
  roomCode: string;
  hostId: string;
  hostUsername: string;
  guestId: string;
  guestUsername: string;
  status: 'waiting' | 'active' | 'finished' | 'cancelled';
  ruleMode: 'alternating';
  isPublic: boolean;
  board: CellValue[];
  triadKeys: string[];
  triadOwners: Array<'host' | 'guest'>;
  hostScore: number;
  guestScore: number;
  turnSide: 'host' | 'guest';
  moveCount: number;
  lastMoveIndex: number;
  winnerSide: '' | 'host' | 'guest' | 'draw';
}

export interface LeaderboardRow {
  ownerId: string;
  username: string;
  rating: number;
  wins: number;
  matchesPlayed: number;
  lessonsCount: number;
  starsTotal: number;
  bestScore: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  category: 'Play' | 'Academy' | 'Mastery';
}

export interface FriendshipRecord {
  pairId: string;
  userA: string;
  userB: string;
  usernameA: string;
  usernameB: string;
  requesterId: string;
  status: 'pending' | 'accepted';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface BlockRecord {
  blockId: string;
  blockerId: string;
  blockedId: string;
  blockedUsername: string;
}

export interface PresenceRecord {
  userId: string;
  username: string;
  online: boolean;
  lastSeenMs: number;
}

export interface GameInviteRecord {
  id: string;
  inviterId: string;
  inviterUsername: string;
  inviteeId: string;
  inviteeUsername: string;
  roomCode: string;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired';
  expiresAtMs: number;
  createdAtMs: number;
}

export type NotificationCategory =
  | 'friend_request'
  | 'friend_accepted'
  | 'game_invite'
  | 'invite_accepted'
  | 'opponent_joined'
  | 'match_started'
  | 'match_completed'
  | 'tournament'
  | 'rematch';

export interface NotificationItem {
  id: string;
  recipientId: string;
  senderId: string;
  senderUsername: string;
  category: NotificationCategory;
  title: string;
  body: string;
  actionCode?: string;
  read: boolean;
  createdAtMs: number;
}

export interface NotificationPreferences {
  friendRequests: boolean;
  gameInvites: boolean;
  matchUpdates: boolean;
  tournaments: boolean;
}

export interface TournamentRecord {
  id: string;
  title: string;
  tier: 'daily' | 'weekly' | 'seasonal' | 'private';
  status: 'open' | 'active' | 'completed';
  hostId: string;
  hostUsername: string;
  isPrivate: boolean;
  maxPlayers: 4 | 8;
  participantIds: string[];
  participantUsernames: Record<string, string>;
  championId: string;
  rewardLabel: string;
  startsAtMs: number;
  createdAtMs: number;
}

export interface MatchmakingEntry {
  userId: string;
  username: string;
  status: 'searching' | 'matched' | 'cancelled';
  roomCode: string;
  updatedAtMs: number;
}

