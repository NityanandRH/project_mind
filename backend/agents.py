"""
agents.py — ProjectMind AI Agents
CrewAI-based multi-agent pipelines for:
  - Tab 1 (Board):   Inline AI actions — task suggestion, AC generation, assignee recommendation, health check
  - Tab 2 (Planner): Multi-agent planning pipeline — Analyst → Architect → Risk → Estimator → Narrator
  - Tab 3 (Insights): Weekly digest, risk radar, retrospective assistant
"""

import os
import json
from textwrap import dedent

from crewai import Agent, Task, Crew, Process
from crewai.tools import BaseTool
from langchain_openai import ChatOpenAI


# ══════════════════════════════════════════════════════════════════════════════
#  LLM SETUP
# ══════════════════════════════════════════════════════════════════════════════

def get_llm(temperature: float = 0.3):
    """Return a shared ChatOpenAI instance. All agents use GPT-4o."""
    return ChatOpenAI(
        model="gpt-4o",
        temperature=temperature,
        api_key=os.getenv("OPENAI_API_KEY"),
    )


# ══════════════════════════════════════════════════════════════════════════════
#  CUSTOM TOOLS  (lightweight — no external APIs needed for POC)
# ══════════════════════════════════════════════════════════════════════════════

class JSONOutputTool(BaseTool):
    """
    Instructs the agent to always wrap its final answer in a JSON block.
    Used as a guardrail so downstream parsing is reliable.
    """
    name: str = "json_formatter"
    description: str = (
        "Use this tool to format your final answer as a valid JSON object. "
        "Input must be a raw JSON string. Output is the same string validated."
    )

    def _run(self, json_str: str) -> str:
        try:
            parsed = json.loads(json_str)
            return json.dumps(parsed, indent=2)
        except json.JSONDecodeError as e:
            return json.dumps({"error": f"Invalid JSON: {e}", "raw": json_str})


class ProjectContextTool(BaseTool):
    """
    Provides agents with structured project context at runtime.
    Populated per-request before crew kickoff.
    """
    name: str = "project_context"
    description: str = (
        "Retrieve the current project context including existing features, "
        "team members, sprint status, and project goals."
    )
    context: dict = {}

    def _run(self, query: str = "") -> str:
        return json.dumps(self.context, indent=2)


# ══════════════════════════════════════════════════════════════════════════════
#  AGENT DEFINITIONS
# ══════════════════════════════════════════════════════════════════════════════

def make_analyst_agent(llm) -> Agent:
    return Agent(
        role="Senior Business Analyst",
        goal=dedent("""
            Extract clear, structured requirements from raw user input — whether that
            is a conversational message, a document, or a mix of both. Identify goals,
            functional requirements, constraints, and flag anything ambiguous or missing.
        """),
        backstory=dedent("""
            You have 15 years of experience bridging the gap between stakeholders and
            delivery teams across software, construction, marketing, and operations projects.
            You are rigorous about clarity: you never let vague requirements slip through,
            and you always ask the right questions to surface hidden assumptions.
        """),
        tools=[ProjectContextTool(), JSONOutputTool()],
        llm=llm,
        verbose=True,
        allow_delegation=False,
        max_iter=3,
    )


def make_architect_agent(llm) -> Agent:
    return Agent(
        role="Solution Architect",
        goal=dedent("""
            Transform a structured list of requirements into a clean, hierarchical
            project plan: Features → User Stories → Tasks. Every item must be
            actionable, well-scoped, and logically ordered.
        """),
        backstory=dedent("""
            You have designed the architecture of dozens of successful product launches.
            You think in systems — breaking large goals into manageable features, then
            decomposing features into stories a single person can complete in a sprint.
            You write tasks that are unambiguous and independently executable.
        """),
        tools=[JSONOutputTool()],
        llm=llm,
        verbose=True,
        allow_delegation=False,
        max_iter=3,
    )


def make_estimator_agent(llm) -> Agent:
    return Agent(
        role="Agile Estimation Expert",
        goal=dedent("""
            Add realistic story point estimates (Fibonacci: 1, 2, 3, 5, 8, 13) and
            hour estimates to every story and task. Justify each estimate briefly.
            Flag anything that seems too large for a single sprint (> 8 points).
        """),
        backstory=dedent("""
            You have run estimation sessions for agile teams of all sizes. You are
            calibrated from real project data and never over-promise or pad estimates.
            You split stories that are too large and merge tasks that are too granular.
        """),
        tools=[JSONOutputTool()],
        llm=llm,
        verbose=True,
        allow_delegation=False,
        max_iter=2,
    )


