import os
import json
from datetime import datetime
from flask import Flask, request, jsonify
from flask_cors import CORS
import uuid
from flask_sqlalchemy import SQLAlchemy
from dotenv import load_dotenv
from models import db, Project, Member, Sprint, Feature, Story, Task, PlannerSession
from agents import run_planner_crew, run_board_action, run_insights_crew, run_retro_crew
# from functools import wraps
from flask import send_from_directory

load_dotenv()

app = Flask(__name__)
CORS(app, origins="*")

# ── Database Config ────────────────────────────────────────────────────────────
app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///database.db"
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
db.init_app(app)


# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — AUTHENTICATION
# ══════════════════════════════════════════════════════════════════════════════

# @app.route("/api/signup", methods=["POST"])
# def signup():
#     data = request.json
#     username = data.get("username")
#     password = data.get("password")
#
#     # Check if user already exists
#     if User.query.filter_by(username=username).first():
#         return jsonify({"error": "Username already taken"}), 400
#
#     # Create new user
#     user = User(username=username)
#     user.set_password(password)
#     db.session.add(user)
#     db.session.commit()
#
#     return jsonify({"message": "User created successfully"}), 201


# @app.route("/api/login", methods=["POST"])
# def login():
#     data = request.json
#     username = data.get("username")
#     password = data.get("password")
#
#     user = User.query.filter_by(username=username).first()
#
#     # Check if user exists and password is correct
#     if user and user.check_password(password):
#         # Generate a new random access token
#         user.token = uuid.uuid4().hex
#         db.session.commit()
#
#         return jsonify({
#             "message": "Login successful",
#             "token": user.token,
#             "username": user.username
#         }), 200
#
#     return jsonify({"error": "Invalid username or password"}), 401

# def login_required(f):
#     @wraps(f)
#     def decorated_function(*args, **kwargs):
#         token = None
#         auth_header = request.headers.get("Authorization")
#
#         # Check if the frontend sent the token in the format "Bearer <token>"
#         if auth_header and auth_header.startswith("Bearer "):
#             token = auth_header.split(" ")[1]
#
#         if not token:
#             return jsonify({"error": "Authentication required. Please log in."}), 401
#
#         # Verify the token exists in our database
#         user = User.query.filter_by(token=token).first()
#         if not user:
#             return jsonify({"error": "Invalid or expired token. Please log in again."}), 401
#
#         # If everything is good, let them through to the route!
#         return f(*args, **kwargs)
#
#     return decorated_function

# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — PROJECTS
# ══════════════════════════════════════════════════════════════════════════════
@app.route('/')
def serve_index():
    return send_from_directory('../frontend', 'index.html')


@app.route('/<path:path>')
def serve_static(path):
    return send_from_directory('../frontend', path)


@app.route("/api/projects", methods=["GET"])
# @login_required
def list_projects():
    projects = Project.query.order_by(Project.created_at.desc()).all()
    return jsonify([p.to_dict() for p in projects])


@app.route("/api/projects", methods=["POST"])
def create_project():
    data = request.json
    project = Project(
        name=data["name"],
        description=data.get("description", ""),
        goal=data.get("goal", ""),
    )
    db.session.add(project)
    db.session.commit()
    return jsonify(project.to_dict()), 201


@app.route("/api/projects/<int:pid>", methods=["GET"])
def get_project(pid):
    project = Project.query.get_or_404(pid)
    data = project.to_dict()
    data["members"] = [m.to_dict() for m in project.members]
    data["sprints"] = [s.to_dict() for s in project.sprints]
    data["features"] = [f.to_dict() for f in project.features]
    return jsonify(data)


@app.route("/api/projects/<int:pid>", methods=["PUT"])
def update_project(pid):
    project = Project.query.get_or_404(pid)
    data = request.json
    for field in ("name", "description", "goal", "status"):
        if field in data:
            setattr(project, field, data[field])
    db.session.commit()
    return jsonify(project.to_dict())


@app.route("/api/projects/<int:pid>", methods=["DELETE"])
def delete_project(pid):
    project = Project.query.get_or_404(pid)
    db.session.delete(project)
    db.session.commit()
    return jsonify({"message": "Deleted"})


# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — MEMBERS
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/projects/<int:pid>/members", methods=["GET"])
def list_members(pid):
    members = Member.query.filter_by(project_id=pid).all()
    return jsonify([m.to_dict() for m in members])


@app.route("/api/projects/<int:pid>/members", methods=["POST"])
def add_member(pid):
    Project.query.get_or_404(pid)
    data = request.json
    member = Member(
        project_id=pid,
        name=data["name"],
        email=data.get("email", ""),
        role=data.get("role", "Developer"),
        skills=data.get("skills", ""),
    )
    db.session.add(member)
    db.session.commit()
    return jsonify(member.to_dict()), 201


@app.route("/api/members/<int:mid>", methods=["PUT"])
def update_member(mid):
    member = Member.query.get_or_404(mid)
    data = request.json
    for field in ("name", "email", "role", "skills"):
        if field in data:
            setattr(member, field, data[field])
    db.session.commit()
    return jsonify(member.to_dict())


@app.route("/api/members/<int:mid>", methods=["DELETE"])
def delete_member(mid):
    member = Member.query.get_or_404(mid)
    db.session.delete(member)
    db.session.commit()
    return jsonify({"message": "Deleted"})


# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — SPRINTS
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/projects/<int:pid>/sprints", methods=["GET"])
def list_sprints(pid):
    sprints = Sprint.query.filter_by(project_id=pid).all()
    return jsonify([s.to_dict() for s in sprints])


@app.route("/api/projects/<int:pid>/sprints", methods=["POST"])
def create_sprint(pid):
    Project.query.get_or_404(pid)
    data = request.json
    sprint = Sprint(
        project_id=pid,
        name=data["name"],
        goal=data.get("goal", ""),
        start_date=data.get("start_date", ""),
        end_date=data.get("end_date", ""),
    )
    db.session.add(sprint)
    db.session.commit()
    return jsonify(sprint.to_dict()), 201


@app.route("/api/sprints/<int:sid>", methods=["PUT"])
def update_sprint(sid):
    sprint = Sprint.query.get_or_404(sid)
    data = request.json
    for field in ("name", "goal", "start_date", "end_date", "status"):
        if field in data:
            setattr(sprint, field, data[field])
    db.session.commit()
    return jsonify(sprint.to_dict())


@app.route("/api/sprints/<int:sid>", methods=["DELETE"])
def delete_sprint(sid):
    sprint = Sprint.query.get_or_404(sid)
    db.session.delete(sprint)
    db.session.commit()
    return jsonify({"message": "Deleted"})


# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — FEATURES
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/projects/<int:pid>/features", methods=["GET"])
def list_features(pid):
    features = Feature.query.filter_by(project_id=pid).all()
    return jsonify([f.to_dict() for f in features])


@app.route("/api/projects/<int:pid>/features", methods=["POST"])
def create_feature(pid):
    Project.query.get_or_404(pid)
    data = request.json
    feature = Feature(
        project_id=pid,
        title=data["title"],
        description=data.get("description", ""),
        priority=data.get("priority", "medium"),
        moscow=data.get("moscow", "should"),
    )
    db.session.add(feature)
    db.session.commit()
    return jsonify(feature.to_dict()), 201


@app.route("/api/features/<int:fid>", methods=["GET"])
def get_feature(fid):
    feature = Feature.query.get_or_404(fid)
    data = feature.to_dict()
    data["stories"] = [s.to_dict() for s in feature.stories]
    return jsonify(data)


@app.route("/api/features/<int:fid>", methods=["PUT"])
def update_feature(fid):
    feature = Feature.query.get_or_404(fid)
    data = request.json
    for field in ("title", "description", "priority", "status", "moscow"):
        if field in data:
            setattr(feature, field, data[field])
    db.session.commit()
    return jsonify(feature.to_dict())


@app.route("/api/features/<int:fid>", methods=["DELETE"])
def delete_feature(fid):
    feature = Feature.query.get_or_404(fid)
    db.session.delete(feature)
    db.session.commit()
    return jsonify({"message": "Deleted"})


# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — STORIES
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/features/<int:fid>/stories", methods=["GET"])
def list_stories(fid):
    stories = Story.query.filter_by(feature_id=fid).all()
    return jsonify([s.to_dict() for s in stories])


