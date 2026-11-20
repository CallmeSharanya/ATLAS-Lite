"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AtlasShell, PrimaryButton, StatusNotice } from "@/components/AtlasShell";
import { adminFetch, AdminRequestError, getAdminToken, setAdminToken } from "@/lib/adminClient";

type AdminPlace = {
  id: string;
  name: string;
  status: string;
  created_at: string;
  error: string | null;
};

export default function AdminPage() {
  const [token, setToken] = useState("");
  const [loggedIn, setLoggedIn] = useState(false);
  const [places, setPlaces] = useState<AdminPlace[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const loadPlaces = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      setPlaces(await adminFetch<AdminPlace[]>("/api/admin/places"));
      setLoggedIn(true);
    } catch (reason) {
      if (reason instanceof AdminRequestError && reason.status === 401) {
        setAdminToken("");
        setLoggedIn(false);
        setError("That admin password is not correct.");
      } else {
        setError(reason instanceof Error ? reason.message : "Could not load places.");
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (getAdminToken()) void loadPlaces();
  }, [loadPlaces]);

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setAdminToken(token.trim());
    await loadPlaces();
  }

  async function remove(place: AdminPlace) {
    if (!window.confirm(`Delete "${place.name}" and every file for it? This cannot be undone.`)) return;
    setNotice("");
    setError("");
    try {
      const result = await adminFetch<{ deleted: number; remaining: number }>(`/api/places/${place.id}`, {
        method: "DELETE",
      });
      setNotice(`Deleted "${place.name}": ${result.deleted} file(s) removed, ${result.remaining} remaining.`);
      await loadPlaces();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Delete failed.");
    }
  }

  return (
    <AtlasShell eyebrow="Admin">
      <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8">
        <h1 className="text-4xl font-bold tracking-tight text-[#18382d]">Admin</h1>
        {!loggedIn ? (
          <form onSubmit={login} className="mt-8 max-w-sm space-y-4">
            <label className="block text-sm font-bold">
              Admin password
              <input
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                className="mt-2 min-h-12 w-full rounded-xl border border-[#cbd8ce] px-4 font-normal outline-none focus:border-[#1f5c4d]"
              />
            </label>
            {error && <StatusNotice>{error}</StatusNotice>}
            <PrimaryButton type="submit" disabled={!token.trim() || busy}>
              {busy ? "Checking…" : "Log in"}
            </PrimaryButton>
          </form>
        ) : (
          <>
            <div className="mt-6 flex items-center gap-4 text-sm">
              <button onClick={() => void loadPlaces()} className="font-bold text-[#1f5c4d] underline">
                Refresh
              </button>
              <button
                onClick={() => {
                  setAdminToken("");
                  setLoggedIn(false);
                  setPlaces([]);
                }}
                className="font-bold text-[#6d7f73] underline"
              >
                Log out
              </button>
            </div>
            {notice && <div className="mt-4"><StatusNotice tone="success">{notice}</StatusNotice></div>}
            {error && <div className="mt-4"><StatusNotice>{error}</StatusNotice></div>}
            <div className="mt-6 overflow-x-auto rounded-3xl border border-[#dce4dc] bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#f2f7f3] text-xs uppercase tracking-wider text-[#6d7f73]">
                  <tr>
                    <th className="px-4 py-3">Place</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {places.length === 0 && (
                    <tr><td colSpan={4} className="px-4 py-6 text-[#6d7f73]">No places yet.</td></tr>
                  )}
                  {places.map((place) => (
                    <tr key={place.id} className="border-t border-[#edf1ed] align-top">
                      <td className="px-4 py-3">
                        <div className="font-bold">{place.name}</div>
                        <div className="font-mono text-xs text-[#8a9b90]">{place.id}</div>
                        {place.error && <div className="mt-1 text-xs text-[#8f3428]">{place.error}</div>}
                      </td>
                      <td className="px-4 py-3">{place.status}</td>
                      <td className="px-4 py-3 text-[#6d7f73]">{new Date(place.created_at).toLocaleString()}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-3 font-bold">
                          <Link href={`/p/${place.id}`} className="text-[#1f5c4d] underline">Open</Link>
                          <Link href={`/admin/${place.id}`} className="text-[#1f5c4d] underline">Edit</Link>
                          <button onClick={() => void remove(place)} className="text-[#8f3428] underline">Delete</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </AtlasShell>
  );
}
