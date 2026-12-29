import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as FirebaseAppletConfig;
  if (!parsed.projectId || typeof parsed.projectId !== 'string') {
    throw new Error('Missing projectId in firebase-applet-config.json');
  }
  return parsed;
}

const firebaseConfig = loadFirebaseConfig();
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });

const resolvedDatabaseId =
  firebaseConfig.firestoreDatabaseId &&
  firebaseConfig.firestoreDatabaseId !== '(default)'
    ? firebaseConfig.firestoreDatabaseId
    : '(default)';

export const adminDb =
  resolvedDatabaseId !== '(default)'
    ? getFirestore(adminApp, resolvedDatabaseId)
    : getFirestore(adminApp);

export const adminAuth = getAuth(adminApp);

export const adminConfigSummary = {
  projectId: firebaseConfig.projectId,
  databaseId: resolvedDatabaseId,
  initialized: true,
} as const;

export async function verifyBearerToken(
  authorizationHeader: string | undefined
): Promise<DecodedIdToken | null> {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') {
    return null;
  }
  const match = authorizationHeader.match(/^Bearer\s+(\S+)$/);
  if (!match) return null;
  const token = match[1];
  try {
    // Signature & expiration check using public Google certs (no IAM required)
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.uid || decoded.email_verified !== true) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}
