import { initializeApp } from "firebase/app";
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut,
} from "firebase/auth";
import {
  doc, getDocFromServer, getFirestore, onSnapshot, runTransaction, writeBatch,
} from "firebase/firestore";
import { decodeBook, encodeBook, type SharedState } from "./sync-data";

const app = initializeApp({
  apiKey: "AIzaSyClMKkQI_iTCuAECseuWyJqjrXdDZVbRv8",
  authDomain: "nihonshi-shiori.firebaseapp.com",
  projectId: "nihonshi-shiori",
  appId: "1:962028291866:web:677774e32885bb6e704ea3",
});
const auth = getAuth(app);
const db = getFirestore(app);
export const login = () => signInWithPopup(auth, new GoogleAuthProvider());
export const logout = () => signOut(auth);
export const observeUser = (fn: (uid?: string) => void) =>
  onAuthStateChanged(auth, user => fn(user?.uid));

export interface Manifest {
  version: 1;
  revision: string;
  book: string;
  files: Record<string, string>;
}
export interface CloudCopy {
  manifest: Manifest;
  state: SharedState;
}
const path = (uid: string) => doc(db, "users", uid, "books", "study");
export class RevisionChanged extends Error {}

export function observeBook(uid: string, book: string,
  receive: (manifest?: Manifest) => void, fail: (error: Error) => void) {
  return onSnapshot(path(uid), { includeMetadataChanges: true }, snapshot => {
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    const data = snapshot.data();
    if (!data) return receive();
    if (data.version !== 1 || data.book !== book || typeof data.revision !== "string" || !data.files) {
      fail(new Error("教材のバージョンが異なります。両端末のアプリを更新してください。"));
      return;
    }
    receive(data as Manifest);
  }, fail);
}

function sameEdits(a: Manifest, b: Manifest) {
  return [...Object.keys(a.files), ...Object.keys(b.files)]
    .every(key => !key.startsWith("edits-") || a.files[key] === b.files[key]);
}

export async function readBook(uid: string, manifest: Manifest, previous?: CloudCopy) {
  const oldParts = previous && encodeBook(previous.state);
  const parts = new Map<string, string>();
  await Promise.all(Object.entries(manifest.files).map(async ([key, id]) => {
    if (previous?.manifest.files[key] === id && oldParts?.has(key)) {
      parts.set(key, oldParts.get(key)!);
      return;
    }
    const snapshot = await getDocFromServer(doc(path(uid), "parts", id));
    const value = snapshot.data()?.value;
    if (typeof value !== "string") throw new RevisionChanged();
    parts.set(key, value);
  }));
  const state = decodeBook(parts);
  // Keep validated edits by reference when only progress changed.
  if (previous && sameEdits(previous.manifest, manifest)) state.edits = previous.state.edits;
  return { manifest, state };
}

// A reader only sees a revision once all its parts have arrived. Large first
// uploads can span multiple batches without publishing an incomplete book.
export async function publishBook(uid: string, book: string, state: SharedState, previous?: CloudCopy) {
  const root = path(uid);
  const before = previous?.manifest;
  const oldParts = previous && encodeBook(previous.state);
  const files: Record<string, string> = {};
  const staged: string[] = [];
  const pending = new Map<string, string>();
  const revision = crypto.randomUUID();
  const manifest: Manifest = { version: 1, revision, book, files };
  for (const [key, value] of encodeBook(state)) {
    if (before && oldParts?.get(key) === value) {
      files[key] = before.files[key];
      continue;
    }
    const id = revision + "-" + key;
    files[key] = id;
    pending.set(id, value);
    if (pending.size === 8) {
      const batch = writeBatch(db);
      for (const [part, content] of pending) {
        batch.set(doc(root, "parts", part), { value: content });
        staged.push(part);
      }
      await batch.commit();
      pending.clear();
    }
  }
  try {
    await runTransaction(db, async tx => {
      const latest = (await tx.get(root)).data();
      if (latest?.revision !== before?.revision || (!!latest !== !!before)) throw new RevisionChanged();
      for (const [id, value] of pending) tx.set(doc(root, "parts", id), { value });
      tx.set(root, manifest);
      for (const [key, id] of Object.entries(before?.files ?? {})) {
        if (files[key] !== id) tx.delete(doc(root, "parts", id));
      }
    });
  } catch (error) {
    if (staged.length && error instanceof RevisionChanged) {
      const batch = writeBatch(db);
      for (const id of staged) batch.delete(doc(root, "parts", id));
      await batch.commit();
    }
    throw error;
  }
  return { manifest, state };
}
