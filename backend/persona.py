"""User persona: tracks learner profile across interactions, persisted per user_id."""
import json
import os
from dataclasses import dataclass, field


@dataclass
class UserPersona:
    session_id: str
    user_id: str = ""
    interaction_count: int = 0
    concepts_mentioned: list[str] = field(default_factory=list)
    papers_read: list[str] = field(default_factory=list)
    knowledge_level: str = "intermediate"

    def context_prompt(self) -> str:
        if self.interaction_count == 0:
            return ""
        parts = [f"Interaction #{self.interaction_count}."]
        if self.papers_read:
            parts.append(f"Papers read: {', '.join(self.papers_read[:3])}.")
        if self.concepts_mentioned:
            parts.append(f"Recent topics: {', '.join(self.concepts_mentioned[-6:])}.")
        return " ".join(parts)

    def record_interaction(self, user_msg: str, paper_title: str) -> None:
        self.interaction_count += 1
        if paper_title and paper_title not in self.papers_read:
            self.papers_read.append(paper_title)
        words = [w.strip("?.,'\"()[]") for w in user_msg.split() if len(w) > 5]
        self.concepts_mentioned.extend(words[:5])
        self.concepts_mentioned = self.concepts_mentioned[-30:]

    # ------------------------------------------------------------------
    # Persistence
    # ------------------------------------------------------------------

    def _path(self, parsed_dir: str) -> str:
        return os.path.join(parsed_dir, "users", self.user_id, "persona.json")

    def save(self, parsed_dir: str) -> None:
        if not self.user_id:
            return
        path = self._path(parsed_dir)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            json.dump({
                "user_id": self.user_id,
                "interaction_count": self.interaction_count,
                "concepts_mentioned": self.concepts_mentioned,
                "papers_read": self.papers_read,
                "knowledge_level": self.knowledge_level,
            }, f)

    @classmethod
    def load(cls, user_id: str, session_id: str, parsed_dir: str) -> "UserPersona":
        """Load persisted persona for user_id, or return a fresh one."""
        path = os.path.join(parsed_dir, "users", user_id, "persona.json")
        if os.path.exists(path):
            try:
                with open(path) as f:
                    data = json.load(f)
                return cls(
                    session_id=session_id,
                    user_id=user_id,
                    interaction_count=data.get("interaction_count", 0),
                    concepts_mentioned=data.get("concepts_mentioned", []),
                    papers_read=data.get("papers_read", []),
                    knowledge_level=data.get("knowledge_level", "intermediate"),
                )
            except Exception:
                pass
        return cls(session_id=session_id, user_id=user_id)
