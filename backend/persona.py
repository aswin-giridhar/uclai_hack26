"""User persona: tracks learner profile across interactions within a session."""
from dataclasses import dataclass, field


@dataclass
class UserPersona:
    session_id: str
    interaction_count: int = 0
    concepts_mentioned: list[str] = field(default_factory=list)
    papers_read: list[str] = field(default_factory=list)
    knowledge_level: str = "intermediate"

    def context_prompt(self) -> str:
        """Short context string injected into every agent message."""
        if self.interaction_count == 0:
            return ""
        parts = [f"Interaction #{self.interaction_count}."]
        if self.papers_read:
            parts.append(f"Papers read: {', '.join(self.papers_read[:3])}.")
        if self.concepts_mentioned:
            recent = self.concepts_mentioned[-6:]
            parts.append(f"Recent topics: {', '.join(recent)}.")
        return " ".join(parts)

    def record_interaction(self, user_msg: str, paper_title: str) -> None:
        self.interaction_count += 1
        if paper_title and paper_title not in self.papers_read:
            self.papers_read.append(paper_title)
        # Simple keyword extraction: words longer than 5 chars
        words = [w.strip("?.,'\"()[]") for w in user_msg.split() if len(w) > 5]
        self.concepts_mentioned.extend(words[:5])
        self.concepts_mentioned = self.concepts_mentioned[-30:]  # keep last 30
