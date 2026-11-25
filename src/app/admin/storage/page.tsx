"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AtlasShell, StatusNotice } from "@/components/AtlasShell";
import { adminFetch, AdminRequestError, getAdminToken } from "@/lib/adminClient";
import type { StorageReport } from "@/lib/storageReport";

const CLASS_STYLE: Record<string, string> = {
  STANDARD: "bg-[#fbe3d6] text-[#8a3b16]",
  STANDARD_IA: "bg-[#dcebf5] text-[#1d4f6e]",
  GLACIER_IR: "bg-[#e4e1f5] text-[#3f3478]",
};
const CLASS_NAME: Record<string, string> = {
  STANDARD: "Hot · Standard",
  STANDARD_IA: "Warm · Standard-IA",
  GLACIER_IR: "Cold · Glacier IR",
};

function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function money(value: number): string {
  return value < 0.01 ? `$${value.toFixed(5)}` : `$${value.toFixed(3)}`;
}

function ClassBadge({ storageClass }: { storageClass: string }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${CLASS_STYLE[storageClass] ?? "bg-[#eceff1] text-[#4b5560]"}`}>
      {CLASS_NAME[storageClass] ?? storageClass}
    </span>
  );
}

function Setting({ label, value, good }: { label: string; value: string; good: boolean }) {
  const unknown = value === "unknown";
  return (
    <div className="rounded-2xl border border-[#dce4dc] bg-white p-4">
      <p className="text-xs font-bold uppercase tracking-wider text-[#7b8b81]">{label}</p>
      <p className={`mt-1 font-bold ${unknown ? "text-[#8a9b90]" : good ? "text-[#1f5c4d]" : "text-[#8f3428]"}`}>
        {unknown ? "Can't read (IAM)" : value}
      </p>
    </div>
  );
}

export default function StoragePage() {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setReport(await adminFetch<StorageReport>("/api/admin/storage"));
    } catch (reason) {
      setError(
        reason instanceof AdminRequestError && reason.status === 401
          ? "Please log in on the admin page first."
          : reason instanceof Error
            ? reason.message
            : "Could not load the report."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getAdminToken()) setError("Please log in on the admin page first.");
    else void load();
  }, [load]);

  const saving = report ? report.totals.monthlyCostAllStandard - report.totals.monthlyCost : 0;
  const savingPct = report && report.totals.monthlyCostAllStandard > 0 ? (saving / report.totals.monthlyCostAllStandard) * 100 : 0;

  return (
    <AtlasShell eyebrow="Storage">
      <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <Link href="/admin" className="text-sm font-bold text-[#1f5c4d]">← Admin</Link>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold tracking-tight text-[#18382d]">Storage</h1>
            <p className="mt-2 max-w-2xl text-[#5f7167]">
              Every quality level is tiered on its own, by how often visitors actually download it. Integrity, protection
              and every change are recorded in a hash-chained audit log.
            </p>
          </div>
          <button onClick={() => void load()} disabled={loading} className="min-h-11 rounded-xl bg-[#1f5c4d] px-5 text-sm font-bold text-white disabled:opacity-50">
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
        {error && <div className="mt-6"><StatusNotice>{error}</StatusNotice></div>}

        {report && (
          <>
            {/* Headline numbers */}
            <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-3xl bg-[#1f5c4d] p-5 text-white">
                <p className="text-xs font-bold uppercase tracking-wider text-[#b8d5c1]">Stored now</p>
                <p className="mt-2 text-3xl font-bold">{size(report.totals.currentBytes)}</p>
                <p className="mt-1 text-sm text-[#cfe3d6]">{report.places.length} place(s)</p>
              </div>
              <div className="rounded-3xl border border-[#dce4dc] bg-white p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#7b8b81]">Monthly cost (estimate)</p>
                <p className="mt-2 text-3xl font-bold text-[#18382d]">{money(report.totals.monthlyCost)}</p>
                <p className="mt-1 text-sm text-[#5f7167]">{money(report.totals.monthlyCostAllStandard)} if everything stayed Standard</p>
              </div>
              <div className="rounded-3xl border border-[#dce4dc] bg-white p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#7b8b81]">Saved by tiering</p>
                <p className="mt-2 text-3xl font-bold text-[#1f5c4d]">{savingPct.toFixed(0)}%</p>
                <p className="mt-1 text-sm text-[#5f7167]">{money(saving)} per month</p>
              </div>
              <div className={`rounded-3xl p-5 ${report.audit.ok ? "border border-[#c3dfcf] bg-[#eef9f1]" : "border border-[#efc8c0] bg-[#fff3f0]"}`}>
                <p className="text-xs font-bold uppercase tracking-wider text-[#7b8b81]">Audit chain</p>
                <p className={`mt-2 text-3xl font-bold ${report.audit.ok ? "text-[#28613d]" : "text-[#8f3428]"}`}>
                  {report.audit.ok ? "Verified ✓" : "Broken ✗"}
                </p>
                <p className="mt-1 text-sm text-[#5f7167]">
                  {report.audit.ok
                    ? `${report.audit.count} record(s), every link checked`
                    : `At record ${report.audit.brokenAt}: ${report.audit.reason}`}
                </p>
              </div>
            </section>

            {/* Protection settings */}
            <section className="mt-8">
              <h2 className="text-xl font-bold text-[#18382d]">Protection</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Setting label="Versioning (backup)" value={report.bucket.versioning} good={report.bucket.versioning === "Enabled"} />
                <Setting label="Replication (replica copy)" value={report.bucket.replication} good={report.bucket.replication !== "Off"} />
                <Setting label="Encryption at rest" value={report.bucket.encryption} good={report.bucket.encryption !== "Off"} />
                <Setting label="Object Lock (write-once)" value={report.bucket.objectLock} good={report.bucket.objectLock === "Enabled"} />
                <Setting
                  label="Lifecycle rules"
                  value={report.bucket.lifecycleRules.length ? report.bucket.lifecycleRules.join(", ") : "None"}
                  good={report.bucket.lifecycleRules.length > 0}
                />
              </div>
              <p className="mt-2 text-sm text-[#6d7f73]">
                Older versions kept for restore: {report.totals.versionCount} ({size(report.totals.versionBytes)}). Latest audit
                record: {report.audit.latestLocked ? `locked, ${report.audit.latestLocked}` : "not locked"}.
              </p>
            </section>

            {/* Per place, per level */}
            <section className="mt-8 space-y-4">
              <h2 className="text-xl font-bold text-[#18382d]">Places, level by level</h2>
              {report.places.map((place) => (
                <article key={place.id} className="rounded-3xl border border-[#dce4dc] bg-white p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-lg font-bold">
                      {place.name} <span className="font-mono text-xs font-normal text-[#8a9b90]">{place.id} · {place.status}</span>
                    </h3>
                    <p className="text-sm text-[#5f7167]">
                      {size(place.totalBytes)} · {money(place.monthlyCost)}/month
                      {place.compressionRatio ? ` · scan compressed ${place.compressionRatio.toFixed(1)}×` : ""}
                    </p>
                  </div>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="text-xs uppercase tracking-wider text-[#7b8b81]">
                        <tr>
                          <th className="py-2 pr-4">Object</th>
                          <th className="py-2 pr-4">Size</th>
                          <th className="py-2 pr-4">Splats</th>
                          <th className="py-2 pr-4">Downloads in window</th>
                          <th className="py-2 pr-4">Storage class</th>
                          <th className="py-2">Replica</th>
                        </tr>
                      </thead>
                      <tbody>
                        {place.levels.map((level) => (
                          <tr key={level.id} className="border-t border-[#edf1ed]">
                            <td className="py-2 pr-4 font-bold">{level.id}</td>
                            <td className="py-2 pr-4">{size(level.bytes)}</td>
                            <td className="py-2 pr-4">{level.splats.toLocaleString()}</td>
                            <td className="py-2 pr-4">{level.hits ?? "–"}</td>
                            <td className="py-2 pr-4"><ClassBadge storageClass={level.storageClass} /></td>
                            <td className="py-2">{level.replication ?? "–"}</td>
                          </tr>
                        ))}
                        {place.raw && (
                          <tr className="border-t border-[#edf1ed] text-[#5f7167]">
                            <td className="py-2 pr-4 font-bold">original scan</td>
                            <td className="py-2 pr-4">{size(place.raw.bytes)}</td>
                            <td className="py-2 pr-4">–</td>
                            <td className="py-2 pr-4">–</td>
                            <td className="py-2 pr-4"><ClassBadge storageClass={place.raw.storageClass} /></td>
                            <td className="py-2">{place.raw.replication ?? "–"}</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-xs text-[#8a9b90]">
                    {place.tieredAt ? `Tiered ${new Date(place.tieredAt).toLocaleString()}` : "Not tiered yet"} · other files{" "}
                    {size(place.otherBytes)}
                  </p>
                </article>
              ))}
            </section>

            {/* Audit log */}
            <section className="mt-8">
              <h2 className="text-xl font-bold text-[#18382d]">Audit log (latest first)</h2>
              <div className="mt-3 overflow-x-auto rounded-3xl border border-[#dce4dc] bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#f2f7f3] text-xs uppercase tracking-wider text-[#6d7f73]">
                    <tr>
                      <th className="px-3 py-3">#</th>
                      <th className="px-3 py-3">When</th>
                      <th className="px-3 py-3">Who</th>
                      <th className="px-3 py-3">Action</th>
                      <th className="px-3 py-3">Place</th>
                      <th className="px-3 py-3">Details</th>
                      <th className="px-3 py-3">Hash</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.audit.recent.map((record) => (
                      <tr key={record.seq} className={`border-t border-[#edf1ed] align-top ${record.seq === report.audit.brokenAt ? "bg-[#fff3f0]" : ""}`}>
                        <td className="px-3 py-2 font-mono">{record.seq}</td>
                        <td className="whitespace-nowrap px-3 py-2">{new Date(record.at).toLocaleString()}</td>
                        <td className="px-3 py-2">{record.actor}</td>
                        <td className="px-3 py-2 font-bold">{record.action}</td>
                        <td className="px-3 py-2 font-mono text-xs">{record.place_id ?? "–"}</td>
                        <td className="max-w-md px-3 py-2 font-mono text-xs text-[#5f7167]">{JSON.stringify(record.details)}</td>
                        <td className="px-3 py-2 font-mono text-xs text-[#8a9b90]" title={`prev ${record.prev_hash}`}>{record.hash.slice(0, 12)}…</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <p className="mt-6 text-xs text-[#8a9b90]">
              Costs are estimates from list prices per GB-month ({Object.entries(report.prices).map(([cls, price]) => `${cls} $${price}`).join(", ")}),
              including the 128 KiB minimum billed size of the colder classes; requests and transfer are not included.
              Generated {new Date(report.generatedAt).toLocaleString()}.
            </p>
          </>
        )}
      </main>
    </AtlasShell>
  );
}
