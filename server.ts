import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { FieldValue } from 'firebase-admin/firestore';
import { adminConfigSummary, adminDb, verifyBearerToken } from './src/server/firebaseAdmin.ts';
import {
  ApiHttpError,
  createRateLimiter,
  processAuthoritativeRoomMove,
  processVerifiedSoloMatch,
  type MoveReceiptDoc,
  type ServerRoomDoc,
} from './src/server/gameApi.ts';
import { registerPlatformRoutes } from './src/server/platformRoutes.ts';
import type { PlayerProfileData } from './src/game/types.ts';

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '32kb' }));

// Minimal security headers compatible with AI Studio preview iframe
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const moveRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 });
const soloRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 10 });
const diagnosticsRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 10 });

function sanitizeFirestoreErrorCategory(
  err: unknown
): 'PERMISSION_DENIED' | 'UNAVAILABLE' | 'DEADLINE_EXCEEDED' | 'NOT_FOUND' | 'UNKNOWN_ERROR' {
  const code = (err as { code?: number | string })?.code;
  if (code === 7 || code === 'permission-denied' || code === 'PERMISSION_DENIED') {
    return 'PERMISSION_DENIED';
  }
  if (code === 14 || code === 'unavailable' || code === 'UNAVAILABLE') {
    return 'UNAVAILABLE';
  }
  if (code === 4 || code === 'deadline-exceeded' || code === 'DEADLINE_EXCEEDED') {
    return 'DEADLINE_EXCEEDED';
  }
  if (code === 5 || code === 'not-found' || code === 'NOT_FOUND') {
    return 'NOT_FOUND';
  }
  return 'UNKNOWN_ERROR';
}

function logServerEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, string | number | boolean>
): void {
  // Never log Authorization headers, ID tokens, emails, or credentials
  const entry = JSON.stringify({ ts: new Date().toISOString(), level, event, ...meta });
  if (level === 'error') {
    console.error(entry);
  } else {
    console.log(entry);
  }
}

function sendApiError(res: express.Response, err: unknown, routeName: string): void {
  if (err instanceof ApiHttpError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  const code = (err as { code?: number | string })?.code;
  if (code === 7 || code === 'permission-denied' || code === 'PERMISSION_DENIED') {
    logServerEvent('error', 'firestore_iam_denied', { route: routeName, code: String(code) });
    res.status(503).json({
      error:
        'Server-authoritative database permissions are not configured yet. Please complete the Firebase upgrade and IAM role grant.',
      code: 'SERVER_IAM_NOT_CONFIGURED',
    });
    return;
  }
  logServerEvent('error', 'unhandled_api_error', {
    route: routeName,
    code: String(code ?? 'UNKNOWN'),
  });
  res.status(500).json({
    error: 'Unable to process request right now. Please try again.',
    code: 'INTERNAL_ERROR',
  });
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'abc100-authoritative-api' });
});

app.get('/api/diagnostics/firestore', async (req, res) => {
  if (!diagnosticsRateLimiter(`diag:${req.ip}`)) {
    res.status(429).json({
      ok: false,
      error: 'Too many diagnostic requests. Please wait a minute.',
      code: 'RATE_LIMITED',
    });
    return;
  }

  // Non-destructive read-only probe against a dedicated diagnostic document.
  // Never returns credentials, service account emails, instance metadata, or env vars.
  // Hide projectId/databaseId unless the caller presents a valid verified ID token.
  const includeConfigDetails = Boolean(await verifyBearerToken(req.headers.authorization));
  try {
    await adminDb.collection('_diagnostics').doc('admin_sdk_probe').get();
    res.json({
      ok: true,
      firebaseAdminInitialized: adminConfigSummary.initialized,
      ...(includeConfigDetails
        ? {
            projectId: adminConfigSummary.projectId,
            databaseId: adminConfigSummary.databaseId,
          }
        : {}),
      firestoreStatus: 'connected',
      readTestOk: true,
      errorCategory: null,
    });
  } catch (err) {
    const errorCategory = sanitizeFirestoreErrorCategory(err);
    logServerEvent('warn', 'diagnostics_firestore_failed', { errorCategory });
    res.status(errorCategory === 'PERMISSION_DENIED' ? 503 : 502).json({
      ok: true,
      firebaseAdminInitialized: adminConfigSummary.initialized,
      ...(includeConfigDetails
        ? {
            projectId: adminConfigSummary.projectId,
            databaseId: adminConfigSummary.databaseId,
          }
        : {}),
      firestoreStatus: 'unavailable',
      readTestOk: false,
      errorCategory,
    });
  }
});