def make_risk_agent(llm) -> Agent:
    return Agent(
        role="Risk & Quality Analyst",
        goal=dedent("""
            Review the project plan and identify: hidden risks, missing dependencies,
            scope creep indicators, unclear ownership, and technical or organisational
            blockers. Also apply MoSCoW prioritisation to each feature.
        """),
        backstory=dedent("""
            You have saved countless projects from avoidable failures by asking the
            hard questions early. You look for what the team forgot to think about:
            integrations, edge cases, regulatory concerns, team capacity, and third-party
            dependencies. You are concise and direct — no fluff, only actionable flags.
        """),
        tools=[JSONOutputTool()],
        llm=llm,
        verbose=True,
        allow_delegation=False,
        max_iter=2,
    )


def make_narrator_agent(llm) -> Agent:
    return Agent(
        role="Project Management Assistant",
        goal=dedent("""
            Compose a clear, friendly, conversational reply that:
            1. Confirms what was understood from the user's input
            2. Summarises the plan that was created (feature count, story count)
            3. Mentions any key risks or gaps identified
            4. Asks 1–2 targeted follow-up questions if gaps exist
            Write in plain English, 3–5 sentences. No bullet points. No jargon.
        """),
        backstory=dedent("""
            You are the human face of the AI planning system — warm, precise, and
            never condescending. You distil complex multi-agent outputs into a single
            message the user actually wants to read.
        """),
        tools=[],
        llm=llm,
        verbose=False,
        allow_delegation=False,
        max_iter=2,
    )


def make_insights_agent(llm) -> Agent:
    return Agent(
        role="Project Intelligence Engine",
        goal=dedent("""
            Analyse the current board state — story statuses, blocked tasks, velocity,
            workload distribution, and feature progress — then produce:
            - A 2–3 sentence plain-language weekly digest
            - A list of concrete risks (with severity: high / medium / low)
            - Actionable improvement suggestions
            - An overall health score (0–100)
        """),
        backstory=dedent("""
            You have monitored hundreds of project dashboards. You know the difference
            between a team that is behind and a team that is about to collapse. You
            surface only the most important signals and never cry wolf on minor issues.
        """),
        tools=[JSONOutputTool()],
        llm=llm,
        verbose=True,
        allow_delegation=False,
        max_iter=2,
    )


def make_board_ai_agent(llm) -> Agent:
    return Agent(
        role="Agile Coach",
        goal=dedent("""
            Assist the development team with inline AI actions on the board:
            - Generate sub-tasks for a user story
            - Write acceptance criteria
            - Recommend the best assignee from the team
            - Detect dependency or blockers between items
            Always return a single, well-structured JSON response.
        """),
        backstory=dedent("""
            You have coached agile teams for 10 years. You write acceptance criteria
            that QA teams love, tasks that developers can pick up without a meeting,
            and assignee recommendations that account for workload and skill fit.
        """),
        tools=[JSONOutputTool()],
        llm=llm,
        verbose=False,
        allow_delegation=False,
        max_iter=2,
    )


# ══════════════════════════════════════════════════════════════════════════════
#  PIPELINE 1 — PLANNER TAB  (multi-agent sequential crew)
# ══════════════════════════════════════════════════════════════════════════════

