/**
 * The Firestore calls the service layer makes, each recording what it was doing when it fails (the
 * operation and the document path) before the error goes on unchanged. A thunk passes only the error's
 * message along, so the debug report (`src/lib/errors/errorReport.ts`) finds the call again from here.
 *
 * Same signatures as `@react-native-firebase/firestore`'s; `firestore.ts` imports these instead.
 */
import {
  getDoc as rawGetDoc,
  getDocs as rawGetDocs,
  setDoc as rawSetDoc,
  updateDoc as rawUpdateDoc,
  deleteDoc as rawDeleteDoc,
  runTransaction as rawRunTransaction,
} from '@react-native-firebase/firestore';
import type { FirebaseFirestoreTypes } from '@react-native-firebase/firestore';
import { recordFirestoreFailure } from '@/lib/errors/errorReportStore';
import { readErrorCode, readErrorMessage } from '@/lib/errors/friendlyError';

/** A document's path, or a query's collection path; never throws (it runs inside a catch). */
function pathOf(ref: unknown): string {
  try {
    const withPath = ref as { path?: unknown; _collectionPath?: { relativeName?: unknown } };
    if (typeof withPath?.path === 'string') return withPath.path;
    const collectionPath = withPath?._collectionPath?.relativeName;
    if (typeof collectionPath === 'string') return `${collectionPath} (query)`;
  } catch {
    // Fall through.
  }
  return 'unknown path';
}

function record(operation: string, path: string, error: unknown) {
  recordFirestoreFailure({
    operation,
    path,
    code: readErrorCode(error),
    message: readErrorMessage(error),
    at: Date.now(),
  });
}

async function traced<T>(operation: string, ref: unknown, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    record(operation, pathOf(ref), error);
    throw error;
  }
}

type AnyArgs = unknown[];

export const getDoc = ((ref: unknown, ...rest: AnyArgs) => {
  return traced('get', ref, () => {
    return (rawGetDoc as (...args: AnyArgs) => Promise<unknown>)(ref, ...rest);
  });
}) as typeof rawGetDoc;

export const getDocs = ((ref: unknown, ...rest: AnyArgs) => {
  return traced('query', ref, () => {
    return (rawGetDocs as (...args: AnyArgs) => Promise<unknown>)(ref, ...rest);
  });
}) as typeof rawGetDocs;

export const setDoc = ((ref: unknown, ...rest: AnyArgs) => {
  return traced('set', ref, () => {
    return (rawSetDoc as (...args: AnyArgs) => Promise<void>)(ref, ...rest);
  });
}) as typeof rawSetDoc;

export const updateDoc = ((ref: unknown, ...rest: AnyArgs) => {
  return traced('update', ref, () => {
    return (rawUpdateDoc as (...args: AnyArgs) => Promise<void>)(ref, ...rest);
  });
}) as typeof rawUpdateDoc;

export const deleteDoc = ((ref: unknown, ...rest: AnyArgs) => {
  return traced('delete', ref, () => {
    return (rawDeleteDoc as (...args: AnyArgs) => Promise<void>)(ref, ...rest);
  });
}) as typeof rawDeleteDoc;

/**
 * A transaction records each document it read or wrote ("get posts/a/messages/b; update posts/a/messages/b"),
 * since the failure can come from any of them.
 */
export function runTransaction<T>(
  firestore: FirebaseFirestoreTypes.Module,
  updateFunction: (transaction: FirebaseFirestoreTypes.Transaction) => Promise<T>,
): Promise<T> {
  const touched: string[] = [];
  const note = (operation: string, ref: unknown) => {
    const entry = `${operation} ${pathOf(ref)}`;
    if (!touched.includes(entry)) touched.push(entry);
  };
  return rawRunTransaction(firestore, (transaction) => {
    const tracked = {
      get: (ref: FirebaseFirestoreTypes.DocumentReference) => {
        note('get', ref);
        return transaction.get(ref);
      },
      set: (ref: FirebaseFirestoreTypes.DocumentReference, ...rest: AnyArgs) => {
        note('set', ref);
        (transaction.set as (...args: AnyArgs) => unknown)(ref, ...rest);
        return tracked;
      },
      update: (ref: FirebaseFirestoreTypes.DocumentReference, ...rest: AnyArgs) => {
        note('update', ref);
        (transaction.update as (...args: AnyArgs) => unknown)(ref, ...rest);
        return tracked;
      },
      delete: (ref: FirebaseFirestoreTypes.DocumentReference) => {
        note('delete', ref);
        transaction.delete(ref);
        return tracked;
      },
    } as unknown as FirebaseFirestoreTypes.Transaction;
    return updateFunction(tracked);
  }).catch((error: unknown) => {
    record('transaction', touched.length > 0 ? touched.join('; ') : 'no documents', error);
    throw error;
  });
}
