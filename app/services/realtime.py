"""In-process WebSocket LAN Relay & Realtime broadcast manager (Level 2 offline + online)."""

from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Any

from fastapi import WebSocket


class RealtimeHub:
    """Manages WebSocket subscribers for dashboard alerts and per-ticket War Rooms."""

    def __init__(self) -> None:
        self._dashboard_clients: set[WebSocket] = set()
        self._room_clients: dict[str, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def connect_dashboard(self, ws: WebSocket) -> None:
        self._loop = asyncio.get_running_loop()
        await ws.accept()
        async with self._lock:
            self._dashboard_clients.add(ws)

    async def disconnect_dashboard(self, ws: WebSocket) -> None:
        async with self._lock:
            self._dashboard_clients.discard(ws)

    async def connect_room(self, room_id: str, ws: WebSocket) -> None:
        self._loop = asyncio.get_running_loop()
        await ws.accept()
        async with self._lock:
            self._room_clients[room_id].add(ws)

    async def disconnect_room(self, room_id: str, ws: WebSocket) -> None:
        async with self._lock:
            self._room_clients[room_id].discard(ws)

    async def broadcast_dashboard(self, event_type: str, data: dict[str, Any]) -> None:
        payload = {"event": event_type, "data": data}
        async with self._lock:
            clients = list(self._dashboard_clients)
        stale: list[WebSocket] = []
        for ws in clients:
            try:
                await ws.send_json(payload)
            except Exception:
                stale.append(ws)
        if stale:
            async with self._lock:
                for ws in stale:
                    self._dashboard_clients.discard(ws)

    async def broadcast_room(self, room_id: str, event_type: str, data: dict[str, Any]) -> None:
        payload = {"event": event_type, "room_id": room_id, "data": data}
        async with self._lock:
            clients = list(self._room_clients.get(room_id, set()))
        stale: list[WebSocket] = []
        for ws in clients:
            try:
                await ws.send_json(payload)
            except Exception:
                stale.append(ws)
        if stale:
            async with self._lock:
                for ws in stale:
                    self._room_clients[room_id].discard(ws)

    def fire_and_forget(self, coro: Any) -> None:
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(coro)
            return
        except RuntimeError:
            pass

        if self._loop is not None and self._loop.is_running():
            asyncio.run_coroutine_threadsafe(coro, self._loop)
            return

        if hasattr(coro, "close"):
            coro.close()