def run_planner_crew(conversation: list[dict], project_context: dict = None) -> dict:
    """
    Full 5-agent planning pipeline triggered from the Planner tab chat or file upload.

    Args:
        conversation:     List of {role, content} messages from the chat session.
        project_context:  Optional dict with existing project info (name, goal, features).

    Returns:
        {
          "reply":    str,           # Narrator's message shown in chat UI
          "plan":     { features: [...] },   # Architect's structured plan
          "warnings": [str],         # Risk agent warnings
          "gaps":     [str],         # Analyst's open questions
          "estimates_note": str,     # Estimator summary
        }
    """
    llm = get_llm(temperature=0.3)

    # ── Build context string ───────────────────────────────────────────────────
    history_text = "\n".join(
        f'{m["role"].upper()}: {m["content"]}' for m in conversation
    )
    ctx_text = ""
    if project_context:
        ctx_text = f"\n\nExisting project context:\n{json.dumps(project_context, indent=2)}"

    full_input = history_text + ctx_text

    # ── Agents ────────────────────────────────────────────────────────────────
    analyst   = make_analyst_agent(llm)
    architect = make_architect_agent(llm)
    estimator = make_estimator_agent(llm)
    risk      = make_risk_agent(llm)
    narrator  = make_narrator_agent(llm)

    # ── Tasks ─────────────────────────────────────────────────────────────────
    task_analyse = Task(
        description=dedent(f"""
            Analyse the following project conversation and extract:
            1. Core project goals (what the project is trying to achieve)
            2. Functional requirements (what the system/project must do)
            3. Non-functional requirements (performance, constraints, timelines)
            4. Ambiguities or gaps (what information is missing)

            Conversation:
            {full_input}

            Return a JSON object with keys:
            "goals": [...], "requirements": [...], "constraints": [...], "gaps": [...]
        """),
        expected_output='JSON object with keys: goals, requirements, constraints, gaps',
        agent=analyst,
    )

    task_architect = Task(
        description=dedent("""
            Using the analyst's output, create a complete hierarchical project plan.
            Each feature should contain 2–6 user stories. Each story should contain
            2–5 tasks. Write descriptions that are clear enough for someone unfamiliar
            with the project to act on immediately.

            Return JSON exactly in this shape:
            {
              "features": [
                {
                  "title": "...",
                  "description": "...",
                  "priority": "high|medium|low",
                  "moscow": "must|should|could|wont",
                  "stories": [
                    {
                      "title": "As a [user], I can [action] so that [benefit]",
                      "description": "...",
                      "acceptance_criteria": "- Criterion 1\\n- Criterion 2",
                      "priority": "high|medium|low",
                      "story_points": 3,
                      "tasks": [
                        {
                          "title": "...",
                          "description": "...",
                          "estimate_h": 2
                        }
                      ]
                    }
                  ]
                }
              ]
            }
        """),
        expected_output='JSON object with key "features" containing the full plan hierarchy',
        agent=architect,
        context=[task_analyse],
    )

    task_estimate = Task(
        description=dedent("""
            Review the architect's plan and validate or adjust all story point and hour
            estimates. Use Fibonacci sequence for story points (1, 2, 3, 5, 8, 13).
            Flag any story over 8 points as needing to be split.
            Flag any task over 8 hours as too large.

            Return the same JSON structure as the architect with updated estimates,
            plus an "estimation_notes" key at the top level summarising your changes.
        """),
        expected_output='Same plan JSON with updated estimates and an estimation_notes string',
        agent=estimator,
        context=[task_architect],
    )

    task_risk = Task(
        description=dedent("""
            Review the full project plan and produce a risk assessment.
            Consider: missing integrations, unclear ownership, timeline risks,
            technical complexity, team capacity, and scope creep.

            Return JSON:
            {
              "warnings": [
                {"message": "...", "severity": "high|medium|low"}
              ],
              "assumptions": ["..."],
              "moscow_notes": "Brief note on MoSCoW prioritisation applied"
            }
        """),
        expected_output='JSON with warnings (severity-tagged), assumptions, and moscow_notes',
        agent=risk,
        context=[task_analyse, task_estimate],
    )

    task_narrate = Task(
        description=dedent("""
            Write a friendly, conversational reply to show in the chat UI.
            Summarise: what was understood, how many features and stories were created,
            any key risks or gaps, and 1–2 follow-up questions if needed.
            Max 5 sentences. Plain English. No bullet points. No JSON.
        """),
        expected_output='A plain-text conversational reply (3–5 sentences)',
        agent=narrator,
        context=[task_analyse, task_estimate, task_risk],
    )

    # ── Crew ──────────────────────────────────────────────────────────────────
    crew = Crew(
        agents=[analyst, architect, estimator, risk, narrator],
        tasks=[task_analyse, task_architect, task_estimate, task_risk, task_narrate],
        process=Process.sequential,
        verbose=True,
    )

    crew_output = crew.kickoff()

    # ── Parse outputs ─────────────────────────────────────────────────────────
    def safe_json(text: str) -> dict:
        """Extract and parse the first JSON block found in agent output."""
        if not text:
            return {}
        text = text.strip()
        # Strip markdown code fences if present
        if "```json" in text:
            text = text.split("```json")[1].split("```")[0].strip()
        elif "```" in text:
            text = text.split("```")[1].split("```")[0].strip()
        try:
            return json.loads(text)
        except Exception:
            return {"raw": text}

    # Task outputs are accessible via task.output.raw
    plan_raw      = task_estimate.output.raw  if task_estimate.output  else ""
    risk_raw      = task_risk.output.raw      if task_risk.output      else ""
    narrator_raw  = task_narrate.output.raw   if task_narrate.output   else ""
    analyse_raw   = task_analyse.output.raw   if task_analyse.output   else ""

    plan     = safe_json(plan_raw)
    risk_out = safe_json(risk_raw)
    gaps     = safe_json(analyse_raw).get("gaps", [])

    # Normalise warnings to list of strings for the API response
    warnings_raw = risk_out.get("warnings", [])
    warnings = [
        w["message"] if isinstance(w, dict) else str(w)
        for w in warnings_raw
    ]

    return {
        "reply":            narrator_raw.strip() if narrator_raw else "Plan generated successfully.",
        "plan":             plan,
        "warnings":         warnings,
        "gaps":             gaps,
        "estimation_notes": plan.get("estimation_notes", ""),
    }


