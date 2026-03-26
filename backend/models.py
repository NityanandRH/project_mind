"""
models.py — ProjectMind Database Models
SQLAlchemy ORM definitions for all entities.
Import `db` from this module everywhere you need it.
"""

from datetime import datetime
from flask_sqlalchemy import SQLAlchemy
from werkzeug.security import generate_password_hash, check_password_hash
import uuid

db = SQLAlchemy()



# ══════════════════════════════════════════════════════════════════════════════
#  Authentication
# ══════════════════════════════════════════════════════════════════════════════

# class User(db.Model):
#     id = db.Column(db.Integer, primary_key=True)
#     username = db.Column(db.String(80), unique=True, nullable=False)
#     password_hash = db.Column(db.String(256), nullable=False)
#     token = db.Column(db.String(100), unique=True) # Used to keep users logged in
#
#     def set_password(self, password):
#         self.password_hash = generate_password_hash(password)
#
#     def check_password(self, password):
#         return check_password_hash(self.password_hash, password)

# ══════════════════════════════════════════════════════════════════════════════
#  PROJECT  —  top-level container for all work
# ══════════════════════════════════════════════════════════════════════════════

class Project(db.Model):
    __tablename__ = "projects"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    description = db.Column(db.Text, default="")
    goal = db.Column(db.Text, default="")   # high-level intent, stored from Planner tab
    status = db.Column(db.String(40), default="active")  # active | archived

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # ── Relationships ─────────────────────────────────────────────────────────
    members = db.relationship("Member", backref="project", cascade="all, delete-orphan", lazy="select")
    features = db.relationship("Feature", backref="project", cascade="all, delete-orphan", lazy="select")
    sprints = db.relationship("Sprint", backref="project", cascade="all, delete-orphan", lazy="select")
    planner_sessions = db.relationship("PlannerSession", backref="project", cascade="all, delete-orphan", lazy="select")

    def to_dict(self, include_counts=True):
        data = {
            "id":          self.id,
            "name":        self.name,
            "description": self.description,
            "goal":        self.goal,
            "status":      self.status,
            "created_at":  self.created_at.isoformat(),
            "updated_at":  self.updated_at.isoformat(),
        }
        if include_counts:
            data["member_count"] = len(self.members)
            data["feature_count"] = len(self.features)
            data["sprint_count"] = len(self.sprints)
        return data

    def __repr__(self):
        return f"<Project {self.id}: {self.name}>"


# ══════════════════════════════════════════════════════════════════════════════
#  MEMBER  —  team member assigned to a project
# ══════════════════════════════════════════════════════════════════════════════

class Member(db.Model):
    __tablename__ = "members"

    id = db.Column(db.Integer,     primary_key=True)
    project_id = db.Column(db.Integer,     db.ForeignKey("projects.id"), nullable=False)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(150), default="")
    avatar = db.Column(db.String(10),  default="")   # emoji or initials for UI display
    role = db.Column(db.String(60),  default="Developer")
    # Owner | Developer | Designer | QA | Stakeholder | Manager

    skills = db.Column(db.Text, default="")
    # comma-separated e.g. "python,react,devops" — used by AI assignee suggester

    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    # ── Back-references (stories/tasks assigned to this member) ───────────────
    assigned_stories = db.relationship("Story", foreign_keys="Story.assignee_id", backref="assignee_member", lazy="dynamic")
    assigned_tasks = db.relationship("Task",  foreign_keys="Task.assignee_id",  backref="assignee_member_task", lazy="dynamic")

    def to_dict(self):
        return {
            "id":         self.id,
            "project_id": self.project_id,
            "name":       self.name,
            "email":      self.email,
            "avatar":     self.avatar,
            "role":       self.role,
            "skills":     self.skills,
            "created_at": self.created_at.isoformat(),
        }

    def __repr__(self):
        return f"<Member {self.id}: {self.name} ({self.role})>"


# ══════════════════════════════════════════════════════════════════════════════
#  SPRINT  —  time-boxed iteration (optional — stories can exist without one)
# ══════════════════════════════════════════════════════════════════════════════

