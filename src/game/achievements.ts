import type { AchievementDef, PlayerProfileData, RankTitle } from './types';

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_triad',
    title: 'First Triad',
    description: 'Score your very first ABC or CBA line in a match.',
    category: 'Play',
  },
  {
    id: 'first_victory',
    title: 'First Victory',
    description: 'Win a full 100-box match against any rival.',
    category: 'Play',
  },
  {
    id: 'double_strike',
    title: 'Double Crossing',
    description: 'Score 2 or more triads with a single letter placement.',
    category: 'Play',
  },
  {
    id: 'triple_crown',
    title: 'Three-Axis Strike',
    description: 'Complete 3 or more triads with a single letter placement.',
    category: 'Mastery',
  },
  {
    id: 'club_victor',
    title: 'Club Victor',
    description: 'Defeat the Club rival in a 100-box match.',
    category: 'Play',
  },
  {
    id: 'master_slayer',
    title: 'Master Defeated',
    description: 'Defeat the Master rival in a full match.',
    category: 'Mastery',
  },
  {
    id: 'foundation_grad',
    title: 'Foundation Graduate',
    description: 'Complete all 3 Foundation Academy lessons.',
    category: 'Academy',
  },
  {
    id: 'tactics_grad',
    title: 'Tactical Mind',
    description: 'Complete all 3 Tactics Academy lessons.',
    category: 'Academy',
  },
  {
    id: 'strategy_grad',
    title: 'Strategic Thinker',
    description: 'Complete all 3 Strategy Academy lessons.',
    category: 'Academy',
  },
  {
    id: 'master_grad',
    title: 'Academy Master',
    description: 'Solve all 12 lessons across every Academy tier.',
    category: 'Mastery',
  },
  {
    id: 'clean_match',
    title: 'Disciplined Hand',
    description: 'Finish a match with zero blunders flagged by the Teacher.',
    category: 'Mastery',
  },
  {
    id: 'star_collector',
    title: 'High Distinction',
    description: 'Earn 30 or more stars across the Academy curriculum.',
    category: 'Academy',
  },
];

export function computeRankTitle(xp: number, lessonsCompleted: number): RankTitle {
  if (lessonsCompleted >= 12 && xp >= 1200) return 'Master';
  if (lessonsCompleted >= 9 || xp >= 900) return 'Academy Scholar';
  if (lessonsCompleted >= 6 || xp >= 600) return 'Strategist';
  if (lessonsCompleted >= 3 || xp >= 320) return 'Tactician';
  if (xp >= 120) return 'Apprentice';
  return 'Novice';
}

export function computeNewAchievements(
  profile: PlayerProfileData,
  context?: {
    lastMatchOutcome?: 'win' | 'loss' | 'draw';
    lastMatchDifficulty?: 'gentle' | 'club' | 'master';
    lastMatchBlunders?: number;
    lastMatchCombo?: number;
    lastMatchTriads?: number;
  }
): string[] {
  const unlocked = new Set(profile.achievements);
  const done = new Set(profile.lessonsCompleted);

  if (profile.totalTriads >= 1 || (context?.lastMatchTriads ?? 0) >= 1) {
    unlocked.add('first_triad');
  }
  if (profile.matchesWon >= 1 || context?.lastMatchOutcome === 'win') {
    unlocked.add('first_victory');
  }
  if (profile.bestCombo >= 2 || (context?.lastMatchCombo ?? 0) >= 2) {
    unlocked.add('double_strike');
  }
  if (profile.bestCombo >= 3 || (context?.lastMatchCombo ?? 0) >= 3) {
    unlocked.add('triple_crown');
  }
  if (context?.lastMatchOutcome === 'win' && context.lastMatchDifficulty === 'club') {
    unlocked.add('club_victor');
  }
  if (context?.lastMatchOutcome === 'win' && context.lastMatchDifficulty === 'master') {
    unlocked.add('master_slayer');
  }
  if (context?.lastMatchOutcome && context.lastMatchBlunders === 0) {
    unlocked.add('clean_match');
  }

  if (['foundation-1', 'foundation-2', 'foundation-3'].every((id) => done.has(id))) {
    unlocked.add('foundation_grad');
  }
  if (['tactics-1', 'tactics-2', 'tactics-3'].every((id) => done.has(id))) {
    unlocked.add('tactics_grad');
  }
  if (['strategy-1', 'strategy-2', 'strategy-3'].every((id) => done.has(id))) {
    unlocked.add('strategy_grad');
  }
  if (done.size >= 12) {
    unlocked.add('master_grad');
  }
  if (profile.starsTotal >= 30) {
    unlocked.add('star_collector');
  }

  return Array.from(unlocked).slice(0, 24);
}
