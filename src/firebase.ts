import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = initializeFirestore(
  app,
  {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  },
  firebaseConfig.firestoreDatabaseId
);

export const legacyDefaultDb = getFirestore(app);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * With Firestore persistent local cache enabled, write promises (`setDoc`,
 * `updateDoc`, `deleteDoc`, `batch.commit`) update IndexedDB and local
 * `onSnapshot` listeners immediately, but do NOT resolve until the remote
 * server acknowledges the write.
 *
 * `commitOfflineSafe` prevents the UI from hanging when offline or on a
 * stalled ("lie-fi") network while still surfacing fast online rejections.
 */
export function commitOfflineSafe(
  writePromise: Promise<unknown>,
  operationLabel = 'firestore_write',
  onlineTimeoutMs = 1500
): Promise<void> {
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isOffline) {
    void writePromise.catch((err) => {
      console.error(`[OfflineSync] Deferred ${operationLabel} failed:`, err);
    });
    return Promise.resolve();
  }

  let settled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  return new Promise<void>((resolve, reject) => {
    timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve();
      }
    }, onlineTimeoutMs);

    writePromise.then(
      () => {
        if (timer !== null) clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve();
        }
      },
      (err) => {
        if (timer !== null) clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        } else {
          console.error(`[OfflineSync] Deferred ${operationLabel} failed:`, err);
        }
      }
    );
  });
}