@app.route("/api/features/<int:fid>/stories", methods=["POST"])
def create_story(fid):
    Feature.query.get_or_404(fid)
    data = request.json
    story = Story(
        feature_id=fid,
        title=data["title"],
        description=data.get("description", ""),
        acceptance_criteria=data.get("acceptance_criteria", ""),
        priority=data.get("priority", "medium"),
        story_points=data.get("story_points", 0),
        labels=data.get("labels", ""),
        assignee_id=data.get("assignee_id"),
        sprint_id=data.get("sprint_id"),
    )
    db.session.add(story)
    db.session.commit()
    return jsonify(story.to_dict()), 201


@app.route("/api/stories/<int:sid>", methods=["GET"])
def get_story(sid):
    story = Story.query.get_or_404(sid)
    data = story.to_dict()
    data["tasks"] = [t.to_dict() for t in story.tasks]
    return jsonify(data)


@app.route("/api/stories/<int:sid>", methods=["PUT"])
def update_story(sid):
    story = Story.query.get_or_404(sid)
    data = request.json
    for field in ("title", "description", "acceptance_criteria", "status",
                  "priority", "story_points", "labels", "assignee_id", "sprint_id"):
        if field in data:
            setattr(story, field, data[field])
    story.updated_at = datetime.utcnow()
    db.session.commit()
    return jsonify(story.to_dict())


@app.route("/api/stories/<int:sid>", methods=["DELETE"])
def delete_story(sid):
    story = Story.query.get_or_404(sid)
    db.session.delete(story)
    db.session.commit()
    return jsonify({"message": "Deleted"})


# ── Stories by project (used by Kanban board view) ────────────────────────────
@app.route("/api/projects/<int:pid>/stories", methods=["GET"])
def list_project_stories(pid):
    status = request.args.get("status")
    sprint_id = request.args.get("sprint_id")
    q = Story.query.join(Feature).filter(Feature.project_id == pid)
    if status:
        q = q.filter(Story.status == status)
    if sprint_id:
        q = q.filter(Story.sprint_id == int(sprint_id))
    stories = q.order_by(Story.updated_at.desc()).all()
    return jsonify([s.to_dict() for s in stories])


# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — TASKS
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/stories/<int:sid>/tasks", methods=["GET"])
def list_tasks(sid):
    tasks = Task.query.filter_by(story_id=sid).all()
    return jsonify([t.to_dict() for t in tasks])


@app.route("/api/stories/<int:sid>/tasks", methods=["POST"])
def create_task(sid):
    Story.query.get_or_404(sid)
    data = request.json
    task = Task(
        story_id=sid,
        title=data["title"],
        description=data.get("description", ""),
        estimate_h=data.get("estimate_h", 0),
        assignee_id=data.get("assignee_id"),
    )
    db.session.add(task)
    db.session.commit()
    return jsonify(task.to_dict()), 201


@app.route("/api/tasks/<int:tid>", methods=["PUT"])
def update_task(tid):
    task = Task.query.get_or_404(tid)
    data = request.json
    for field in ("title", "description", "status", "estimate_h", "actual_h", "assignee_id"):
        if field in data:
            setattr(task, field, data[field])
    task.updated_at = datetime.utcnow()
    db.session.commit()
    return jsonify(task.to_dict())


@app.route("/api/tasks/<int:tid>", methods=["DELETE"])
def delete_task(tid):
    task = Task.query.get_or_404(tid)
    db.session.delete(task)
    db.session.commit()
    return jsonify({"message": "Deleted"})


# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — PLANNER (Tab 2 — AI Chat)
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/planner/sessions", methods=["GET"])
def list_sessions():
    pid = request.args.get("project_id")
    q = PlannerSession.query
    if pid:
        q = q.filter_by(project_id=int(pid))
    sessions = q.order_by(PlannerSession.created_at.desc()).all()
    return jsonify([{"id": s.id, "title": s.title, "project_id": s.project_id,
                     "created_at": s.created_at.isoformat()} for s in sessions])


@app.route("/api/planner/sessions", methods=["POST"])
def create_session():
    data = request.json
    session = PlannerSession(
        project_id=data.get("project_id"),
        title=data.get("title", "Untitled Plan"),
        messages="[]",
    )
    db.session.add(session)
    db.session.commit()
    return jsonify(session.to_dict()), 201


