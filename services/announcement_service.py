"""
Announcement Service for RCE Smart Outdoor LED Information Display Board
Handles persistence, validation, sanitization, priority tagging, and ordering
for campus digital signage notices.
"""

import os
import sqlite3
import re
import html
import json
import logging
from datetime import datetime
from contextlib import contextmanager

logger = logging.getLogger(__name__)

def get_db_path():
    """Resolves SQLite DB path dynamically for local development and Vercel serverless."""
    custom_path = os.getenv("DATABASE_PATH")
    if custom_path:
        return custom_path
    if os.getenv("VERCEL"):
        return os.path.join("/tmp", "weather_history.db")
    return os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "instance",
        "weather_history.db"
    )

DB_PATH = get_db_path()


def sanitize_text(text: str, max_length: int = 500) -> str:
    """Sanitizes plain text input, strips potential HTML tags and escapes special characters."""
    if not text:
        return ""
    # Strip HTML tags
    clean = re.sub(r"<[^>]*?>", "", str(text))
    # Escape HTML entities
    clean = html.escape(clean.strip())
    return clean[:max_length]


class AnnouncementService:
    def __init__(self, db_path=None):
        self.db_path = db_path or DB_PATH

    @contextmanager
    def _get_connection(self):
        os.makedirs(os.path.dirname(self.db_path), exist_ok=True)
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
        finally:
            conn.close()

    def get_all(self, active_only=False):
        """Retrieves announcements sorted by display order and priority."""
        query = "SELECT * FROM announcements"
        if active_only:
            query += " WHERE is_active = 1"
        query += " ORDER BY display_order ASC, id DESC"

        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(query)
            return [dict(r) for r in cursor.fetchall()]

    def get_by_id(self, announcement_id: int):
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM announcements WHERE id = ?", (announcement_id,))
            row = cursor.fetchone()
            return dict(row) if row else None

    def create(self, title: str, content: str, priority: str = "normal", is_active: bool = True):
        title_clean = sanitize_text(title, max_length=120)
        content_clean = sanitize_text(content, max_length=600)
        
        if not title_clean:
            raise ValueError("Announcement title cannot be empty")
        if not content_clean:
            raise ValueError("Announcement content cannot be empty")
            
        priority = priority.lower() if priority in ["normal", "high", "emergency"] else "normal"
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        with self._get_connection() as conn:
            cursor = conn.cursor()
            # Determine next display order
            cursor.execute("SELECT COALESCE(MAX(display_order), 0) + 1 FROM announcements")
            next_order = cursor.fetchone()[0]

            cursor.execute("""
                INSERT INTO announcements (title, content, priority, is_active, display_order, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (title_clean, content_clean, priority, 1 if is_active else 0, next_order, now_str, now_str))
            new_id = cursor.lastrowid
            conn.commit()

        self._sync_to_display_config()
        return self.get_by_id(new_id)

    def update(self, announcement_id: int, title: str = None, content: str = None, 
               priority: str = None, is_active: bool = None, display_order: int = None):
        existing = self.get_by_id(announcement_id)
        if not existing:
            raise ValueError(f"Announcement with ID {announcement_id} does not exist")

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        new_title = sanitize_text(title, 120) if title is not None else existing["title"]
        new_content = sanitize_text(content, 600) if content is not None else existing["content"]
        new_priority = priority.lower() if priority in ["normal", "high", "emergency"] else existing["priority"]
        new_active = (1 if is_active else 0) if is_active is not None else existing["is_active"]
        new_order = int(display_order) if display_order is not None else existing["display_order"]

        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                UPDATE announcements
                SET title = ?, content = ?, priority = ?, is_active = ?, display_order = ?, updated_at = ?
                WHERE id = ?
            """, (new_title, new_content, new_priority, new_active, new_order, now_str, announcement_id))
            conn.commit()

        self._sync_to_display_config()
        return self.get_by_id(announcement_id)

    def delete(self, announcement_id: int):
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("DELETE FROM announcements WHERE id = ?", (announcement_id,))
            conn.commit()
            deleted = cursor.rowcount > 0
        if deleted:
            self._sync_to_display_config()
        return deleted

    def toggle_active(self, announcement_id: int):
        existing = self.get_by_id(announcement_id)
        if not existing:
            raise ValueError(f"Announcement with ID {announcement_id} does not exist")

        new_state = 0 if existing["is_active"] else 1
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                UPDATE announcements SET is_active = ?, updated_at = ? WHERE id = ?
            """, (new_state, now_str, announcement_id))
            conn.commit()
        self._sync_to_display_config()
        return self.get_by_id(announcement_id)

    def reorder(self, order_map: list):
        """
        Reorders announcements based on an array of IDs: [id1, id2, id3]
        """
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._get_connection() as conn:
            cursor = conn.cursor()
            for rank, ann_id in enumerate(order_map, 1):
                cursor.execute("""
                    UPDATE announcements SET display_order = ?, updated_at = ? WHERE id = ?
                """, (rank, now_str, ann_id))
            conn.commit()
        self._sync_to_display_config()
        return self.get_all()

    def _sync_to_display_config(self):
        """Coordinates top active announcement with display_config for seamless LED screen synchronization."""
        try:
            active = self.get_all(active_only=True)
            top = active[0] if active else None
            now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute("SELECT settings_json FROM display_config WHERE id = 1")
                row = cursor.fetchone()
                if row:
                    try:
                        cfg = json.loads(row["settings_json"])
                    except Exception:
                        cfg = {}
                    if top:
                        cfg["main_title"] = top["title"]
                        cfg["announcement_text"] = top["content"]
                        cursor.execute("UPDATE display_config SET settings_json = ?, updated_at = ? WHERE id = 1",
                                       (json.dumps(cfg), now_str))
                        conn.commit()
        except Exception as e:
            logger.debug(f"Announcement to display config sync notice: {e}")


# Global singleton instance
announcement_service = AnnouncementService()
