import assert from "node:assert/strict";
import test from "node:test";
import {
  auditKey,
  canonicalJson,
  GENESIS_HASH,
  recordHash,
  verifyChain,
  type AuditRecord,
} from "./auditCore.ts";

function chain(count: number): AuditRecord[] {
  const records: AuditRecord[] = [];
  let prev = GENESIS_HASH;
  for (let seq = 1; seq <= count; seq += 1) {
    const base = {
      seq,
      at: `2026-11-25T10:00:0${seq}Z`,
      actor: "admin" as const,
      action: "narration.approved",
      place_id: "a1b2c3d4",
      details: { reviewer: "Sampada", claims: seq, names: ["ಕನ್ನಡ", "x\"y"] },
      prev_hash: prev,
    };
    const record = { ...base, hash: recordHash(base) };
    records.push(record);
    prev = record.hash;
  }
  return records;
}

test("canonicalJson sorts keys and has no spaces", () => {
  assert.equal(canonicalJson({ b: 1, a: [true, null, "é"] }), '{"a":[true,null,"é"],"b":1}');
});

test("canonicalJson rejects fractions so Python and JS hash the same text", () => {
  assert.throws(() => canonicalJson({ size: 1.5 }), /whole numbers/);
});

test("this record hashes to the same value as the Python worker", () => {
  // Same input is hashed in worker.py's self-test; keep both in sync.
  const record = {
    seq: 1,
    at: "2026-11-25T10:00:00Z",
    actor: "worker" as const,
    action: "place.processed",
    place_id: "a1b2c3d4",
    details: { rungs: 4, note: "ಕನ್ನಡ \"ok\"\n" },
    prev_hash: GENESIS_HASH,
  };
  assert.equal(recordHash(record), "6e7e98f28ffa1d6d906fb7cddf756bf833181a772e1ec61aa8a804e7feec3360");
});

test("a valid chain verifies", () => {
  const report = verifyChain(chain(5));
  assert.equal(report.ok, true);
  assert.equal(report.count, 5);
});

test("editing an old record is detected at that record", () => {
  const records = chain(5);
  records[1] = { ...records[1], details: { ...records[1].details, reviewer: "Someone else" } };
  const report = verifyChain(records);
  assert.equal(report.ok, false);
  assert.equal(report.brokenAt, 2);
  assert.match(report.reason ?? "", /changed/);
});

test("removing a record is detected", () => {
  const records = chain(5).filter((record) => record.seq !== 3);
  const report = verifyChain(records);
  assert.equal(report.ok, false);
  assert.equal(report.brokenAt, 4);
});

test("re-hashing an edited record still breaks the link after it", () => {
  const records = chain(4);
  const edited = { ...records[1], action: "place.deleted" };
  records[1] = { ...edited, hash: recordHash(edited) };
  const report = verifyChain(records);
  assert.equal(report.brokenAt, 3);
  assert.match(report.reason ?? "", /link/);
});

test("auditKey pads so keys sort numerically", () => {
  assert.equal(auditKey(42), "audit/000000000042.json");
});