@app.route("/api/planner/sessions/<int:session_id>", methods=["GET"])
def get_session(session_id):
    session = PlannerSession.query.get_or_404(session_id)
    return jsonify(session.to_dict())


@app.route("/api/planner/chat", methods=["POST"])
def planner_chat():
    """
    Main Planner chat endpoint.
    Body: { session_id, message, project_id? }
    Returns: { reply, plan, warnings, gaps, session_id }
    """
    data = request.json
    session_id = data.get("session_id")
    user_msg = data.get("message", "").strip()
    project_id = data.get("project_id")

    if not user_msg:
        return jsonify({"error": "Message required"}), 400

    # Load or create session
    if session_id:
        session = PlannerSession.query.get_or_404(session_id)
    else:
        session = PlannerSession(
            project_id=project_id,
            title=user_msg[:60] + ("..." if len(user_msg) > 60 else ""),
            messages="[]",
        )
        db.session.add(session)
        db.session.flush()

    messages = json.loads(session.messages)
    messages.append({"role": "user", "content": user_msg})

    # Build project context for agents
    project_context = None
    if project_id:
        project = Project.query.get(project_id)
        if project:
            features = Feature.query.filter_by(project_id=project_id).all()
            project_context = {
                "name": project.name, "goal": project.goal,
                "existing_features": [f.title for f in features],
            }

    # Run multi-agent pipeline
    try:
        result = run_planner_crew(messages, project_context)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

    # Persist assistant reply
    messages.append({"role": "assistant", "content": result["reply"]})
    session.messages = json.dumps(messages)
    db.session.commit()

    return jsonify({
        "session_id": session.id,
        "reply":      result["reply"],
        "plan":       result.get("plan"),
        "warnings":   result.get("warnings", []),
        "gaps":       result.get("gaps", []),
    })


@app.route("/api/planner/upload", methods=["POST"])
def planner_upload():
    """
    Accept a text/PDF file, extract content, run planner agents.
    Body: multipart/form-data — file, session_id?, project_id?
    """
    if "file" not in request.files:
        return jsonify({"error": "No file provided"}), 400

    file = request.files["file"]
    session_id = request.form.get("session_id")
    project_id = request.form.get("project_id")
    content = ""

    filename = file.filename.lower()
    if filename.endswith(".txt"):
        content = file.read().decode("utf-8", errors="ignore")
    elif filename.endswith(".pdf"):
        try:
            import PyPDF2, io
            reader = PyPDF2.PdfReader(io.BytesIO(file.read()))
            content = "\n".join(p.extract_text() or "" for p in reader.pages)
        except Exception:
            return jsonify({"error": "PDF parsing failed. Install PyPDF2."}), 500
    else:
        return jsonify({"error": "Only .txt and .pdf supported for POC"}), 400

    if not content.strip():
        return jsonify({"error": "Could not extract text from file"}), 400

    # Treat file content as first user message
    user_msg = f"Here is a document with project requirements:\n\n{content[:6000]}"

    if session_id:
        session = PlannerSession.query.get_or_404(int(session_id))
    else:
        session = PlannerSession(
            project_id=int(project_id) if project_id else None,
            title=f"From file: {file.filename[:50]}",
            messages="[]",
        )
        db.session.add(session)
        db.session.flush()

    messages = json.loads(session.messages)
    messages.append({"role": "user", "content": user_msg})

    try:
        result = run_planner_crew(messages)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

    messages.append({"role": "assistant", "content": result["reply"]})
    session.messages = json.dumps(messages)
    db.session.commit()

    return jsonify({
        "session_id": session.id,
        "reply":      result["reply"],
        "plan":       result.get("plan"),
        "warnings":   result.get("warnings", []),
        "gaps":       result.get("gaps", []),
    })