registerPlatformRoutes(app, sendApiError);

app.post('/api/rooms/:roomCode/move', async (req, res) => {
  try {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      throw new ApiHttpError(401, 'UNAUTHENTICATED', 'Valid Google Sign-In token required.');
    }
    if (!moveRateLimiter(`${decoded.uid}:${req.ip}`)) {
      throw new ApiHttpError(429, 'RATE_LIMITED', 'Too many move requests. Please slow down.');
    }

    const result = await processAuthoritativeRoomMove({
      roomCodeRaw: req.params.roomCode,
      userId: decoded.uid,
      body: req.body,
      runTx: async (callback) =>
        adminDb.runTransaction(async (tx) => {
          const code = req.params.roomCode.trim().toUpperCase();
          const roomRef = adminDb.collection('rooms').doc(code);

          return callback({
            getRoom: async () => {
              const snap = await tx.get(roomRef);
              if (!snap.exists) return null;
              return snap.data() as ServerRoomDoc;
            },
            getReceipt: async (_code, requestId) => {
              const receiptRef = roomRef.collection('moves').doc(requestId);
              const snap = await tx.get(receiptRef);
              if (!snap.exists) return null;
              return snap.data() as MoveReceiptDoc;
            },
            saveMove: (_code, roomUpdate, receipt) => {
              const receiptRef = roomRef.collection('moves').doc(receipt.requestId);
              tx.update(roomRef, {
                ...roomUpdate,
                updatedAt: FieldValue.serverTimestamp(),
              });
              tx.set(receiptRef, {
                ...receipt,
                createdAt: FieldValue.serverTimestamp(),
              });
            },
          });
        }),
    });

    logServerEvent('info', 'room_move_accepted', {
      roomCode: req.params.roomCode.trim().toUpperCase(),
      moveCount: result.moveCount,
      pointsScored: result.pointsScored,
      replayed: result.replayed,
    });

    res.json(result);
  } catch (err) {
    sendApiError(res, err, 'POST /api/rooms/:roomCode/move');
  }
});

