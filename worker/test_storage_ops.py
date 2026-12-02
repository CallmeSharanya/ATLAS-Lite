"""Unit tests for storage_ops (run: python -m unittest test_storage_ops)."""

import unittest

import storage_ops as ops

RUNGS = [
    {"id": "r0", "file": "r0.sog", "bytes": 250_000},
    {"id": "r1", "file": "r1.sog", "bytes": 600_000},
    {"id": "r2", "file": "r2.sog", "bytes": 1_200_000},
    {"id": "r3", "file": "r3.sog", "bytes": 2_300_000},
]


class AuditHashTests(unittest.TestCase):
    def test_hash_matches_the_web_app(self):
        # Same record and expected hash as src/lib/auditCore.test.ts.
        record = {
            "seq": 1,
            "at": "2026-11-25T10:00:00Z",
            "actor": "worker",
            "action": "place.processed",
            "place_id": "a1b2c3d4",
            "details": {"rungs": 4, "note": 'ಕನ್ನಡ "ok"\n'},
            "prev_hash": ops.GENESIS_HASH,
        }
        self.assertEqual(ops.record_hash(record), "6e7e98f28ffa1d6d906fb7cddf756bf833181a772e1ec61aa8a804e7feec3360")

    def test_fractions_are_rejected(self):
        with self.assertRaises(ValueError):
            ops.canonical_json({"size": 1.5})

    def test_audit_key_is_padded(self):
        self.assertEqual(ops.audit_key(42), "audit/000000000042.json")


class TieringTests(unittest.TestCase):
    def test_new_place_stays_hot(self):
        wanted = ops.decide_classes(RUNGS, {}, place_age_days=2, window_days=30, min_hits=1)
        self.assertEqual(set(wanted.values()), {ops.HOT})

    def test_unused_levels_go_warm_but_first_level_stays_hot(self):
        wanted = ops.decide_classes(RUNGS, {"r0": 9, "r2": 3}, place_age_days=40, window_days=30, min_hits=1)
        self.assertEqual(
            wanted,
            {"r0.sog": ops.HOT, "r1.sog": ops.WARM, "r2.sog": ops.HOT, "r3.sog": ops.WARM},
        )

    def test_first_level_hot_even_with_no_hits(self):
        wanted = ops.decide_classes(RUNGS, {}, place_age_days=40, window_days=30, min_hits=1)
        self.assertEqual(wanted["r0.sog"], ops.HOT)

    def test_small_files_stay_hot(self):
        small = [{"id": "r0", "file": "r0.sog", "bytes": 40_000}, {"id": "r1", "file": "r1.sog", "bytes": 100_000}]
        wanted = ops.decide_classes(small, {}, place_age_days=40, window_days=30, min_hits=1)
        self.assertEqual(wanted["r1.sog"], ops.HOT)

    def test_no_evidence_keeps_current_class(self):
        # A recently (re)processed place must not undo earlier tiering.
        current = {"r0.sog": ops.HOT, "r1.sog": ops.WARM, "r2.sog": ops.WARM, "r3.sog": ops.HOT}
        wanted = ops.decide_classes(RUNGS, {}, place_age_days=0.1, window_days=30, min_hits=1, current=current)
        self.assertEqual(wanted, current)

    def test_demand_promotes_a_warm_level_back(self):
        current = {"r0.sog": ops.HOT, "r1.sog": ops.WARM, "r2.sog": ops.WARM, "r3.sog": ops.WARM}
        wanted = ops.decide_classes(RUNGS, {"r2": 4}, place_age_days=0.1, window_days=30, min_hits=1, current=current)
        self.assertEqual(wanted["r2.sog"], ops.HOT)
        self.assertEqual(wanted["r3.sog"], ops.WARM)

    def test_archived_raw_scan_stays_archived(self):
        self.assertEqual(ops.raw_class(ready_age_days=0.1, raw_after_days=1, size=48_000_000, current=ops.COLD), ops.COLD)

    def test_raw_upload_is_archived_after_processing(self):
        self.assertEqual(ops.raw_class(ready_age_days=2, raw_after_days=1, size=48_000_000), ops.COLD)
        self.assertEqual(ops.raw_class(ready_age_days=0.2, raw_after_days=1, size=48_000_000), ops.HOT)
        self.assertEqual(ops.raw_class(ready_age_days=5, raw_after_days=1, size=50_000), ops.HOT)


class StoryNarrationTests(unittest.TestCase):
    def test_fingerprint_matches_the_website(self):
        # Same value as src/lib/storyAudio.test.ts.
        self.assertEqual(ops.story_narration_fingerprint("Main doorway", "Carved in the 12th century."), "8fc5e3bc2d9aa1b8")

    def test_key_changes_when_text_changes(self):
        key = ops.story_narration_key("p1", "s1", "Main doorway", "Carved in the 12th century.")
        self.assertEqual(key, "places/p1/content/stories/s1.narration.8fc5e3bc2d9aa1b8.mp3")
        self.assertNotEqual(key, ops.story_narration_key("p1", "s1", "Main doorway", "Carved later."))


if __name__ == "__main__":
    unittest.main()