@app.route("/api/planner/import", methods=["POST"])
def import_plan():
    """
    Import a structured plan (from Planner tab) into a project as Features/Stories/Tasks.
    Body: { project_id, plan: { features: [...] } }
    """
    data = request.json
    project_id = data.get("project_id")
    plan = data.get("plan", {})

    Project.query.get_or_404(project_id)

    created = {"features": 0, "stories": 0, "tasks": 0}

    for f_data in plan.get("features", []):
        feature = Feature(
            project_id=project_id,
            title=f_data.get("title", "Untitled Feature"),
            description=f_data.get("description", ""),
            priority=f_data.get("priority", "medium"),
            moscow=f_data.get("moscow", "should"),
        )
        db.session.add(feature)
        db.session.flush()
        created["features"] += 1

        for s_data in f_data.get("stories", []):
            story = Story(
                feature_id=feature.id,
                title=s_data.get("title", "Untitled Story"),
                description=s_data.get("description", ""),
                acceptance_criteria=s_data.get("acceptance_criteria", ""),
                story_points=s_data.get("story_points", 0),
                priority=s_data.get("priority", "medium"),
            )
            db.session.add(story)
            db.session.flush()
            created["stories"] += 1

            for t_data in s_data.get("tasks", []):
                task = Task(
                    story_id=story.id,
                    title=t_data.get("title", "Untitled Task"),
                    description=t_data.get("description", ""),
                    estimate_h=t_data.get("estimate_h", 0),
                )
                db.session.add(task)
                created["tasks"] += 1

    db.session.commit()
    return jsonify({"message": "Plan imported successfully", "created": created}), 201


# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — BOARD AI (Tab 1 — Inline AI Actions)
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/ai/suggest-tasks", methods=["POST"])
def ai_suggest_tasks():
    """Given a story, suggest tasks. Accepts story_id (saved) or raw title/description."""
    data = request.json
    story_id = data.get("story_id")
    if story_id:
        story = Story.query.get_or_404(story_id)
        ctx = {
            "story_title":        story.title,
            "story_description":  story.description,
            "acceptance_criteria": story.acceptance_criteria,
        }
    else:
        ctx = {
            "story_title":        data.get("story_title", ""),
            "story_description":  data.get("story_description", ""),
            "acceptance_criteria": "",
        }
    return jsonify(run_board_action("suggest_tasks", ctx))


@app.route("/api/ai/suggest-ac", methods=["POST"])
def ai_suggest_ac():
    """Generate acceptance criteria. Accepts story_id (saved) or raw title/description."""
    data     = request.json
    story_id = data.get("story_id")
    if story_id:
        story = Story.query.get_or_404(story_id)
        ctx = {"story_title": story.title, "story_description": story.description}
    else:
        ctx = {
            "story_title":       data.get("story_title", ""),
            "story_description": data.get("story_description", ""),
        }
    return jsonify(run_board_action("suggest_ac", ctx))


@app.route("/api/ai/suggest-assignee", methods=["POST"])
def ai_suggest_assignee():
    """Recommend best team member for a story."""
    data = request.json
    story = Story.query.get_or_404(data["story_id"])
    feature = Feature.query.get(story.feature_id)
    members = Member.query.filter_by(project_id=feature.project_id).all()
    ctx = {
        "story_title": story.title,
        "story_description": story.description,
        "labels": story.labels,
        "members": [{"id": m.id, "name": m.name, "role": m.role, "skills": m.skills}
                    for m in members],
    }
    return jsonify(run_board_action("suggest_assignee", ctx))


@app.route("/api/ai/board-health/<int:pid>", methods=["GET"])
def ai_board_health(pid):
    """Return a health check of the board for a project."""
    features = Feature.query.filter_by(project_id=pid).all()
    stories = Story.query.join(Feature).filter(Feature.project_id == pid).all()
    tasks = Task.query.join(Story).join(Feature).filter(Feature.project_id == pid).all()
    ctx = {
        "feature_count": len(features),
        "story_statuses": {s: sum(1 for x in stories if x.status == s)
                           for s in ["backlog", "todo", "in_progress", "review", "done"]},
        "unassigned_stories": sum(1 for s in stories if not s.assignee_id),
        "blocked_tasks": sum(1 for t in tasks if t.status == "blocked"),
        "stories_without_ac": sum(1 for s in stories if not s.acceptance_criteria),
        "stories_without_points": sum(1 for s in stories if not s.story_points),
    }
    return jsonify(run_board_action("health_check", ctx))


