import { useEffect, useRef, useState } from "react";
import { commitSync, readSyncBase, saveSyncBackup, validateUserState, type UserState } from "./store";
import type { Dataset } from "./model";
import { mergeChanges, sharedState, type SharedState } from "./sync-data";
import type { CloudCopy, Manifest } from "./sync-cloud";

type Cloud = typeof import("./sync-cloud");
type Step = "login" | "checking" | "create" | "receive" | "active" | "conflict" | "error";
type Choice = "create" | "receive" | "local" | "cloud";
type Status = { step: Step; message: string; signedIn?: boolean };
const initial: Status = { step: "login", message: "この端末に保存中" };
const enabledKey = "shiori-sync-user-v1";
function enabledUser() {
  try { return localStorage.getItem(enabledKey); }
  catch { return null; }
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function summary(state: SharedState) {
  return "間違い " + state.mistakes.length + "件・編集 " + Object.keys(state.edits).length +
    "問・非表示 " + Object.keys(state.study?.hidden ?? {}).length + "問";
}

function describe(error: unknown) {
  const code = (error as {code?: string})?.code;
  if (code === "permission-denied") return "アクセスできません。同期用に登録したGoogleアカウントとルールを確認してください。";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return "ログインをキャンセルしました。";
  if (code === "auth/popup-blocked") return "ログイン画面を開けませんでした。ポップアップを許可して再試行してください。";
  if (code === "auth/unauthorized-domain") return "このサイトのドメインが承認されていません。";
  if (!code && error instanceof Error && /[ぁ-ん]/.test(error.message)) return error.message;
  return "同期できませんでした。接続を確認して再試行してください。" + (code ? "（" + code + "）" : "");
}

interface Connection {
  changed: (immediate?: boolean) => void;
  start: (choice: Choice) => void;
  stop: () => void;
}

function connect(cloud: Cloud, uid: string, dataset: Dataset, getState: () => UserState,
  apply: (state: UserState) => void, report: (status: Status) => void, paused: () => boolean): Connection {
  const book = [dataset.dataset_id, dataset.dataset_version, dataset.questions.length].join("/");
  let stopped = false;
  let running = false;
  let scheduled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let base: SharedState | undefined;
  let latest: Manifest | undefined;
  let copy: CloudCopy | undefined;
  let ready = false;
  let active = enabledUser() === uid;
  let blocked = false;
  let choice: Choice | undefined;
  let unsubscribe = () => {};
  let watch = 0;
  let retries = 0;
  function show(step: Step, message: string) {
    if (!stopped) report({ step, message, signedIn: true });
  }
  function fail(error: unknown) {
    blocked = true;
    show("error", describe(error));
  }
  function schedule(delay = 0) {
    if (stopped || blocked) return;
    scheduled = true;
    clearTimeout(timer);
    timer = setTimeout(run, delay);
  }
  function listen() {
    unsubscribe();
    const id = ++watch;
    ready = false;
    unsubscribe = cloud.observeBook(uid, book, manifest => {
      if (stopped || id !== watch) return;
      latest = manifest;
      ready = true;
      schedule();
    }, fail);
  }

  async function run() {
    if (running || stopped || blocked || !ready || !navigator.onLine) return;
    if (paused()) {
      schedule(600);
      return;
    }
    running = true;
    scheduled = false;
    try {
      const manifest = latest;
      if (manifest && copy?.manifest.revision !== manifest.revision) {
        const loaded = await cloud.readBook(uid, manifest, copy);
        if (stopped || latest !== manifest) return;
        validateUserState(dataset, { ...loaded.state, settings: getState().settings }, copy?.state.edits);
        copy = loaded;
      }
      if (!active) {
        if (!choice || (choice === "create") === Boolean(manifest)) {
          choice = undefined;
          if (manifest && copy) show("receive", "クラウドに保存済み　" + summary(copy.state));
          else show("create", "クラウドは空です。最初に、学習記録があるスマホで開始してください。");
          return;
        }
        await saveSyncBackup({ dataset, state: getState() });
        if (stopped || latest !== manifest) return;
      }
      if (paused()) return schedule(600);
      const local = getState();
      const mine = sharedState(local);
      let merged: SharedState;
      if (!active && choice === "create") {
        merged = mine;
      } else if (!copy || !manifest || (active && !base)) {
        throw new Error("同期の基準データがありません。ログアウトして接続し直してください。");
      } else if (!active) {
        const session = local.sessions.at(-1)!;
        merged = { ...copy.state, sessions: [...copy.state.sessions.filter(s => s.id !== session.id), session] };
      } else {
        try {
          merged = mergeChanges(base!, mine, copy.state,
            choice === "local" || choice === "cloud" ? choice : undefined);
        } catch (error) {
          blocked = true;
          show("conflict", describe(error));
          return;
        }
      }
      const current = local.sessions.at(-1)!;
      const sessions = merged.sessions.filter(s => s.id !== current.id);
      sessions.push({ ...merged.sessions.find(s => s.id === current.id) ?? current, endedAt: undefined });
      const next: UserState = {
        ...merged, sessions, settings: local.settings,
        position: merged.position?.id === mine.position?.id ? mine.position : merged.position,
      };
      const changed = !equal(sharedState(next), mine);
      const needsUpload = !copy || !equal(sharedState(merged), sharedState(copy.state));
      if (changed || !active) {
        if (copy && equal(copy.state.edits, next.edits)) next.edits = copy.state.edits;
        validateUserState(dataset, next, copy?.state.edits);
      }
      if (changed || (copy && base !== copy.state)) {
        const acknowledged = copy?.state ?? mine;
        const saved = commitSync(uid, { ...acknowledged, settings: local.settings }, changed ? next : undefined);
        if (changed) apply(next);
        await saved;
        if (stopped) return;
        base = acknowledged;
      }
      // Receiving a book has already committed the local state and baseline.
      // Retry concurrent changes as a merge, never as another replacement.
      if (!active && choice === "receive") {
        localStorage.setItem(enabledKey, uid);
        active = true;
        choice = undefined;
      }
      if (needsUpload) {
        show(active ? "active" : "checking", "同期中…");
        const uploaded = await cloud.publishBook(uid, book, merged, copy);
        if (stopped) return;
        copy = uploaded;
        base = merged;
        await commitSync(uid, { ...merged, settings: local.settings });
        if (stopped) return;
        if (latest === manifest) latest = uploaded.manifest;
      }
      if (!active) {
        localStorage.setItem(enabledKey, uid);
        active = true;
      }
      choice = undefined;
      retries = 0;
      show("active", !navigator.onLine ? "オフライン・端末に保存中" : scheduled ? "同期中…" : "同期済み");
    } catch (error) {
      if (stopped) return;
      if (error instanceof cloud.RevisionChanged) {
        if (++retries > 4) return fail(new Error("クラウドの更新を確認できませんでした。少し待って再試行してください。"));
        listen();
      } else if (!navigator.onLine || (error as {code?: string})?.code === "unavailable") {
        show("checking", "端末に保存中。再接続時に同期します。");
        listen();
      } else fail(error);
    } finally {
      running = false;
      if (scheduled && ready) schedule(300);
    }
  }
  show("checking", "クラウドを確認中…");
  void readSyncBase(uid).then(saved => {
    if (stopped) return;
    if (active && saved) base = sharedState(saved);
    listen();
  }).catch(fail);
  const offline = () => { if (!blocked) show(active ? "active" : "checking", "オフライン・端末に保存中"); };
  const online = () => { if (!blocked) listen(); };
  window.addEventListener("online", online);
  window.addEventListener("offline", offline);
  if (!navigator.onLine) offline();
  return {
    start(value) {
      choice = value;
      blocked = false;
      show("checking", "同期中…");
      schedule();
    },
    changed(immediate = false) {
      if (!active || blocked || stopped) return;
      if (navigator.onLine) show("active", "同期中…");
      if (immediate || !scheduled) schedule(immediate ? 0 : 1800);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    },
  };
}

export function useSync(dataset: Dataset | undefined, getState: () => UserState,
  apply: (state: UserState) => void, paused: boolean, open: boolean) {
  const [status, report] = useState<Status>({step: "checking", message: "接続を確認中…"});
  const [retry, setRetry] = useState(0);
  const [loaded, load] = useState(() => Boolean(enabledUser()));
  const client = useRef<Cloud | undefined>(undefined);
  const link = useRef<Connection | undefined>(undefined);
  const latest = useRef({ getState, apply, paused });
  latest.current = { getState, apply, paused };
  useEffect(() => { if (open) load(true); }, [open]);
  useEffect(() => {
    if (!loaded || !dataset) return;
    let disposed = false;
    let unsubscribe = () => {};
    report({ step: "checking", message: "接続を確認中…" });
    import("./sync-cloud").then(cloud => {
      if (disposed) return;
      client.current = cloud;
      unsubscribe = cloud.observeUser(uid => {
        link.current?.stop();
        link.current = undefined;
        if (!uid) return report(enabledUser()
          ? { step: "login", message: "同期を再開するにはもう一度ログインしてください。" }
          : initial);
        link.current = connect(cloud, uid, dataset, () => latest.current.getState(),
          next => latest.current.apply(next), report, () => latest.current.paused);
      });
    }).catch(error => report({ step: "error", message: describe(error) }));
    return () => {
      disposed = true;
      unsubscribe();
      link.current?.stop();
      link.current = undefined;
    };
  }, [loaded, dataset, retry]);
  return {
    status,
    changed: (now = false) => link.current?.changed(now),
    start: (choice: Choice) => link.current?.start(choice),
    login: () => {
      report({ step: "checking", message: "Googleでログイン中…" });
      void client.current?.login().catch(error => report({ step: "login", message: describe(error) }));
    },
    logout: async () => {
      link.current?.stop();
      try { localStorage.removeItem(enabledKey); await client.current?.logout(); }
      catch (error) { report({ step: "error", message: describe(error) }); }
    },
    retry: () => setRetry(n => n + 1),
  };
}