class Sprint(db.Model):
    __tablename__ = "sprints"

    id = db.Column(db.Integer,     primary_key=True)
    project_id = db.Column(db.Integer,     db.ForeignKey("projects.id"), nullable=False)
    name = db.Column(db.String(100), nullable=False)
    goal = db.Column(db.Text,        default="")
    start_date = db.Column(db.String(20),  default="")   # ISO date string e.g. "2024-02-01"
    end_date = db.Column(db.String(20),  default="")
    status  = db.Column(db.String(20),  default="planned")   # planned | active | completed

    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    # ── Stories inside this sprint ────────────────────────────────────────────
    stories = db.relationship("Story", backref="sprint", lazy="select")

    def to_dict(self):
        total_points = sum(s.story_points or 0 for s in self.stories)
        done_points  = sum(s.story_points or 0 for s in self.stories if s.status == "done")
        return {
            "id":           self.id,
            "project_id":   self.project_id,
            "name":         self.name,
            "goal":         self.goal,
            "start_date":   self.start_date,
            "end_date":     self.end_date,
            "status":       self.status,
            "created_at":   self.created_at.isoformat(),
            "story_count":  len(self.stories),
            "total_points": total_points,
            "done_points":  done_points,
            "velocity_pct": round(done_points / total_points * 100) if total_points else 0,
        }

    def __repr__(self):
        return f"<Sprint {self.id}: {self.name} [{self.status}]>"


# ══════════════════════════════════════════════════════════════════════════════
#  FEATURE  —  large slice of work, groups related stories
# ══════════════════════════════════════════════════════════════════════════════

class Feature(db.Model):
    __tablename__ = "features"

    id = db.Column(db.Integer,     primary_key=True)
    project_id = db.Column(db.Integer,     db.ForeignKey("projects.id"), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text,        default="")

    priority = db.Column(db.String(20), default="medium")
    # critical | high | medium | low

    status = db.Column(db.String(30), default="backlog")
    # backlog | in_progress | done | cancelled

    moscow = db.Column(db.String(10), default="should")
    # must | should | could | wont  — set by AI planner, editable by user

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # ── Stories inside this feature ───────────────────────────────────────────
    stories = db.relationship("Story", backref="feature", cascade="all, delete-orphan", lazy="select")

    def to_dict(self, include_stories=False):
        total = len(self.stories)
        done = sum(1 for s in self.stories if s.status == "done")
        data = {
            "id":           self.id,
            "project_id":   self.project_id,
            "title":        self.title,
            "description":  self.description,
            "priority":     self.priority,
            "status":       self.status,
            "moscow":       self.moscow,
            "created_at":   self.created_at.isoformat(),
            "updated_at":   self.updated_at.isoformat(),
            "story_count":  total,
            "done_count":   done,
            "progress_pct": round(done / total * 100) if total else 0,
        }
        if include_stories:
            data["stories"] = [s.to_dict() for s in self.stories]
        return data

    def __repr__(self):
        return f"<Feature {self.id}: {self.title}>"


# ══════════════════════════════════════════════════════════════════════════════
#  STORY  —  user story, the primary unit on the Kanban board
# ══════════════════════════════════════════════════════════════════════════════