# ══════════════════════════════════════════════════════════════════════════════
#  ROUTES — INSIGHTS (Tab 3)
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/insights/<int:pid>", methods=["GET"])
def get_insights(pid):
    """Return computed metrics + AI digest for the Insights tab."""
    project = Project.query.get_or_404(pid)
    features = Feature.query.filter_by(project_id=pid).all()
    stories = Story.query.join(Feature).filter(Feature.project_id == pid).all()
    tasks = Task.query.join(Story).join(Feature).filter(Feature.project_id == pid).all()
    sprints = Sprint.query.filter_by(project_id=pid).all()
    members = Member.query.filter_by(project_id=pid).all()

    # ── Computed metrics (no AI needed) ──────────────────────────────────────
    total_points = sum(s.story_points or 0 for s in stories)
    done_points = sum(s.story_points or 0 for s in stories if s.status == "done")

    workload = {}
    for m in members:
        assigned = [s for s in stories if s.assignee_id == m.id]
        workload[m.name] = {
            "total": len(assigned),
            "done":  sum(1 for s in assigned if s.status == "done"),
            "in_progress": sum(1 for s in assigned if s.status == "in_progress"),
        }

    feature_health = []
    for f in features:
        f_stories = [s for s in stories if s.feature_id == f.id]
        total = len(f_stories)
        done = sum(1 for s in f_stories if s.status == "done")
        feature_health.append({
            "name": f.title, "total": total, "done": done,
            "pct": round(done / total * 100) if total else 0,
            "moscow": f.moscow, "priority": f.priority,
        })

    sprint_metrics = []
    for sp in sprints:
        sp_stories = [s for s in stories if s.sprint_id == sp.id]
        sp_total = sum(s.story_points or 0 for s in sp_stories)
        sp_done  = sum(s.story_points or 0 for s in sp_stories if s.status == "done")
        sprint_metrics.append({
            "name":         sp.name,
            "status":       sp.status,
            "total_points": sp_total,
            "done_points":  sp_done,
            "story_count":  len(sp_stories),
            "velocity_pct": round(sp_done / sp_total * 100) if sp_total else 0,
        })

    metrics = {
        "total_points": total_points,
        "done_points":  done_points,
        "completion_pct": round(done_points / total_points * 100) if total_points else 0,
        "story_breakdown": {s: sum(1 for x in stories if x.status == s)
                             for s in ["backlog", "todo", "in_progress", "review", "done"]},
        "task_breakdown":  {s: sum(1 for t in tasks if t.status == s)
                            for s in ["todo", "in_progress", "review", "done", "blocked"]},
        "blocked_count":  sum(1 for t in tasks if t.status == "blocked"),
        "unassigned_count": sum(1 for s in stories if not s.assignee_id),
        "workload":       workload,
        "feature_health": feature_health,
        "sprint_metrics": sprint_metrics,
    }

    # ── AI digest (optional — skip if no API key) ─────────────────────────
    ai_digest = None
    if os.getenv("OPENAI_API_KEY"):
        try:
            board_state_for_ai = {
            "project":       project.name,
            "features":      [{"title": f.title, "status": f.status, "moscow": f.moscow} for f in features],
            "story_statuses": metrics["story_breakdown"],
            "task_statuses":  metrics["task_breakdown"],
            "total_points":   metrics["total_points"],
            "done_points":    metrics["done_points"],
            "blocked_tasks":  metrics["blocked_count"],
            "unassigned":     metrics["unassigned_count"]
            }
            ai_digest = run_insights_crew(board_state_for_ai)
        except Exception as e:
            ai_digest = {"error": str(e)}

    return jsonify({"metrics": metrics, "ai_digest": ai_digest})


# ── Retrospective ────────────────────────────────────────────────────────────
@app.route("/api/ai/retrospective", methods=["POST"])
def ai_retrospective():
    """Run a sprint retrospective via the retro CrewAI agent."""
    data = request.json
    try:
        result = run_retro_crew(data)
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ══════════════════════════════════════════════════════════════════════════════
#  BOOT
# ══════════════════════════════════════════════════════════════════════════════

if __name__ == "__main__":
    with app.app_context():
        db.create_all()
        print("✅  Database ready")
    print("🚀  ProjectMind API running → http://localhost:5000")
    app.run(debug=True, port=5000)