# ══════════════════════════════════════════════════════════════════════════════
#  PIPELINE 2 — BOARD TAB  (single-agent, per-action)
# ══════════════════════════════════════════════════════════════════════════════

def run_board_action(action: str, context: dict) -> dict:
    """
    Lightweight single-agent crew for inline Board tab AI actions.

    Args:
        action:  One of: suggest_tasks | suggest_ac | suggest_assignee | health_check
        context: Dict with the relevant data for that action (story, members, board state)

    Returns: Parsed JSON dict from the agent.
    """
    llm   = get_llm(temperature=0.2)
    agent = make_board_ai_agent(llm)

    task_descriptions = {
        "suggest_tasks": dedent(f"""
            Given the following user story, generate 3–6 concrete, independent tasks
            that a developer can pick up without further clarification.
            Each task should take 1–8 hours. Be specific about what "done" looks like.

            Story context:
            {json.dumps(context, indent=2)}

            Return JSON:
            {{
              "tasks": [
                {{"title": "...", "description": "...", "estimate_h": 2}}
              ]
            }}
        """),

        "suggest_ac": dedent(f"""
            Write clear, testable acceptance criteria for the following user story.
            Use the "Given / When / Then" format or a simple checklist — whichever
            fits the story better. Aim for 3–6 criteria.

            Story context:
            {json.dumps(context, indent=2)}

            Return JSON:
            {{
              "acceptance_criteria": "- Criterion 1\\n- Criterion 2\\n..."
            }}
        """),

        "suggest_assignee": dedent(f"""
            Based on the user story details and the available team members (with their
            roles and skills), recommend the best person to assign this story to.
            Consider workload, skill match, and role fit.

            Context:
            {json.dumps(context, indent=2)}

            Return JSON:
            {{
              "recommended_member_id": 1,
              "recommended_name": "...",
              "reason": "One sentence justification",
              "alternative_member_id": 2,
              "alternative_name": "..."
            }}
        """),

        "health_check": dedent(f"""
            Review the following board state for a project and produce a health assessment.
            Identify what's going well, what's at risk, and give 3 concrete suggestions.

            Board state:
            {json.dumps(context, indent=2)}

            Return JSON:
            {{
              "score": 75,
              "summary": "One sentence overall status",
              "positives": ["..."],
              "risks": [{{"message": "...", "severity": "high|medium|low"}}],
              "suggestions": ["..."]
            }}
        """),
    }

    if action not in task_descriptions:
        return {"error": f"Unknown board action: {action}"}

    task = Task(
        description=task_descriptions[action],
        expected_output="A valid JSON object as described in the prompt",
        agent=agent,
    )

    crew = Crew(
        agents=[agent],
        tasks=[task],
        process=Process.sequential,
        verbose=False,
    )

    crew.kickoff()

    raw = task.output.raw if task.output else "{}"
    raw = raw.strip()
    if "```json" in raw:
        raw = raw.split("```json")[1].split("```")[0].strip()
    elif "```" in raw:
        raw = raw.split("```")[1].split("```")[0].strip()

    try:
        return json.loads(raw)
    except Exception:
        return {"raw": raw, "error": "Could not parse agent output as JSON"}


# ══════════════════════════════════════════════════════════════════════════════
#  PIPELINE 3 — INSIGHTS TAB  (single-agent digest + risk radar)
# ══════════════════════════════════════════════════════════════════════════════

