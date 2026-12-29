import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Bell, Bot, RotateCcw, Settings, UserPlus, Volume2, VolumeX } from 'lucide-react';
import { AcademyView } from './components/AcademyView';
import { Board100 } from './components/Board100';
import { DailyChallengeView } from './components/DailyChallengeView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MatchModal } from './components/MatchModal';
import { NotificationsView } from './components/NotificationsView';
import { ProfileView } from './components/ProfileView';
import { RobotGameView } from './components/RobotGameView';
import { RoomsView } from './components/RoomsView';
import { SettingsView } from './components/SettingsView';
import { SocialView } from './components/SocialView';
import { StandingsView } from './components/StandingsView';
import { TeacherPanel } from './components/TeacherPanel';
import { TournamentsView } from './components/TournamentsView';
import { UsernameModal } from './components/UsernameModal';
import { computeNewAchievements, computeRankTitle } from './game/achievements';
import { gameAudio } from './game/audio';
import {
  buildTriadsFromPlacement,
  countSafeSquares,
  createEmptyBoard,
  indexToRC,
  pickRivalMove,
  TOTAL_CELLS,
} from './game/engine';
import { analyzeMove, buildLiveHint } from './game/teacher';
import type {
  BoardLineOverlay,
  BoardOverlay,
  CellValue,
  Difficulty,
  GameScreen,
  HintData,
  LeaderboardRow,
  Letter,
  MatchSummaryRecord,
  MoveRecord,
  NotificationItem,
  NotificationPreferences,
  PlayerProfileData,
  PlayerSide,
  RuleMode,
  Triad,
} from './game/types';
import { auth, googleProvider, testConnection } from './services/firebase';
import {
  createActiveMatch,
  fetchLeaderboard,
  fetchPlayerMatches,
  fetchPlayerProfile,
  loadLocalGuestProfile,
  loadLocalMatches,
  recordCompletedMatch,
  saveLocalGuestProfile,
  saveLocalMatch,
  syncProfileStats,
  verifyAndSaveSoloMatch,
} from './services/profileService';
import {
  deleteNotification,
  fetchFriendships,
  loadNotificationPrefs,
  markNotificationRead,
  saveNotificationPrefs,
  subscribeToNotifications,
  updatePresence,
} from './services/socialService';
import { toSafePlayerError } from './utils/safeError';

const HERO_IMG = '/src/assets/images/hero_board_table_1798522112395.jpg';

