// Client-side Persistent Account Registry & Real-Time Cross-Tab Broadcast Sync
import { sha256Hex } from "@/lib/localFairness";

export interface StoredAccountRecord {
  userId: number;
  username: string; // normalized lowercase handle
  displayName: string;
  bio: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

const ACCOUNTS_KEY = "clash99_accounts_registry_v1";
const ACTIVE_ACCOUNT_KEY = "clash99_active_account_id_v1";

function safeReadRegistry(): StoredAccountRecord[] {
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_KEY);
    return raw ? (JSON.parse(raw) as StoredAccountRecord[]) : [];
  } catch {
    return [];
  }
}

function safeSaveRegistry(list: StoredAccountRecord[]) {
  try {
    window.localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage error
  }
}

export function getActiveWebUserId(): number {
  if (typeof window === "undefined") return 1;
  try {
    const raw = window.localStorage.getItem(ACTIVE_ACCOUNT_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 1;
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1;
  } catch {
    return 1;
  }
}

export function setActiveWebUserId(userId: number) {
  try {
    window.localStorage.setItem(ACTIVE_ACCOUNT_KEY, String(userId));
  } catch {
    // Ignore
  }
}

export function listRegisteredAccounts(): StoredAccountRecord[] {
  if (typeof window === "undefined") return [];
  return safeReadRegistry();
}

export function getActiveRegisteredAccount(): StoredAccountRecord | null {
  const id = getActiveWebUserId();
  return safeReadRegistry().find((a) => a.userId === id) || null;
}

export async function registerWebAccount(input: {
  username: string;
  password: string;
  displayName?: string;
}): Promise<StoredAccountRecord> {
  const cleanUser = input.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (cleanUser.length < 3 || cleanUser.length > 20) {
    throw new Error("Username must be 3–20 letters, numbers, or underscores.");
  }
  if (input.password.length < 4) {
    throw new Error("Password must be at least 4 characters.");
  }

  const registry = safeReadRegistry();
  if (registry.some((a) => a.username === cleanUser)) {
    throw new Error(`@${cleanUser} is already taken. Sign in or pick another handle.`);
  }

  const salt = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const passwordHash = await sha256Hex(`${salt}:${input.password}`);
  const nextId = registry.reduce((max, a) => Math.max(max, a.userId), 100) + 1;

  const account: StoredAccountRecord = {
    userId: nextId,
    username: cleanUser,
    displayName: (input.displayName?.trim() || `@${cleanUser}`).slice(0, 24),
    bio: "",
    salt,
    passwordHash,
    createdAt: Math.floor(Date.now() / 1000),
  };

  safeSaveRegistry([...registry, account]);
  setActiveWebUserId(account.userId);
  broadcastSync("account_changed", { userId: account.userId });
  return account;
}

export async function signInWebAccount(username: string, password: string): Promise<StoredAccountRecord> {
  const cleanUser = username.trim().toLowerCase().replace(/^@/, "");
  const account = safeReadRegistry().find((a) => a.username === cleanUser);
  if (!account) {
    throw new Error(`No account found for @${cleanUser}.`);
  }
  const hash = await sha256Hex(`${account.salt}:${password}`);
  if (hash !== account.passwordHash) {
    throw new Error("Incorrect password.");
  }
  setActiveWebUserId(account.userId);
  broadcastSync("account_changed", { userId: account.userId });
  return account;
}

export function switchToGuestSession() {
  setActiveWebUserId(1);
  broadcastSync("account_changed", { userId: 1 });
}

export function broadcastSync(event: string, detail?: Record<string, unknown>) {
  if (typeof window === "undefined") return;
  try {
    const ch = new BroadcastChannel("clash99_online_sync");
    ch.postMessage({ event, detail, at: Date.now() });
    ch.close();
  } catch {
    // Fallback when BroadcastChannel is unavailable
  }
}
