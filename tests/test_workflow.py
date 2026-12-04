"""End-to-end tests for EventShield Workflow v3 backend."""

from __future__ import annotations

import shutil
import sqlite3
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.db import utc_iso, utc_now
from app.main import create_app


class EventShieldWorkflowTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = Path(tempfile.mkdtemp(prefix="eventshield_test_"))
        self.settings = Settings(
            db_path=self.tmpdir / "test.db",
            upload_dir=self.tmpdir / "uploads",
            secret_key="test-authority-secret",
            enable_background_scheduler=False,
            track_rate_limit_per_min=100,
        )
        self.app = create_app(self.settings)
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        self.client.close()
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def _login(self, actor_id: str, pin: str) -> dict[str, str]:
        res = self.client.post("/api/auth/login", json={"actor_id": actor_id, "pin": pin})
        self.assertEqual(res.status_code, 200, res.text)
        token = res.json()["access_token"]
        return {"Authorization": f"Bearer {token}"}

    def test_awaiting_period_is_2_minutes(self) -> None:
        res = self.client.get("/api/config/timers")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["t_feedback_seconds"], 120)
        self.assertEqual(data["t_review_seconds"], 120)

    def test_full_p2_lifecycle_privacy_and_advisory_feedback(self) -> None:
        cmd_h = self._login("cmd_lead", "1111")
        vol1_h = self._login("vol_1", "2222")
        vol2_h = self._login("vol_2", "2222")
        med_h = self._login("dept_med", "3333")

        # 1. QR reporter submits ticket (GATE_3, MEDICAL, MEDIUM -> 25+25=50 -> P2)
        old_device_ts = utc_iso(utc_now() - timedelta(minutes=2))
        ticket_id = "tk_reporter_1234567890abcdef"
        res = self.client.post(
            "/api/tickets",
            json={
                "id": ticket_id,
                "type": "MEDICAL",
                "severity": "MEDIUM",
                "zone": "GATE_3",
                "landmark": "Near Gate 3 water kiosk",
                "description": "Visitor fainted due to heat",
                "ts_device": old_device_ts,
                "source": "QR",
                "packet_id": "pkt_unique_001",
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        ack = res.json()
        self.assertTrue(ack["ack"])
        self.assertFalse(ack["duplicate_packet"])
        self.assertEqual(ack["priority"], "P2")
        self.assertEqual(ack["status"], "ASSIGNED")
        self.assertEqual(ack["assigned_to"], "vol_1")
        self.assertTrue(ack["received_late"])

        # Idempotent retry of same packet_id
        retry = self.client.post(
            "/api/tickets",
            json={
                "id": ticket_id,
                "type": "MEDICAL",
                "severity": "MEDIUM",
                "zone": "GATE_3",
                "ts_device": old_device_ts,
                "source": "QR",
                "packet_id": "pkt_unique_001",
            },
        )
        self.assertEqual(retry.status_code, 201)
        self.assertTrue(retry.json()["duplicate_packet"])

        # 2. Attach contact phone + photo later over LAN/internet
        c_res = self.client.post(
            f"/api/tickets/{ticket_id}/attachments/contact",
            json={"contact_phone": "+91-99999-12345"},
        )
        self.assertEqual(c_res.status_code, 200)

        p_res = self.client.post(
            f"/api/tickets/{ticket_id}/attachments/media",
            data={"kind": "photo"},
            files={"file": ("scene.jpg", b"fake-jpeg-bytes", "image/jpeg")},
        )
        self.assertEqual(p_res.status_code, 200)

        # Privacy check: Commander and assigned vol_1 see contact_ref; unassigned vol_2 and public /track do not
        self.assertEqual(
            self.client.get(f"/api/tickets/{ticket_id}", headers=cmd_h).json()["contact_ref"],
            "+91-99999-12345",
        )
        self.assertEqual(
            self.client.get(f"/api/tickets/{ticket_id}", headers=vol1_h).json()["contact_ref"],
            "+91-99999-12345",
        )
        self.assertIsNone(
            self.client.get(f"/api/tickets/{ticket_id}", headers=vol2_h).json()["contact_ref"]
        )
        track = self.client.get(f"/api/track/{ticket_id}").json()
        self.assertEqual(track["status_label"], "A volunteer is on the way")
        self.assertNotIn("contact_ref", track)
        self.assertNotIn("assigned_to", track)

        # 3. Volunteer accepts & adds on-site notes
        acc = self.client.post(f"/api/tickets/{ticket_id}/accept", headers=vol1_h)
        self.assertEqual(acc.status_code, 200)
        self.assertEqual(acc.json()["status"], "ACCEPTED")

        note = self.client.post(
            f"/api/tickets/{ticket_id}/notes",
            headers=vol1_h,
            json={"notes": "Visitor conscious, needs ORS & shade"},
        )
        self.assertEqual(note.status_code, 200)

        # 4. Commander verifies & dispatches internal MEDICAL
        ver = self.client.post(f"/api/tickets/{ticket_id}/verify", headers=cmd_h, json={})
        self.assertEqual(ver.status_code, 200)
        self.assertEqual(ver.json()["status"], "VERIFIED")
        self.assertEqual(ver.json()["departments"], ["MEDICAL"])

        dsp = self.client.post(
            f"/api/tickets/{ticket_id}/dispatch",
            headers=cmd_h,
            json={"mode": "DEMO"},
        )
        self.assertEqual(dsp.status_code, 200)
        self.assertEqual(dsp.json()["status"], "DISPATCHED")
        self.assertEqual(self.client.get(f"/api/track/{ticket_id}").json()["status_label"], "Help requested")

        # 5. Internal MEDICAL confirms receipt
        conf = self.client.post(
            f"/api/tickets/{ticket_id}/departments/MEDICAL/confirm",
            headers=med_h,
            json={"label": "REAL", "notes": "Medic team en route"},
        )
        self.assertEqual(conf.status_code, 200)
        self.assertEqual(conf.json()["status"], "DEPT_CONFIRMED")
        self.assertEqual(self.client.get(f"/api/track/{ticket_id}").json()["status_label"], "Help confirmed")

        # 6. Volunteer submits resolution proof -> AWAITING_REVIEW (with 2-min deadline)
        resv = self.client.post(
            f"/api/tickets/{ticket_id}/resolve",
            headers=vol1_h,
            json={"notes": "Treated at medical tent and hydrated"},
        )
        self.assertEqual(resv.status_code, 200)
        resv_data = resv.json()
        self.assertEqual(resv_data["status"], "AWAITING_REVIEW")
        self.assertIsNotNone(resv_data["time_taken_seconds"])

        # 7. Reporter gives advisory feedback -> NEVER changes state (Rule C2)
        fb = self.client.post(
            f"/api/track/{ticket_id}/feedback",
            json={"choice": "NO_STILL_NEED_HELP", "comment": "Still dizzy"},
        )
        self.assertEqual(fb.status_code, 200)
        self.assertEqual(fb.json()["status"], "AWAITING_REVIEW")
        detail = self.client.get(f"/api/tickets/{ticket_id}", headers=cmd_h).json()
        self.assertTrue(detail["needs_attention"])
        self.assertEqual(detail["status"], "AWAITING_REVIEW")

        # 8. Commander closes ticket -> locked
        cls = self.client.post(
            f"/api/tickets/{ticket_id}/close",
            headers=cmd_h,
            json={"close_reason": "RESOLVED", "reason": "Confirmed stable with medical"},
        )
        self.assertEqual(cls.status_code, 200)
        self.assertEqual(cls.json()["status"], "CLOSED")
        self.assertTrue(cls.json()["locked"])

    def test_p1_critical_fast_path_war_room_observer_and_112_handoff(self) -> None:
        cmd_h = self._login("cmd_lead", "1111")
        vol2_h = self._login("vol_2", "2222")

        # MAIN_STAGE has AMBER (+5); URGENT (45) + STAMPEDE_RISK (30) + 5 = 80 -> P1 critical
        res = self.client.post(
            "/api/tickets",
            json={
                "id": "tk_p1_stampede_1234567890",
                "type": "STAMPEDE_RISK",
                "severity": "URGENT",
                "zone": "MAIN_STAGE",
                "landmark": "Front barrier left",
                "description": "Heavy crowd surge near front barrier",
                "source": "QR",
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        ack = res.json()
        self.assertEqual(ack["priority"], "P1")
        self.assertTrue(ack["critical"])
        self.assertEqual(ack["level"], 2)
        self.assertIsNotNone(ack["war_room_id"])

        tid = ack["ticket_id"]

        # Critical fast path: commander verifies BEFORE volunteer accepts
        ver = self.client.post(
            f"/api/tickets/{tid}/verify",
            headers=cmd_h,
            json={"departments": ["POLICE", "MEDICAL"]},
        )
        self.assertEqual(ver.status_code, 200, ver.text)
        self.assertEqual(ver.json()["status"], "VERIFIED")

        dsp = self.client.post(f"/api/tickets/{tid}/dispatch", headers=cmd_h, json={"mode": "DEMO"})
        self.assertEqual(dsp.status_code, 200)
        police_msg = dsp.json()["dept_status"]["POLICE"]["message"]
        self.assertIn("Request sent to Police (DEMO)", police_msg)
        self.assertNotIn("Police dispatched", police_msg)

        # 112 handoff card + logging EXTERNAL_HANDOFF
        card = self.client.get(f"/api/tickets/{tid}/handoff-card", headers=cmd_h)
        self.assertEqual(card.status_code, 200)
        self.assertEqual(card.json()["official_channel"], "112")

        ho = self.client.post(
            f"/api/tickets/{tid}/handoff-112",
            headers=cmd_h,
            json={
                "caller": "Commander Lead",
                "reference_number": "112-REF-991",
                "outcome": "Police unit acknowledged via 112",
                "confirm_departments": ["POLICE"],
            },
        )
        self.assertEqual(ho.status_code, 200)
        # Still DISPATCHED until MEDICAL also confirms
        self.assertEqual(ho.json()["status"], "DISPATCHED")

        # War Room: responder posts encrypted chat & offline ROOM_UPDATE; observer sees timeline only
        msg_res = self.client.post(
            f"/api/tickets/{tid}/war-room/messages",
            headers=vol2_h,
            json={"ciphertext": "ENC_BASE64_PAYLOAD_1", "iv": "iv123", "key_id": "event-group-v1"},
        )
        self.assertEqual(msg_res.status_code, 201)

        obs_link = self.client.post(
            f"/api/tickets/{tid}/war-room/observer-link",
            headers=cmd_h,
            json={"label": "Police Liaison", "ttl_seconds": 600},
        )
        self.assertEqual(obs_link.status_code, 200)
        obs_token = obs_link.json()["token"]

        obs_view = self.client.get(f"/api/tickets/{tid}/war-room?observer_token={obs_token}")
        self.assertEqual(obs_view.status_code, 200)
        self.assertTrue(obs_view.json()["chat_redacted_for_observer"])
        self.assertEqual(obs_view.json()["chat_messages"], [])
        self.assertGreaterEqual(len(obs_view.json()["timeline"]), 1)

        # Commander sees encrypted chat
        cmd_view = self.client.get(f"/api/tickets/{tid}/war-room", headers=cmd_h)
        self.assertEqual(len(cmd_view.json()["chat_messages"]), 1)

        # Confirm MEDICAL -> DEPT_CONFIRMED -> resolve -> close -> observer token invalidated
        self.client.post(
            f"/api/tickets/{tid}/departments/MEDICAL/confirm",
            headers=cmd_h,
            json={"label": "MANUAL"},
        )
        self.client.post(
            f"/api/tickets/{tid}/resolve",
            headers=cmd_h,
            json={"notes": "Crowd dispersed safely"},
        )
        self.client.post(
            f"/api/tickets/{tid}/close",
            headers=cmd_h,
            json={"close_reason": "RESOLVED"},
        )

        # Observer link must now fail because War Room closed
        obs_after = self.client.get(f"/api/tickets/{tid}/war-room?observer_token={obs_token}")
        self.assertEqual(obs_after.status_code, 401)

        # Re-open ticket -> level +1 (L2 -> L3), same room_id re-opened
        reopen = self.client.post(
            f"/api/tickets/{tid}/reopen",
            headers=cmd_h,
            json={"reason": "Crowd surging again"},
        )
        self.assertEqual(reopen.status_code, 200)
        self.assertEqual(reopen.json()["level"], 3)
        self.assertEqual(reopen.json()["reopen_count"], 1)
        self.assertEqual(reopen.json()["status"], "ASSIGNED")
        reopened_room = self.client.get(f"/api/tickets/{tid}/war-room", headers=cmd_h).json()
        self.assertEqual(reopened_room["room_id"], ack["war_room_id"])
        self.assertEqual(reopened_room["room_status"], "OPEN")

    def test_timers_escalation_and_2_min_awaiting_review(self) -> None:
        cmd_h = self._login("cmd_lead", "1111")
        vol1_h = self._login("vol_1", "2222")
        scheduler = self.app.state.scheduler

        # Create P3 ticket in GATE_3 (LOW=10 + LOST_PERSON=5 = 15 -> P3)
        res = self.client.post(
            "/api/tickets",
            json={
                "id": "tk_timer_test_1234567890",
                "type": "LOST_PERSON",
                "severity": "LOW",
                "zone": "GATE_3",
                "source": "QR",
            },
        )
        tid = res.json()["ticket_id"]
        self.assertEqual(res.json()["assigned_to"], "vol_1")

        # Advance time by 6 minutes -> T_ACCEPT (5 min for P3) expires -> NO_REPLY -> reassign to next volunteer (vol_3 in FOOD_COURT)
        t1 = utc_now() + timedelta(minutes=6)
        out1 = scheduler.process_due_timers(now=t1)
        self.assertEqual(out1["t_accept_expired"], 1)
        detail1 = self.client.get(f"/api/tickets/{tid}", headers=cmd_h).json()
        self.assertEqual(detail1["miss_count"], 1)
        self.assertEqual(detail1["assigned_to"], "vol_3")
        self.assertEqual(detail1["level"], 0)

        # Advance another 6 minutes -> 2nd miss -> level +1 (L1)
        t2 = t1 + timedelta(minutes=6)
        out2 = scheduler.process_due_timers(now=t2)
        self.assertEqual(out2["t_accept_expired"], 1)
        detail2 = self.client.get(f"/api/tickets/{tid}", headers=cmd_h).json()
        self.assertEqual(detail2["miss_count"], 2)
        self.assertEqual(detail2["level"], 1)

        # Volunteer 1 accepts, commander verifies & dispatches, confirms, resolves -> AWAITING_REVIEW
        # First reassign or let commander accept on behalf
        self.client.post(f"/api/tickets/{tid}/accept", headers=cmd_h)
        self.client.post(f"/api/tickets/{tid}/verify", headers=cmd_h, json={})
        self.client.post(f"/api/tickets/{tid}/dispatch", headers=cmd_h, json={"mode": "DEMO"})
        self.client.post(
            f"/api/tickets/{tid}/departments/OTHER/confirm",
            headers=cmd_h,
            json={"label": "DEMO"},
        )
        resolved = self.client.post(
            f"/api/tickets/{tid}/resolve",
            headers=cmd_h,
            json={"notes": "Child reunited with family"},
        ).json()
        self.assertEqual(resolved["status"], "AWAITING_REVIEW")

        # At +90 seconds (< 2 mins): awaiting review timers must NOT have fired
        out_90s = scheduler.process_due_timers(now=utc_now() + timedelta(seconds=90))
        self.assertEqual(out_90s["t_feedback_expired"], 0)
        self.assertEqual(out_90s["t_review_expired"], 0)

        # At +125 seconds (> 2 mins): T_FEEDBACK logs FEEDBACK_NONE and T_REVIEW reminds commander & level +1
        out_125s = scheduler.process_due_timers(now=utc_now() + timedelta(seconds=125))
        self.assertEqual(out_125s["t_feedback_expired"], 1)
        self.assertEqual(out_125s["t_review_expired"], 1)
        detail_after = self.client.get(f"/api/tickets/{tid}", headers=cmd_h).json()
        actions = [e["action"] for e in detail_after["event_log"]]
        self.assertIn("FEEDBACK_NONE", actions)
        self.assertEqual(detail_after["level"], 2)

    def test_duplicate_detection_merge_and_append_only_event_log(self) -> None:
        cmd_h = self._login("cmd_lead", "1111")

        t1 = self.client.post(
            "/api/tickets",
            json={
                "id": "tk_dup_parent_123456789",
                "type": "CROWD",
                "severity": "MEDIUM",
                "zone": "FOOD_COURT",
                "source": "QR",
            },
        ).json()["ticket_id"]

        t2_res = self.client.post(
            "/api/tickets",
            json={
                "id": "tk_dup_child_1234567890",
                "type": "STAMPEDE_RISK",
                "severity": "MEDIUM",
                "zone": "FOOD_COURT",
                "source": "QR",
            },
        ).json()
        t2 = t2_res["ticket_id"]
        self.assertIn(t1, t2_res["possible_duplicates"])

        merge = self.client.post(
            f"/api/tickets/{t2}/merge-duplicate",
            headers=cmd_h,
            json={"parent_ticket_id": t1, "reason": "Same crowd surge"},
        )
        self.assertEqual(merge.status_code, 200)
        self.assertEqual(merge.json()["close_reason"], "DUPLICATE_MERGED")

        # Child tracking ID follows parent's live status
        child_track = self.client.get(f"/api/track/{t2}").json()
        self.assertEqual(child_track["followed_ticket_id"], t1)

        # Append-only trigger check on event_log
        with self.app.state.db.connection() as conn:
            with self.assertRaises(sqlite3.DatabaseError):
                conn.execute("UPDATE event_log SET action = 'TAMPERED' WHERE ticket_id = ?", (t1,))
            with self.assertRaises(sqlite3.DatabaseError):
                conn.execute("DELETE FROM event_log WHERE ticket_id = ?", (t1,))

        # Analytics summary check
        analytics = self.client.get("/api/analytics/summary", headers=cmd_h)
        self.assertEqual(analytics.status_code, 200)
        self.assertEqual(analytics.json()["duplicates"]["total_merged"], 1)
        self.assertEqual(analytics.json()["totals"]["total_tickets"], 2)

    def test_t_dept_fallback_false_alarm_volunteer_ticket_and_websocket(self) -> None:
        cmd_h = self._login("cmd_lead", "1111")
        vol1_h = self._login("vol_1", "2222")
        cmd_token = cmd_h["Authorization"].split(" ", 1)[1]
        scheduler = self.app.state.scheduler

        # Unauthenticated VOLUNTEER-source ticket must be rejected
        unauth = self.client.post(
            "/api/tickets",
            json={
                "id": "tk_vol_unauth_1234567890",
                "type": "FIRE_SMOKE",
                "severity": "MEDIUM",
                "zone": "BACKSTAGE",
                "source": "VOLUNTEER",
            },
        )
        self.assertEqual(unauth.status_code, 403)

        # Authenticated volunteer raises ticket (MEDIUM 25 + FIRE_SMOKE 30 = 55 -> P2)
        t_res = self.client.post(
            "/api/tickets",
            headers=vol1_h,
            json={
                "id": "tk_vol_fire_123456789012",
                "type": "FIRE_SMOKE",
                "severity": "MEDIUM",
                "zone": "BACKSTAGE",
                "landmark": "Generator panel",
                "source": "VOLUNTEER",
            },
        )
        self.assertEqual(t_res.status_code, 201)
        tid = t_res.json()["ticket_id"]

        # Commander opens War Room manually (P2) and connects over WebSocket
        room = self.client.post(f"/api/tickets/{tid}/war-room/open", headers=cmd_h).json()
        room_id = room["room_id"]
        with self.client.websocket_connect(f"/ws/war-room/{room_id}?token={cmd_token}") as ws:
            self.client.post(
                f"/api/tickets/{tid}/war-room/messages",
                headers=vol1_h,
                json={"ciphertext": "ENC_WS_MSG", "is_offline_packet": True},
            )
            ws_msg = ws.receive_json()
            self.assertEqual(ws_msg["event"], "ROOM_UPDATE")
            self.assertEqual(ws_msg["data"]["ciphertext"], "ENC_WS_MSG")

        # Accept, verify, dispatch -> test T_DEPT 3-stage fallback (SMS -> CALL -> 112 L3)
        self.client.post(f"/api/tickets/{tid}/accept", headers=cmd_h)
        self.client.post(f"/api/tickets/{tid}/verify", headers=cmd_h, json={})
        self.client.post(f"/api/tickets/{tid}/dispatch", headers=cmd_h, json={"mode": "DEMO"})

        t = utc_now() + timedelta(minutes=6)
        scheduler.process_due_timers(now=t)
        t += timedelta(minutes=6)
        scheduler.process_due_timers(now=t)
        t += timedelta(minutes=6)
        scheduler.process_due_timers(now=t)

        detail = self.client.get(f"/api/tickets/{tid}", headers=cmd_h).json()
        self.assertEqual(detail["level"], 3)
        self.assertEqual(detail["dept_status"]["FIRE"]["fallback_stage"], "HANDOFF_112")

        # FALSE_ALARM close requires reason text
        bad_close = self.client.post(
            f"/api/tickets/{tid}/close",
            headers=cmd_h,
            json={"close_reason": "FALSE_ALARM"},
        )
        self.assertEqual(bad_close.status_code, 400)

        good_close = self.client.post(
            f"/api/tickets/{tid}/close",
            headers=cmd_h,
            json={"close_reason": "FALSE_ALARM", "reason": "Steam from stage fogger"},
        )
        self.assertEqual(good_close.status_code, 200)
        self.assertEqual(good_close.json()["close_reason"], "FALSE_ALARM")


if __name__ == "__main__":
    unittest.main()