app.post('/api/matches/solo/verify', async (req, res) => {
  try {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      throw new ApiHttpError(401, 'UNAUTHENTICATED', 'Valid Google Sign-In token required.');
    }
    if (!soloRateLimiter(`${decoded.uid}:${req.ip}`)) {
      throw new ApiHttpError(429, 'RATE_LIMITED', 'Too many verification requests.');
    }

    const verified = await processVerifiedSoloMatch({
      userId: decoded.uid,
      body: req.body,
      runTx: async (callback) =>
        adminDb.runTransaction(async (tx) => {
          const playerRef = adminDb.collection('players').doc(decoded.uid);
          const leaderboardRef = adminDb.collection('leaderboard').doc(decoded.uid);

          let existingMatchStatus: 'missing' | 'active' | 'completed' = 'missing';
          return callback({
            getProfile: async () => {
              const snap = await tx.get(playerRef);
              if (!snap.exists) return null;
              const d = snap.data() as Record<string, unknown>;
              return {
                ownerId: String(d.ownerId),
                username: String(d.username),
                usernameKey: String(d.usernameKey),
                rankTitle: d.rankTitle as PlayerProfileData['rankTitle'],
                xp: Number(d.xp ?? 0),
                rating: Number(d.rating ?? 1000),
                matchesPlayed: Number(d.matchesPlayed ?? 0),
                matchesWon: Number(d.matchesWon ?? 0),
                bestScore: Number(d.bestScore ?? 0),
                bestCombo: Number(d.bestCombo ?? 0),
                totalTriads: Number(d.totalTriads ?? 0),
                bestMoveCount: Number(d.bestMoveCount ?? 0),
                mistakeCount: Number(d.mistakeCount ?? 0),
                blunderCount: Number(d.blunderCount ?? 0),
                starsTotal: Number(d.starsTotal ?? 0),
                lessonsCompleted: Array.isArray(d.lessonsCompleted)
                  ? (d.lessonsCompleted as string[])
                  : [],
                lessonStars:
                  d.lessonStars && typeof d.lessonStars === 'object'
                    ? (d.lessonStars as Record<string, number>)
                    : {},
                achievements: Array.isArray(d.achievements)
                  ? (d.achievements as string[])
                  : [],
                isLocalGuest: false,
              };
            },
            getMatchStatus: async (_uid, matchId) => {
              const snap = await tx.get(playerRef.collection('matches').doc(matchId));
              if (!snap.exists) {
                existingMatchStatus = 'missing';
                return 'missing';
              }
              existingMatchStatus =
                snap.data()?.status === 'completed' ? 'completed' : 'active';
              return existingMatchStatus;
            },
            saveVerifiedSoloMatch: (_uid, summary, nextProfile) => {
              const matchRef = playerRef.collection('matches').doc(summary.matchId);
              if (existingMatchStatus === 'active') {
                tx.update(matchRef, {
                  status: 'completed',
                  playerScore: summary.playerScore,
                  rivalScore: summary.rivalScore,
                  outcome: summary.outcome,
                  bestCombo: summary.bestCombo,
                  bestMoves: summary.bestMoves,
                  inaccuracies: summary.inaccuracies,
                  mistakes: summary.mistakes,
                  blunders: summary.blunders,
                  totalMoves: summary.totalMoves,
                  updatedAt: FieldValue.serverTimestamp(),
                });
              } else {
                tx.set(matchRef, {
                  ownerId: decoded.uid,
                  status: 'completed',
                  difficulty: summary.difficulty,
                  ruleMode: 'alternating',
                  playerScore: summary.playerScore,
                  rivalScore: summary.rivalScore,
                  outcome: summary.outcome,
                  bestCombo: summary.bestCombo,
                  bestMoves: summary.bestMoves,
                  inaccuracies: summary.inaccuracies,
                  mistakes: summary.mistakes,
                  blunders: summary.blunders,
                  totalMoves: summary.totalMoves,
                  createdAt: FieldValue.serverTimestamp(),
                  updatedAt: FieldValue.serverTimestamp(),
                });
              }
              tx.update(playerRef, {
                rankTitle: nextProfile.rankTitle,
                xp: nextProfile.xp,
                rating: nextProfile.rating,
                matchesPlayed: nextProfile.matchesPlayed,
                matchesWon: nextProfile.matchesWon,
                bestScore: nextProfile.bestScore,
                bestCombo: nextProfile.bestCombo,
                totalTriads: nextProfile.totalTriads,
                bestMoveCount: nextProfile.bestMoveCount,
                mistakeCount: nextProfile.mistakeCount,
                blunderCount: nextProfile.blunderCount,
                achievements: nextProfile.achievements,
                updatedAt: FieldValue.serverTimestamp(),
              });
              tx.update(leaderboardRef, {
                rating: nextProfile.rating,
                wins: nextProfile.matchesWon,
                matchesPlayed: nextProfile.matchesPlayed,
                lessonsCount: nextProfile.lessonsCompleted.length,
                starsTotal: nextProfile.starsTotal,
                bestScore: nextProfile.bestScore,
                updatedAt: FieldValue.serverTimestamp(),
              });
            },
          });
        }),
    });

    logServerEvent('info', 'solo_match_verified', {
      matchId: verified.summary.matchId,
      outcome: verified.summary.outcome,
      playerScore: verified.summary.playerScore,
      rivalScore: verified.summary.rivalScore,
    });

    res.json(verified);
  } catch (err) {
    sendApiError(res, err, 'POST /api/matches/solo/verify');
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found.', code: 'NOT_FOUND' });
});

async function startServer(): Promise<void> {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    logServerEvent('info', 'server_started', { port: PORT, prod: isProduction });
  });
}

void startServer();
