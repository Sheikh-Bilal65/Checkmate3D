"use client";

import { useEffect, useRef, useState } from "react";
import { LogIn, LogOut, UserPlus, X } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import {
  listRegisteredAccounts,
  registerWebAccount,
  setActiveWebUserId,
  signInWebAccount,
  switchToGuestSession,
  type StoredAccountRecord,
} from "@/lib/accounts";
import { accountActionApi, type ApiSource } from "@/lib/api";
import type { PlayerProfile } from "@/lib/telegram";

interface AccountModalProps {
  open: boolean;
  source: ApiSource;
  profile: PlayerProfile;
  onClose: () => void;
  onSessionRefresh: () => Promise<void>;
  onProfileUpdate: (p: PlayerProfile) => void;
  onNotify: (msg: string) => void;
}

export function AccountModal({
  open,
  source,
  profile,
  onClose,
  onSessionRefresh,
  onProfileUpdate,
  onNotify,
}: AccountModalProps) {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const [tab, setTab] = useState<"profile" | "register" | "login">("profile");
  const [accounts, setAccounts] = useState<StoredAccountRecord[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open) {
      setAccounts(listRegisteredAccounts());
      setUsername(profile.username || "");
      setDisplayName(profile.displayName || "");
      setBio(profile.bio || "");
      setPassword("");
      setError("");
      setTab(source === "local" && !profile.username ? "register" : "profile");
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, source, profile.username, profile.displayName, profile.bio]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const acct = await registerWebAccount({ username, password, displayName });
      await onSessionRefresh();
      onNotify(`Account created: ${acct.displayName}!`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not register.");
    } finally {
      setBusy(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const acct = await signInWebAccount(username, password);
      await onSessionRefresh();
      onNotify(`Signed in as ${acct.displayName}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveHandle = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await accountActionApi(source, {
        action: "updateProfile",
        username,
        displayName,
        bio,
      });
      if (res.profile) onProfileUpdate(res.profile);
      onNotify("Arena profile updated!");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dlgRef}
      className="clash-dialog"
      aria-labelledby="account-modal-title"
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={onClose}
    >
      <div className="dialog-header">
        <h1 id="account-modal-title">
          <BrandLogo size={26} isVip={profile.equippedFrame === "crown_vip"} /> Checkmate3D Account
        </h1>
        <button type="button" className="btn-icon-sm" onClick={onClose} aria-label="Close account modal">
          <X size={16} />
        </button>
      </div>

      {source === "local" && (
        <div className="chip-row" style={{ marginBottom: 12 }}>
          <button type="button" className={`chip-btn ${tab === "register" ? "is-active" : ""}`} onClick={() => { setError(""); setTab("register"); }}>
            <UserPlus size={13} /> Create Account
          </button>
          <button type="button" className={`chip-btn ${tab === "login" ? "is-active" : ""}`} onClick={() => { setError(""); setTab("login"); }}>
            <LogIn size={13} /> Sign In
          </button>
          <button type="button" className={`chip-btn ${tab === "profile" ? "is-active" : ""}`} onClick={() => { setError(""); setTab("profile"); }}>
            Profile
          </button>
        </div>
      )}

      {tab === "register" && source === "local" && (
        <form onSubmit={(e) => void handleRegister(e)} className="account-form">
          <label>
            <span>Username (@handle)</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={20}
              placeholder="e.g. grandmaster_alex"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label>
            <span>Display Name</span>
            <input
              type="text"
              maxLength={24}
              placeholder="Shown in Chess Duels & Ranks"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </label>
          <label>
            <span>Password</span>
            <input
              type="password"
              required
              minLength={4}
              placeholder="Min 4 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <p className="account-error">{error}</p>}
          <button type="submit" className="btn-launch-lg" disabled={busy}>
            {busy ? "Creating…" : "Create Player Account"}
          </button>
        </form>
      )}

      {tab === "login" && source === "local" && (
        <form onSubmit={(e) => void handleSignIn(e)} className="account-form">
          <label>
            <span>Username (@handle)</span>
            <input type="text" required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="your_handle" />
          </label>
          <label>
            <span>Password</span>
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p className="account-error">{error}</p>}
          <button type="submit" className="btn-launch-lg" disabled={busy}>
            {busy ? "Signing In…" : "Sign In"}
          </button>
        </form>
      )}

      {tab === "profile" && (
        <form onSubmit={(e) => void handleSaveHandle(e)} className="account-form">
          <div className="account-summary-box">
            <strong>{profile.displayName}</strong>
            <span>ID #{profile.userId} • Lv.{profile.level} • {profile.coins.toLocaleString()} Coins • {profile.chessElo} ELO</span>
          </div>
          <label>
            <span>Public Arena Handle</span>
            <input type="text" maxLength={20} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="custom_handle" />
          </label>
          <label>
            <span>Display Name</span>
            <input type="text" maxLength={24} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </label>
          <label>
            <span>Status / Motto</span>
            <input type="text" maxLength={80} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Catch me on Checkmate3D Chess" />
          </label>
          {error && <p className="account-error">{error}</p>}
          <button type="submit" className="btn-launch-lg" disabled={busy}>
            Save Profile
          </button>
          {source === "local" && profile.userId !== 1 && (
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => {
                switchToGuestSession();
                void onSessionRefresh();
                onNotify("Switched back to Guest seat.");
                onClose();
              }}
            >
              <LogOut size={13} /> Sign Out to Guest
            </button>
          )}
        </form>
      )}

      {source === "local" && accounts.length > 0 && (
        <div className="account-switcher">
          <span>Quick Switch Account (for 2-Tab Multiplayer Testing):</span>
          <div className="chip-row">
            {accounts.map((a) => (
              <button
                key={a.userId}
                type="button"
                className={`chip-btn ${profile.userId === a.userId ? "is-active" : ""}`}
                onClick={() => {
                  setActiveWebUserId(a.userId);
                  void onSessionRefresh();
                  onNotify(`Active player: ${a.displayName}`);
                  onClose();
                }}
              >
                {a.displayName}
              </button>
            ))}
          </div>
        </div>
      )}
    </dialog>
  );
}