function GameApp() {
  // Navigation & Auth State
  const [screen, setScreen] = useState<GameScreen>('TITLE');
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PlayerProfileData>(() => loadLocalGuestProfile());
  const [showUsernameModal, setShowUsernameModal] = useState(false);
  const [matches, setMatches] = useState<MatchSummaryRecord[]>(() => loadLocalMatches());
  const [standings, setStandings] = useState<LeaderboardRow[]>([]);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Social, Notifications & Invite Deep-Link State
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(() =>
    loadNotificationPrefs()
  );
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(null);
  const [socialInitialTab, setSocialInitialTab] = useState<'friends' | 'invites' | 'blocked'>(
    'friends'
  );
  const [friendIds, setFriendIds] = useState<string[]>([]);

  // Match Settings & Core 100-Box Board State (One turn = one letter; points never grant extra moves)
  const [difficulty, setDifficulty] = useState<Difficulty>('club');
  const ruleMode: RuleMode = 'alternating';
  const [muted, setMuted] = useState(false);
  const [selectedLetter, setSelectedLetter] = useState<Letter>('A');

  const [board, setBoard] = useState<CellValue[]>(() => createEmptyBoard());
  const [triads, setTriads] = useState<Triad[]>([]);
  const [turn, setTurn] = useState<PlayerSide>('player');
  const [rivalThinking, setRivalThinking] = useState(false);
  const [moveHistory, setMoveHistory] = useState<MoveRecord[]>([]);
  const [matchFinished, setMatchFinished] = useState(false);
  const [showMatchModal, setShowMatchModal] = useState(false);
  const [lastMatchDelta, setLastMatchDelta] = useState({ rating: 0, xp: 0 });
  const [matchSaveNotice, setMatchSaveNotice] = useState<string | null>(null);
  const [bestComboInMatch, setBestComboInMatch] = useState(0);
  const [scorePop, setScorePop] = useState<{
    index: number;
    points: number;
    key: number;
  } | null>(null);

  // Live Teacher & Review State
  const [hintTierUsed, setHintTierUsed] = useState<0 | 1 | 2 | 3>(0);
  const [activeHint, setActiveHint] = useState<HintData | null>(null);
  const [showOverlayOnBoard, setShowOverlayOnBoard] = useState(true);
  const [selectedReviewMove, setSelectedReviewMove] = useState<number | null>(null);

  const rivalTimerRef = useRef<number | null>(null);
  const matchRecordedRef = useRef(false);
  const activeMatchIdRef = useRef<string | null>(null);

  // Computed scores directly from scored triads (single source of truth!)
  const playerScore = useMemo(
    () => triads.filter((t) => t.owner === 'player').length,
    [triads]
  );
  const rivalScore = useMemo(
    () => triads.filter((t) => t.owner === 'rival').length,
    [triads]
  );
  const triadKeys = useMemo(() => new Set(triads.map((t) => t.id)), [triads]);
  const movesMade = moveHistory.length;
  const lastMoveIndex =
    moveHistory.length > 0 ? moveHistory[moveHistory.length - 1].index : null;
  const safeSquaresLeft = useMemo(
    () => (movesMade >= 40 ? countSafeSquares(board, triadKeys) : null),
    [board, triadKeys, movesMade]
  );

  // Parse ?invite=CODE deep link on mount (auth is strictly enforced inside RoomsView)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawInvite = params.get('invite');
    if (rawInvite) {
      const code = rawInvite.trim().toUpperCase();
      if (/^[A-Z0-9]{6}$/.test(code)) {
        setPendingInviteCode(code);
        setScreen('ROOMS');
      }
      params.delete('invite');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  // Initialize Firebase connection check & Auth listener
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        try {
          const existing = await fetchPlayerProfile(user.uid);
          if (existing) {
            setProfile(existing);
            setShowUsernameModal(false);
            const [loadedMatches, friendships] = await Promise.all([
              fetchPlayerMatches(user.uid),
              fetchFriendships(user.uid).catch(() => []),
            ]);
            setMatches(loadedMatches);
            setFriendIds(
              friendships
                .filter((f) => f.status === 'accepted')
                .map((f) => (f.userA === user.uid ? f.userB : f.userA))
            );
            void updatePresence(existing.username, true);
          } else {
            // Authenticated user hasn't claimed their permanent username yet
            setShowUsernameModal(true);
          }
        } catch (err) {
          console.error('Failed loading profile:', err);
        }
      } else {
        setProfile(loadLocalGuestProfile());
        setMatches(loadLocalMatches());
        setNotifications([]);
        setFriendIds([]);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to real-time in-app notifications while signed in
  useEffect(() => {
    if (!firebaseUser || profile.isLocalGuest) {
      setNotifications([]);
      return;
    }
    const unsub = subscribeToNotifications(firebaseUser.uid, (items) => {
      setNotifications(items);
    });
    return () => unsub();
  }, [firebaseUser, profile.isLocalGuest]);

  const visibleNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (n.category === 'friend_request' || n.category === 'friend_accepted') {
        return notifPrefs.friendRequests;
      }
      if (n.category === 'game_invite' || n.category === 'invite_accepted') {
        return notifPrefs.gameInvites;
      }
      if (n.category === 'tournament') {
        return notifPrefs.tournaments;
      }
      return notifPrefs.matchUpdates;
    });
  }, [notifications, notifPrefs]);

  const unreadNotifCount = useMemo(
    () => visibleNotifications.filter((n) => !n.read).length,
    [visibleNotifications]
  );

  // Load standings when opening Standings screen
  const loadStandings = useCallback(async () => {
    if (!auth.currentUser) return;
    setStandingsLoading(true);
    try {
      const [rows, friendships] = await Promise.all([
        fetchLeaderboard(),
        fetchFriendships(auth.currentUser.uid).catch(() => []),
      ]);
      setStandings(rows);
      setFriendIds(
        friendships
          .filter((f) => f.status === 'accepted')
          .map((f) => (f.userA === auth.currentUser?.uid ? f.userB : f.userA))
      );
    } catch (err) {
      console.error('Standings fetch failed:', err);
    } finally {
      setStandingsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (screen === 'STANDINGS' && firebaseUser) {
      void loadStandings();
    }
  }, [screen, firebaseUser, loadStandings]);

  // Clear pending rival timer on unmount
  useEffect(() => {
    return () => {
      if (rivalTimerRef.current !== null) {
        window.clearTimeout(rivalTimerRef.current);
      }
    };
  }, []);

  const startNewMatch = useCallback(() => {
    if (rivalTimerRef.current !== null) {
      window.clearTimeout(rivalTimerRef.current);
      rivalTimerRef.current = null;
    }
    setBoard(createEmptyBoard());
    setTriads([]);
    setTurn('player');
    setRivalThinking(false);
    setMoveHistory([]);
    setMatchFinished(false);
    setShowMatchModal(false);
    setMatchSaveNotice(null);
    setHintTierUsed(0);
    setActiveHint(null);
    setSelectedReviewMove(null);
    setShowOverlayOnBoard(true);
    setBestComboInMatch(0);
    setScorePop(null);
    matchRecordedRef.current = false;
    activeMatchIdRef.current = null;
    setScreen('PLAYING');

    // Automatically record an active match document in Firestore when signed in
    if (!profile.isLocalGuest && auth.currentUser) {
      void createActiveMatch(profile, difficulty)
        .then((id) => {
          activeMatchIdRef.current = id;
        })
        .catch((err) => {
          console.error('Could not create active match record:', err);
        });
    }
  }, [difficulty, profile]);

  // Keyboard shortcuts: A/B/C choose letter, H asks for hint, Enter/Space starts on Title
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (screen === 'TITLE' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        startNewMatch();
        return;
      }

      if (screen === 'PLAYING' || screen === 'ACADEMY') {
        const lower = e.key.toLowerCase();
        if (lower === 'a') setSelectedLetter('A');
        if (lower === 'b') setSelectedLetter('B');
        if (lower === 'c') setSelectedLetter('C');
        if (lower === 'h' && screen === 'PLAYING' && turn === 'player' && !matchFinished) {
          setHintTierUsed((prev) => {
            const nextTier = Math.min(3, prev + 1) as 1 | 2 | 3;
            setActiveHint(buildLiveHint(board, triadKeys, nextTier));
            return nextTier;
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, startNewMatch, turn, matchFinished, board, triadKeys]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    gameAudio.setMuted(next);
  };

  const handleSignIn = async () => {
    setAuthNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      setAuthNotice('Sign-in was cancelled or blocked. You can keep playing locally.');
    }
  };

  const handleSignOut = async () => {
    try {
      if (!profile.isLocalGuest && profile.username) {
        await updatePresence(profile.username, false);
      }
      await signOut(auth);
      setScreen('TITLE');
    } catch {
      // ignore
    }
  };

  // Persist completed match stats once
  const finalizeMatch = useCallback(
    async (finalHistory: MoveRecord[], finalTriads: Triad[], finalBestCombo: number) => {
      if (matchRecordedRef.current) return;
      matchRecordedRef.current = true;

      const pScore = finalTriads.filter((t) => t.owner === 'player').length;
      const rScore = finalTriads.filter((t) => t.owner === 'rival').length;
      const outcome: 'win' | 'loss' | 'draw' =
        pScore > rScore ? 'win' : pScore < rScore ? 'loss' : 'draw';

      const playerMoves = finalHistory.filter((m) => m.side === 'player' && m.analysis);
      const bestMoves = playerMoves.filter(
        (m) => m.analysis?.grade === 'Brilliant' || m.analysis?.grade === 'Best'
      ).length;
      const inaccuracies = playerMoves.filter(
        (m) => m.analysis?.grade === 'Inaccuracy'
      ).length;
      const mistakes = playerMoves.filter((m) => m.analysis?.grade === 'Mistake').length;
      const blunders = playerMoves.filter((m) => m.analysis?.grade === 'Blunder').length;

      const diffMult = difficulty === 'master' ? 1.5 : difficulty === 'club' ? 1.15 : 0.85;
      const ratingDelta =
        outcome === 'win'
          ? Math.round(24 * diffMult)
          : outcome === 'draw'
            ? Math.round(4 * diffMult)
            : -Math.round(14 / diffMult);
      const xpEarned = Math.round(
        (outcome === 'win' ? 120 : outcome === 'draw' ? 75 : 45) * diffMult +
          pScore * 2
      );

      setLastMatchDelta({ rating: ratingDelta, xp: xpEarned });
      setMatchFinished(true);
      setShowMatchModal(true);
      if (outcome === 'win') {
        gameAudio.playVictory();
      }

      const nextProfile: PlayerProfileData = {
        ...profile,
        xp: profile.xp + xpEarned,
        rating: Math.max(400, profile.rating + ratingDelta),
        matchesPlayed: profile.matchesPlayed + 1,
        matchesWon: profile.matchesWon + (outcome === 'win' ? 1 : 0),
        bestScore: Math.max(profile.bestScore, pScore),
        bestCombo: Math.max(profile.bestCombo, finalBestCombo),
        totalTriads: profile.totalTriads + pScore,
        bestMoveCount: profile.bestMoveCount + bestMoves,
        mistakeCount: profile.mistakeCount + mistakes,
        blunderCount: profile.blunderCount + blunders,
      };
      nextProfile.rankTitle = computeRankTitle(
        nextProfile.xp,
        nextProfile.lessonsCompleted.length
      );
      nextProfile.achievements = computeNewAchievements(nextProfile, {
        lastMatchOutcome: outcome,
        lastMatchDifficulty: difficulty,
        lastMatchBlunders: blunders,
        lastMatchCombo: finalBestCombo,
        lastMatchTriads: pScore,
      });

      if (profile.isLocalGuest || !auth.currentUser) {
        setProfile(nextProfile);
        saveLocalGuestProfile(nextProfile);
        const saved = await recordCompletedMatch(nextProfile, {
          matchId: activeMatchIdRef.current,
          difficulty,
          ruleMode,
          playerScore: pScore,
          rivalScore: rScore,
          outcome,
          bestCombo: finalBestCombo,
          bestMoves,
          inaccuracies,
          mistakes,
          blunders,
          totalMoves: finalHistory.length,
        });
        setMatches((prev) => [saved, ...prev].slice(0, 25));
      } else {
        try {
          const verified = await verifyAndSaveSoloMatch(profile, {
            matchId: activeMatchIdRef.current || `m_${Date.now()}`,
            difficulty,
            moves: finalHistory.map((m) => ({
              side: m.side,
              index: m.index,
              letter: m.letter,
            })),
            bestMoves,
            inaccuracies,
            mistakes,
            blunders,
          });
          setProfile(verified.profile);
          setMatches((prev) => [verified.summary, ...prev].slice(0, 25));
        } catch (err) {
          // Do not fall back to unverified client XP, rating, or leaderboard writes.
          // Preserve a local-only match recap so the player keeps their completed game record.
          const localSummary = {
            id: activeMatchIdRef.current || `m_${Date.now()}`,
            ownerId: profile.ownerId,
            status: 'completed' as const,
            difficulty,
            ruleMode: 'alternating' as const,
            playerScore: pScore,
            rivalScore: rScore,
            outcome,
            bestCombo: finalBestCombo,
            bestMoves,
            inaccuracies,
            mistakes,
            blunders,
            totalMoves: finalHistory.length,
            createdAtLabel: new Date().toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            }),
          };
          saveLocalMatch(localSummary);
          setMatches((prev) => [localSummary, ...prev].slice(0, 25));
          const message = toSafePlayerError(
            err,
            'Server verification is unavailable right now.',
            'social'
          );
          setMatchSaveNotice(
            `Cloud-ranked solo verification is unavailable on Starter Tier. No ranked XP, rating, or leaderboard rewards were awarded; your completed game was saved in local history only. (${message})`
          );
          console.error('Server solo-match verification unavailable:', err);
        }
      }
    },
    [difficulty, profile]
  );

  // Execute a move for either side using the exact core engine
  const executeMove = useCallback(
    (
      side: PlayerSide,
      index: number,
      letter: Letter,
      currentBoard: CellValue[],
      currentTriads: Triad[],
      currentHistory: MoveRecord[],
      currentBestCombo: number
    ) => {
      if (currentBoard[index] !== null) return;
      const moveNumber = currentHistory.length + 1;
      const currentKeys = new Set(currentTriads.map((t) => t.id));
      const { row, col } = indexToRC(index);

      // Compute Teacher analysis strictly BEFORE mutating board for player moves
      const analysis =
        side === 'player'
          ? analyzeMove(
              currentBoard,
              currentKeys,
              index,
              letter,
              side,
              moveNumber
            )
          : null;

      const formed = buildTriadsFromPlacement(
        currentBoard,
        index,
        letter,
        side,
        moveNumber,
        currentKeys
      );
      const nextBoard = currentBoard.slice();
      nextBoard[index] = letter;
      const nextTriads = formed.length > 0 ? [...currentTriads, ...formed] : currentTriads;
      const keptTurn = false;
      const nextBestCombo =
        side === 'player'
          ? Math.max(currentBestCombo, formed.length)
          : currentBestCombo;

      // Audio & tactile score feedback
      if (formed.length > 0) {
        gameAudio.playScore(formed.length);
        setScorePop({ index, points: formed.length, key: Date.now() });
      } else {
        gameAudio.playPlace(letter, side === 'rival');
        if (analysis?.grade === 'Blunder' || analysis?.grade === 'Mistake') {
          gameAudio.playMistake();
        }
      }

      const record: MoveRecord = {
        moveNumber,
        side,
        index,
        row,
        col,
        letter,
        pointsScored: formed.length,
        triadsFormed: formed,
        keptTurn,
        analysis,
      };
      const nextHistory = [...currentHistory, record];

      setBoard(nextBoard);
      setTriads(nextTriads);
      setMoveHistory(nextHistory);
      setBestComboInMatch(nextBestCombo);
      setActiveHint(null);
      setHintTierUsed(0);
      setSelectedReviewMove(null);

      // End-of-game check (all 100 boxes filled)
      if (nextHistory.length >= TOTAL_CELLS) {
        setRivalThinking(false);
        void finalizeMatch(nextHistory, nextTriads, nextBestCombo);
        return;
      }

      const nextTurn: PlayerSide = side === 'player' ? 'rival' : 'player';
      setTurn(nextTurn);

      // Schedule Rival turn cleanly if it's Rival's turn
      if (nextTurn === 'rival') {
        setRivalThinking(true);
        rivalTimerRef.current = window.setTimeout(() => {
          rivalTimerRef.current = null;
          const nextKeys = new Set(nextTriads.map((t) => t.id));
          const choice = pickRivalMove(
            nextBoard,
            nextKeys,
            difficulty
          );
          if (!choice) {
            setRivalThinking(false);
            return;
          }
          executeMove(
            'rival',
            choice.index,
            choice.letter,
            nextBoard,
            nextTriads,
            nextHistory,
            nextBestCombo
          );
        }, 520);
      } else {
        setRivalThinking(false);
      }
    },
    [difficulty, finalizeMatch]
  );

  const handleBoardCellClick = (index: number) => {
    if (
      matchFinished ||
      turn !== 'player' ||
      rivalThinking ||
      selectedReviewMove !== null ||
      board[index] !== null
    ) {
      return;
    }
    executeMove('player', index, selectedLetter, board, triads, moveHistory, bestComboInMatch);
  };

  const handleRequestHint = () => {
    if (turn !== 'player' || matchFinished || selectedReviewMove !== null) return;
    const nextTier = Math.min(3, hintTierUsed + 1) as 1 | 2 | 3;
    setHintTierUsed(nextTier);
    setActiveHint(buildLiveHint(board, triadKeys, nextTier));
  };

  // Academy lesson completion callback
  const handleCompleteLesson = async (
    lessonId: string,
    starsEarned: number,
    xpReward: number
  ) => {
    const prevStars = profile.lessonStars[lessonId] ?? 0;
    const alreadyDone = profile.lessonsCompleted.includes(lessonId);
    const nextLessons = alreadyDone
      ? profile.lessonsCompleted
      : [...profile.lessonsCompleted, lessonId];
    const nextLessonStars = {
      ...profile.lessonStars,
      [lessonId]: Math.max(prevStars, starsEarned),
    };
    const nextStarsTotal = Object.values(nextLessonStars).reduce((a, b) => a + b, 0);
    const xpGain = alreadyDone ? Math.max(0, (starsEarned - prevStars) * 15) : xpReward;

    const updated: PlayerProfileData = {
      ...profile,
      xp: profile.xp + xpGain,
      lessonsCompleted: nextLessons,
      lessonStars: nextLessonStars,
      starsTotal: nextStarsTotal,
    };
    updated.rankTitle = computeRankTitle(updated.xp, updated.lessonsCompleted.length);
    updated.achievements = computeNewAchievements(updated);

    setProfile(updated);
    try {
      await syncProfileStats(updated);
    } catch (err) {
      console.error('Failed syncing lesson progress:', err);
      saveLocalGuestProfile(updated);
    }
  };

  // Determine active board display (live vs. inspecting past move)
  const latestPlayerMove = useMemo(() => {
    for (let i = moveHistory.length - 1; i >= 0; i--) {
      if (moveHistory[i].side === 'player' && moveHistory[i].analysis) {
        return moveHistory[i];
      }
    }
    return null;
  }, [moveHistory]);

  const inspectedMove = useMemo(() => {
    if (selectedReviewMove === null) return null;
    return moveHistory.find((m) => m.moveNumber === selectedReviewMove) ?? null;
  }, [selectedReviewMove, moveHistory]);

  const displayedAnalysis = inspectedMove?.analysis ?? latestPlayerMove?.analysis ?? null;

  const displayedBoard = useMemo(() => {
    if (!inspectedMove || !inspectedMove.analysis) return board;
    const snap = inspectedMove.analysis.boardSnapshotBefore.slice();
    snap[inspectedMove.index] = inspectedMove.letter;
    return snap;
  }, [board, inspectedMove]);

  const displayedTriads = useMemo(() => {
    if (!inspectedMove) return triads;
    return triads.filter((t) => t.moveNumber <= inspectedMove.moveNumber);
  }, [triads, inspectedMove]);

  // Compute crisp SVG & cell overlays for hints or Teacher diagrams
  const { boardOverlays, lineOverlays } = useMemo(() => {
    const cells: BoardOverlay[] = [];
    const lines: BoardLineOverlay[] = [];

    if (activeHint && !inspectedMove) {
      if (activeHint.highlightIndex !== null) {
        cells.push({
          kind: 'hint',
          index: activeHint.highlightIndex,
          letter: activeHint.highlightLetter ?? undefined,
          label: activeHint.tier === 3 ? 'Best' : undefined,
        });
      }
      for (const tr of activeHint.previewTriads) {
        lines.push({ cells: tr.cells, kind: 'hint' });
      }
      return { boardOverlays: cells, lineOverlays: lines };
    }

    if (displayedAnalysis && showOverlayOnBoard) {
      const shouldAnnotate =
        displayedAnalysis.grade === 'Blunder' ||
        displayedAnalysis.grade === 'Mistake' ||
        displayedAnalysis.grade === 'Inaccuracy' ||
        Boolean(inspectedMove);

      if (shouldAnnotate) {
        if (
          displayedAnalysis.actualMove.giftsCreated.length > 0 ||
          displayedAnalysis.missedWin !== null
        ) {
          cells.push({
            kind: 'mistake',
            index: displayedAnalysis.actualMove.index,
          });
        }
        const topGift = displayedAnalysis.actualMove.giftsCreated[0];
        if (topGift) {
          cells.push({
            kind: 'gift',
            index: topGift.targetIndex,
            letter: topGift.replyLetter,
            label: `+${topGift.points}`,
          });
          for (const t of topGift.triads) {
            lines.push({ cells: t.cells, kind: 'mistake-gift' });
          }
        }
        if (displayedAnalysis.missedWin) {
          const mw = displayedAnalysis.missedWin;
          cells.push({
            kind: 'best',
            index: mw.index,
            letter: mw.letter,
            label: `+${mw.immediatePts}`,
          });
          for (const t of mw.immediateTriads) {
            lines.push({ cells: t.cells, kind: 'missed-best' });
          }
        }
      }
    }

    return { boardOverlays: cells, lineOverlays: lines };
  }, [activeHint, displayedAnalysis, inspectedMove, showOverlayOnBoard]);

  // ---- TITLE SCREEN (Full-viewport key art Game Shell) ----
  if (screen === 'TITLE') {
    return (
      <div className="relative min-h-screen w-full overflow-hidden bg-[#132A2E] text-[#FAF8F3] flex items-center">
        {/* Atmospheric key-art backdrop */}
        {!heroImgFailed ? (
          <img
            src={HERO_IMG}
            alt="Wooden 10x10 ABC 100 game board resting on deep petrol-teal felt"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0D1E21] via-[#132A2E] to-[#1C3C42]" />
        )}

        {/* Measured directional scrim for crisp WCAG AA contrast over left negative space */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#0B191C]/95 via-[#0B191C]/78 to-[#0B191C]/20"
        />

        {/* Quiet corner audio + sign-in actions */}
        <div className="absolute top-5 right-5 z-20 flex items-center gap-3">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="p-2.5 rounded-lg bg-[#0D1E21]/70 border border-[#FAF8F3]/15 text-[#FAF8F3] hover:bg-[#0D1E21] transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() =>
              firebaseUser && !profile.isLocalGuest
                ? setScreen('PROFILE')
                : void handleSignIn()
            }
            className="px-4 py-2 rounded-lg bg-[#0D1E21]/75 border border-[#FAF8F3]/20 text-xs font-semibold text-[#FAF8F3] hover:bg-[#0D1E21] transition-colors cursor-pointer whitespace-nowrap"
          >
            {firebaseUser && !profile.isLocalGuest ? profile.username : 'Sign In'}
          </button>
        </div>

        {/* Left-anchored editorial Title Lockup */}
        <main className="relative z-10 w-full max-w-7xl mx-auto px-6 sm:px-10 py-14">
          <div className="max-w-xl">
            {/* Bespoke inline SVG title emblem */}
            <svg
              width="124"
              height="38"
              viewBox="0 0 124 38"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="mb-4"
            >
              <rect x="1" y="1" width="34" height="34" rx="5" fill="#FAF8F3" stroke="#C69C4E" strokeWidth="1.5" />
              <text x="18" y="25" textAnchor="middle" fill="#1D4ED8" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="700" fontSize="20">A</text>
              <rect x="44" y="1" width="34" height="34" rx="5" fill="#FAF8F3" stroke="#C69C4E" strokeWidth="1.5" />
              <text x="61" y="25" textAnchor="middle" fill="#047857" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="700" fontSize="20">B</text>
              <rect x="87" y="1" width="34" height="34" rx="5" fill="#FAF8F3" stroke="#C69C4E" strokeWidth="1.5" />
              <text x="104" y="25" textAnchor="middle" fill="#B45309" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="700" fontSize="20">C</text>
            </svg>

            <h1
              className="font-display text-5xl sm:text-6xl font-semibold tracking-tight leading-[1.05] text-[#FAF8F3]"
              style={{ textWrap: 'balance' }}
            >
              ABC 100 Academy
            </h1>

            <p className="mt-4 text-base sm:text-lg text-[#D8CFC0] leading-relaxed max-w-md">
              The classic 100-box three-letter game. Place A, B, or C to complete ABC or
              CBA lines — learn from a real board-reading teacher and rise through four
              progressive tiers.
            </p>

            {/* Compact difficulty selector + core rule note */}
            <div className="mt-7 flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1E21]/80 border border-[#FAF8F3]/15">
                {(['gentle', 'club', 'master'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setDifficulty(tier)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors cursor-pointer whitespace-nowrap ${
                      difficulty === tier
                        ? 'bg-[#FAF8F3] text-[#132A2E]'
                        : 'text-[#D8CFC0] hover:text-[#FAF8F3]'
                    }`}
                  >
                    {tier}
                  </button>
                ))}
              </div>
              <span className="text-xs text-[#D8CFC0]/90">
                One turn = one letter · Points are rewards only
              </span>
            </div>

            {/* Primary & Secondary CTAs */}
            <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
              <button
                type="button"
                onClick={startNewMatch}
                className="px-6 py-3.5 rounded-lg bg-[#FAF8F3] text-[#132A2E] text-sm font-bold hover:bg-[#EDE6D6] transition-colors shadow-lg cursor-pointer whitespace-nowrap"
              >
                Start Match
              </button>
              <button
                type="button"
                onClick={() => setScreen('ACADEMY')}
                className="px-6 py-3.5 rounded-lg bg-[#1C3C42]/90 border border-[#FAF8F3]/25 text-[#FAF8F3] text-sm font-semibold hover:bg-[#244E56] transition-colors cursor-pointer whitespace-nowrap"
              >
                Open Academy
              </button>
              <button
                type="button"
                onClick={() => {
                  setSocialInitialTab('friends');
                  setScreen('SOCIAL');
                }}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-lg bg-[#C69C4E] text-[#0D1E21] text-sm font-bold hover:bg-[#D5AE64] transition-colors shadow-lg cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                Invite a Friend
              </button>
              <button
                type="button"
                onClick={() => setScreen('ROBOT')}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-lg bg-[#0D1E21]/90 border border-[#C69C4E]/60 text-[#FAF8F3] text-sm font-bold hover:bg-[#163136] hover:border-[#C69C4E] transition-colors shadow-lg cursor-pointer whitespace-nowrap"
              >
                <Bot className="w-4 h-4 shrink-0 text-[#E8C87A]" />
                Play with Robot
              </button>
            </div>

            {authNotice && (
              <p className="mt-3 text-xs text-[#FCD34D]">{authNotice}</p>
            )}

            <p className="mt-7 text-xs text-[#D8CFC0]/80 tracking-wide">
              100-box board · A, B, C keys switch letter · H for hint · Enter to play
            </p>
          </div>
        </main>

        <UsernameModal
          open={showUsernameModal}
          onSuccess={(created) => {
            setProfile(created);
            setShowUsernameModal(false);
          }}
          onCancel={() => setShowUsernameModal(false)}
        />
      </div>
    );
  }

  // ---- ACTIVE GAME & ACADEMY WORKSPACE SHELL ----
  return (
    <div className="min-h-screen bg-[#132A2E] text-[#FAF8F3] flex flex-col">
      {/* Clean single-row 3-zone header on md+, wraps nav cleanly on phones */}
      <header className="border-b border-[#FAF8F3]/12 bg-[#0D1E21]/85">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 md:py-0 md:h-16 flex flex-wrap md:flex-nowrap items-center justify-between gap-x-3 gap-y-2 md:gap-6">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => setScreen('TITLE')}
            className="font-display text-lg sm:text-xl font-semibold text-[#FAF8F3] tracking-tight whitespace-nowrap shrink-0 cursor-pointer hover:text-[#E8C87A] transition-colors order-1"
          >
            ABC 100 Academy
          </button>

          {/* Zone 2: Concise single-line nav links (second row on small phones) */}
          <nav className="order-3 md:order-2 w-full md:w-auto flex items-center gap-4 sm:gap-5 text-sm font-medium overflow-x-auto no-scrollbar pb-0.5 md:pb-0 border-t border-[#FAF8F3]/10 md:border-t-0 pt-1.5 md:pt-0">
            {(
              [
                { id: 'PLAYING', label: 'Play' },
                { id: 'ROOMS', label: 'Rooms' },
                { id: 'SOCIAL', label: 'Social' },
                { id: 'TOURNAMENTS', label: 'Tournaments' },
                { id: 'CHALLENGES', label: 'Challenges' },
                { id: 'ACADEMY', label: 'Academy' },
                { id: 'STANDINGS', label: 'Standings' },
              ] as const
            ).map((item) => {
              const active = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScreen(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#C69C4E] text-[#FAF8F3]'
                      : 'border-transparent text-[#D8CFC0] hover:text-[#FAF8F3]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Alerts, Settings, Sound & Identity action */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0 order-2 md:order-3">
            <button
              type="button"
              onClick={() => setScreen('NOTIFICATIONS')}
              aria-label="Notifications"
              title="Notifications"
              className={`relative p-2 rounded-lg transition-colors cursor-pointer ${
                screen === 'NOTIFICATIONS'
                  ? 'bg-[#FAF8F3]/15 text-[#FAF8F3]'
                  : 'text-[#D8CFC0] hover:text-[#FAF8F3] hover:bg-[#FAF8F3]/10'
              }`}
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && (
                <span
                  aria-label={`${unreadNotifCount} unread`}
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#C69C4E]"
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => setScreen('SETTINGS')}
              aria-label="Settings"
              title="Settings"
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                screen === 'SETTINGS'
                  ? 'bg-[#FAF8F3]/15 text-[#FAF8F3]'
                  : 'text-[#D8CFC0] hover:text-[#FAF8F3] hover:bg-[#FAF8F3]/10'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              title={muted ? 'Unmute sound' : 'Mute sound'}
              className="p-2 rounded-lg text-[#D8CFC0] hover:text-[#FAF8F3] hover:bg-[#FAF8F3]/10 transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() =>
                firebaseUser && !profile.isLocalGuest
                  ? setScreen('PROFILE')
                  : authReady
                    ? void handleSignIn()
                    : undefined
              }
              title={firebaseUser && !profile.isLocalGuest ? 'Open Profile' : 'Sign In'}
              className="px-3.5 py-1.5 rounded-lg bg-[#FAF8F3] text-[#132A2E] text-xs font-bold hover:bg-[#EDE6D6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {firebaseUser && !profile.isLocalGuest ? profile.username : 'Sign In'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1">
        {screen === 'PLAYING' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
              {/* Left Column: Score strip + Letter selector + Live 100-Box Board */}
              <div className="space-y-4">
                {/* Tidy HUD Score & Turn Strip */}
                <div className="max-w-[604px] mx-auto flex flex-wrap items-center justify-between gap-3 bg-[#0D1E21]/65 border border-[#FAF8F3]/12 rounded-xl px-4 py-3">
                  <div className="flex items-center gap-5">
                    <div>
                      <div className="text-[11px] text-[#D8CFC0]/80">You</div>
                      <div className="font-mono text-2xl font-bold tabular-nums text-[#7FB2FF] leading-tight">
                        {playerScore}
                      </div>
                    </div>
                    <div className="h-7 w-px bg-[#FAF8F3]/15" aria-hidden="true" />
                    <div>
                      <div className="text-[11px] text-[#D8CFC0]/80 capitalize">
                        Rival ({difficulty})
                      </div>
                      <div className="font-mono text-2xl font-bold tabular-nums text-[#F4976C] leading-tight">
                        {rivalScore}
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-xs font-semibold text-[#FAF8F3]">
                      {matchFinished
                        ? 'Match complete'
                        : turn === 'player'
                          ? 'Your turn'
                          : 'Rival thinking...'}
                    </div>
                    <div className="font-mono text-[11px] text-[#D8CFC0]/80 tabular-nums mt-0.5">
                      {movesMade}/100 boxes
                      {safeSquaresLeft !== null ? ` · ${safeSquaresLeft} safe sq` : ''}
                    </div>
                  </div>
                </div>

                {/* Live Board */}
                <Board100
                  board={displayedBoard}
                  triads={displayedTriads}
                  selectedLetter={selectedLetter}
                  disabled={
                    matchFinished ||
                    turn !== 'player' ||
                    rivalThinking ||
                    selectedReviewMove !== null
                  }
                  lastMoveIndex={
                    inspectedMove ? inspectedMove.index : lastMoveIndex
                  }
                  overlays={boardOverlays}
                  lineOverlays={lineOverlays}
                  scorePop={inspectedMove ? null : scorePop}
                  onCellClick={handleBoardCellClick}
                />

                {/* Letter Selector & Quick Restart Bar */}
                <div className="max-w-[604px] mx-auto flex flex-wrap items-center justify-between gap-3 bg-[#0D1E21]/65 border border-[#FAF8F3]/12 rounded-xl px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#D8CFC0] mr-1 hidden sm:inline">
                      Letter:
                    </span>
                    {(['A', 'B', 'C'] as const).map((letter) => {
                      const active = selectedLetter === letter;
                      const style =
                        letter === 'A'
                          ? active
                            ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                            : 'bg-[#FAF8F3] text-[#1D4ED8] border-[#D8CFC0]'
                          : letter === 'B'
                            ? active
                              ? 'bg-[#047857] text-white border-[#047857]'
                              : 'bg-[#FAF8F3] text-[#047857] border-[#D8CFC0]'
                            : active
                              ? 'bg-[#B45309] text-white border-[#B45309]'
                              : 'bg-[#FAF8F3] text-[#B45309] border-[#D8CFC0]';
                      return (
                        <button
                          key={letter}
                          type="button"
                          onClick={() => setSelectedLetter(letter)}
                          className={`w-12 h-11 rounded-lg border font-bold text-xl transition-transform duration-150 cursor-pointer ${style} ${
                            active ? 'scale-105 shadow-md' : 'hover:scale-102'
                          }`}
                        >
                          {letter}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Rival difficulty"
                      value={difficulty}
                      onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                      className="px-2.5 py-2 rounded-lg bg-[#1C3C42] border border-[#FAF8F3]/20 text-xs font-medium text-[#FAF8F3] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C69C4E]"
                    >
                      <option value="gentle">Gentle Rival</option>
                      <option value="club">Club Rival</option>
                      <option value="master">Master Rival</option>
                    </select>
                    <button
                      type="button"
                      onClick={startNewMatch}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FAF8F3]/12 border border-[#FAF8F3]/20 text-xs font-semibold text-[#FAF8F3] hover:bg-[#FAF8F3]/20 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      New Match
                    </button>
                  </div>
                </div>
              </div>

              {/* Right Column: Live Board-Aware Teacher */}
              <div className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-110px)] flex flex-col">
                <TeacherPanel
                  latestAnalysis={displayedAnalysis}
                  activeHint={activeHint}
                  hintTierUsed={hintTierUsed}
                  showOverlayOnBoard={showOverlayOnBoard}
                  isReviewing={selectedReviewMove !== null}
                  moveHistory={moveHistory}
                  selectedReviewMove={selectedReviewMove}
                  canHint={turn === 'player' && !matchFinished && !rivalThinking}
                  onToggleOverlay={() => setShowOverlayOnBoard((prev) => !prev)}
                  onRequestHint={handleRequestHint}
                  onSelectReviewMove={(num) => {
                    setSelectedReviewMove(num);
                    setShowOverlayOnBoard(true);
                  }}
                  onExitReview={() => setSelectedReviewMove(null)}
                />
              </div>
            </div>
          </div>
        )}

        {screen === 'ROOMS' && (
          <RoomsView
            profile={profile}
            isSignedIn={Boolean(firebaseUser)}
            initialRoomCode={pendingInviteCode}
            onClearInitialRoomCode={() => setPendingInviteCode(null)}
            onOpenSocial={() => {
              setSocialInitialTab('friends');
              setScreen('SOCIAL');
            }}
            onRequestSignIn={() => void handleSignIn()}
          />
        )}

        {screen === 'ROBOT' && (
          <RobotGameView
            playerName={profile.username}
            onGoHome={() => setScreen('TITLE')}
          />
        )}

        {screen === 'SOCIAL' && (
          <SocialView
            profile={profile}
            isSignedIn={Boolean(firebaseUser)}
            initialTab={socialInitialTab}
            onRequestSignIn={() => void handleSignIn()}
            onOpenRoomCode={(code) => {
              setPendingInviteCode(code);
              setScreen('ROOMS');
            }}
          />
        )}

        {screen === 'TOURNAMENTS' && (
          <TournamentsView
            profile={profile}
            isSignedIn={Boolean(firebaseUser)}
            onRequestSignIn={() => void handleSignIn()}
          />
        )}

        {screen === 'CHALLENGES' && <DailyChallengeView />}

        {screen === 'NOTIFICATIONS' && (
          <NotificationsView
            items={visibleNotifications}
            isSignedIn={Boolean(firebaseUser && !profile.isLocalGuest)}
            onRequestSignIn={() => void handleSignIn()}
            onMarkRead={(id) => {
              if (!firebaseUser) return;
              void markNotificationRead(firebaseUser.uid, id).catch(() => undefined);
            }}
            onDelete={(id) => {
              if (!firebaseUser) return;
              void deleteNotification(firebaseUser.uid, id).catch(() => undefined);
            }}
            onOpenInviteRoom={(code) => {
              setPendingInviteCode(code);
              setScreen('ROOMS');
            }}
            onOpenSocial={() => {
              setSocialInitialTab('invites');
              setScreen('SOCIAL');
            }}
          />
        )}

        {screen === 'SETTINGS' && (
          <SettingsView
            muted={muted}
            onToggleMute={toggleMute}
            notifPrefs={notifPrefs}
            onChangeNotifPrefs={(next) => {
              setNotifPrefs(next);
              saveNotificationPrefs(next);
            }}
          />
        )}

        {screen === 'ACADEMY' && (
          <AcademyView
            completedLessons={profile.lessonsCompleted}
            lessonStars={profile.lessonStars}
            onCompleteLesson={handleCompleteLesson}
          />
        )}

        {screen === 'PROFILE' && (
          <ProfileView
            profile={profile}
            matches={matches}
            isSignedIn={Boolean(firebaseUser)}
            onRequestSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
          />
        )}

        {screen === 'STANDINGS' && (
          <StandingsView
            rows={standings}
            currentUserId={profile.ownerId}
            friendIds={friendIds}
            isSignedIn={Boolean(firebaseUser && !profile.isLocalGuest)}
            loading={standingsLoading}
            onRefresh={() => void loadStandings()}
            onRequestSignIn={() => void handleSignIn()}
          />
        )}
      </main>

      {/* Modals */}
      <UsernameModal
        open={showUsernameModal}
        onSuccess={(created) => {
          setProfile(created);
          setShowUsernameModal(false);
        }}
        onCancel={() => setShowUsernameModal(false)}
      />

      <MatchModal
        open={showMatchModal}
        playerScore={playerScore}
        rivalScore={rivalScore}
        bestCombo={bestComboInMatch}
        ratingDelta={lastMatchDelta.rating}
        xpEarned={lastMatchDelta.xp}
        moveHistory={moveHistory}
        saveNotice={matchSaveNotice}
        onReviewMistakes={() => {
          setShowMatchModal(false);
          const firstMistake = moveHistory.find(
            (m) =>
              m.side === 'player' &&
              (m.analysis?.grade === 'Blunder' || m.analysis?.grade === 'Mistake')
          );
          if (firstMistake) {
            setSelectedReviewMove(firstMistake.moveNumber);
            setShowOverlayOnBoard(true);
          }
        }}
        onPlayAgain={startNewMatch}
        onGoAcademy={() => {
          setShowMatchModal(false);
          setScreen('ACADEMY');
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GameApp />
    </ErrorBoundary>
  );
}