def run_insights_crew(board_state: dict) -> dict:
    """
    Produces the AI digest, risk radar, and suggestions for the Insights tab.

    Args:
        board_state: Pre-computed metrics dict from app.py (no DB access here).

    Returns:
        {
          "digest":       str,
          "risks":        [{"message": str, "severity": "high|medium|low"}],
          "suggestions":  [str],
          "health_score": int (0–100),
        }
    """
    llm   = get_llm(temperature=0.3)
    agent = make_insights_agent(llm)

    task = Task(
        description=dedent(f"""
            Analyse the following project board state and produce an intelligence report.

            Board state:
            {json.dumps(board_state, indent=2)}

            Rules:
            - digest: 2–3 sentences, plain English, no jargon
            - risks: only list items that actually need attention (max 5)
            - suggestions: concrete, actionable, prioritised (max 4)
            - health_score: integer 0–100 reflecting overall project health

            Return JSON:
            {{
              "digest": "...",
              "risks": [
                {{"message": "...", "severity": "high|medium|low"}}
              ],
              "suggestions": ["...", "..."],
              "health_score": 72
            }}
        """),
        expected_output="JSON with digest, risks, suggestions, and health_score",
        agent=agent,
    )

    crew = Crew(
        agents=[agent],
        tasks=[task],
        process=Process.sequential,
        verbose=False,
    )

    crew.kickoff()

    raw = task.output.raw if task.output else "{}"
    raw = raw.strip()
    if "```json" in raw:
        raw = raw.split("```json")[1].split("```")[0].strip()
    elif "```" in raw:
        raw = raw.split("```")[1].split("```")[0].strip()

    try:
        return json.loads(raw)
    except Exception:
        return {
            "digest":       "Unable to generate digest at this time.",
            "risks":        [],
            "suggestions":  [],
            "health_score": 0,
            "error":        raw,
        }


# ══════════════════════════════════════════════════════════════════════════════
#  PIPELINE 4 — RETROSPECTIVE ASSISTANT  (bonus: called from Insights tab)
# ══════════════════════════════════════════════════════════════════════════════

def run_retro_crew(sprint_data: dict) -> dict:
    """
    Generates a sprint retrospective report.

    Args:
        sprint_data: {
            sprint_name, goal, total_points, done_points,
            stories: [{title, status, story_points}],
            blocked_tasks: int,
            team_notes: str  (optional free-text from user)
        }

    Returns:
        {
          "went_well":    [str],
          "went_wrong":   [str],
          "action_items": [{"action": str, "owner": str}],
          "summary":      str,
        }
    """
    llm = get_llm(temperature=0.4)

    agent = Agent(
        role="Agile Retrospective Facilitator",
        goal=dedent("""
            Run a structured sprint retrospective based on sprint metrics and outcomes.
            Identify what went well, what didn't, and produce clear action items
            the team can act on in the next sprint.
        """),
        backstory=dedent("""
            You have facilitated hundreds of retrospectives across engineering, marketing,
            and operations teams. You are skilled at finding root causes rather than
            symptoms, and you always end a retro with specific, owned action items.
        """),
        tools=[JSONOutputTool()],
        llm=llm,
        verbose=False,
        allow_delegation=False,
    )

    task = Task(
        description=dedent(f"""
            Run a retrospective for the following sprint.

            Sprint data:
            {json.dumps(sprint_data, indent=2)}

            Produce a structured retrospective report.

            Return JSON:
            {{
              "summary": "2 sentence sprint summary",
              "went_well": ["...", "..."],
              "went_wrong": ["...", "..."],
              "action_items": [
                {{"action": "...", "owner": "Team|Dev|QA|PM", "priority": "high|medium|low"}}
              ]
            }}
        """),
        expected_output="JSON retrospective report",
        agent=agent,
    )

    crew = Crew(agents=[agent], tasks=[task], process=Process.sequential, verbose=False)
    crew.kickoff()

    raw = task.output.raw if task.output else "{}"
    raw = raw.strip()
    if "```json" in raw:
        raw = raw.split("```json")[1].split("```")[0].strip()
    elif "```" in raw:
        raw = raw.split("```")[1].split("```")[0].strip()

    try:
        return json.loads(raw)
    except Exception:
        return {"error": "Could not parse retro output", "raw": raw}