class Story(db.Model):
    __tablename__ = "stories"

    id = db.Column(db.Integer,     primary_key=True)
    feature_id = db.Column(db.Integer,     db.ForeignKey("features.id"), nullable=False)
    sprint_id = db.Column(db.Integer,     db.ForeignKey("sprints.id"),  nullable=True)
    assignee_id = db.Column(db.Integer,     db.ForeignKey("members.id"),  nullable=True)

    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default="")
    acceptance_criteria = db.Column(db.Text, default="")   # populated by AI or manually

    status = db.Column(db.String(30), default="backlog")
    # backlog | todo | in_progress | review | done

    priority = db.Column(db.String(20), default="medium")
    # critical | high | medium | low

    story_points = db.Column(db.Integer, default=0)   # Fibonacci: 1,2,3,5,8,13
    labels = db.Column(db.Text,    default="")  # comma-separated e.g. "frontend,auth,bug"

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # ── Tasks inside this story ───────────────────────────────────────────────
    tasks = db.relationship("Task",   backref="story",    cascade="all, delete-orphan", lazy="select")
    assignee = db.relationship("Member", foreign_keys=[assignee_id], lazy="select")

    def to_dict(self, include_tasks=False):
        task_count = len(self.tasks)
        done_task_count = sum(1 for t in self.tasks if t.status == "done")
        data = {
            "id":                   self.id,
            "feature_id":           self.feature_id,
            "sprint_id":            self.sprint_id,
            "assignee_id":          self.assignee_id,
            "assignee_name":        self.assignee.name if self.assignee else None,
            "title":                self.title,
            "description":          self.description,
            "acceptance_criteria":  self.acceptance_criteria,
            "status":               self.status,
            "priority":             self.priority,
            "story_points":         self.story_points,
            "labels":               self.labels,
            "task_count":           task_count,
            "done_task_count":      done_task_count,
            "task_progress_pct":    round(done_task_count / task_count * 100) if task_count else 0,
            "created_at":           self.created_at.isoformat(),
            "updated_at":           self.updated_at.isoformat(),
        }
        if include_tasks:
            data["tasks"] = [t.to_dict() for t in self.tasks]
        return data

    def __repr__(self):
        return f"<Story {self.id}: {self.title} [{self.status}]>"


# ══════════════════════════════════════════════════════════════════════════════
#  TASK  —  concrete unit of work inside a story
# ══════════════════════════════════════════════════════════════════════════════

class Task(db.Model):
    __tablename__ = "tasks"

    id = db.Column(db.Integer,     primary_key=True)
    story_id = db.Column(db.Integer,     db.ForeignKey("stories.id"),  nullable=False)
    assignee_id = db.Column(db.Integer,     db.ForeignKey("members.id"),  nullable=True)

    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text,        default="")

    status = db.Column(db.String(30), default="todo")
    # todo | in_progress | review | done | blocked

    estimate_h = db.Column(db.Float, default=0.0)   # estimated hours
    actual_h = db.Column(db.Float, default=0.0)   # hours logged — used by Insights tab

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    assignee = db.relationship("Member", foreign_keys=[assignee_id], lazy="select")

    def to_dict(self):
        over_estimate = (
            round(self.actual_h - self.estimate_h, 1)
            if self.estimate_h and self.actual_h > self.estimate_h
            else 0
        )
        return {
            "id":            self.id,
            "story_id":      self.story_id,
            "assignee_id":   self.assignee_id,
            "assignee_name": self.assignee.name if self.assignee else None,
            "title":         self.title,
            "description":   self.description,
            "status":        self.status,
            "estimate_h":    self.estimate_h,
            "actual_h":      self.actual_h,
            "over_estimate": over_estimate,   # > 0 means task ran over — surfaced in Insights
            "created_at":    self.created_at.isoformat(),
            "updated_at":    self.updated_at.isoformat(),
        }

    def __repr__(self):
        return f"<Task {self.id}: {self.title} [{self.status}]>"


# ══════════════════════════════════════════════════════════════════════════════
#  PLANNER SESSION  —  persists Planner tab chat history
# ══════════════════════════════════════════════════════════════════════════════

class PlannerSession(db.Model):
    __tablename__ = "planner_sessions"

    id = db.Column(db.Integer,     primary_key=True)
    project_id = db.Column(db.Integer,     db.ForeignKey("projects.id"), nullable=True)
    # nullable — sessions can exist before being linked to a project

    title = db.Column(db.String(200), default="Untitled Plan")
    messages = db.Column(db.Text,        default="[]")
    # JSON array: [{"role": "user"|"assistant", "content": "..."}]

    imported = db.Column(db.Boolean, default=False)
    # True once the plan has been imported to the Board tab

    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def to_dict(self, include_messages=True):
        import json
        data = {
            "id":         self.id,
            "project_id": self.project_id,
            "title":      self.title,
            "imported":   self.imported,
            "created_at": self.created_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
        }
        if include_messages:
            try:
                data["messages"] = json.loads(self.messages)
            except Exception:
                data["messages"] = []
        return data

    def __repr__(self):
        return f"<PlannerSession {self.id}: {self.title}>"
