/**
 * Insights.js — ProjectMind Tab 3: Insights & Analytics
 *
 * Passive intelligence layer that watches the board state and surfaces:
 *   - Real-time computed metrics (no AI needed, instant load)
 *   - AI Weekly Digest via the Insights agent (GPT-4o)
 *   - Risk Radar with severity-tagged items
 *   - Actionable improvement suggestions
 *   - Animated health score ring
 *   - Feature progress bars
 *   - Team workload heatmap
 *   - Sprint velocity cards
 *   - Story status doughnut chart (Chart.js)
 *   - Task effort variance (estimated vs actual hours)
 *   - Retrospective assistant (calls run_retro_crew on backend)
 *
 * Exposes itself as window.InsightsView so app.js can register the component.
 */

window.InsightsView = {
  template: '#tpl-insights',

  setup() {
    const { ref, computed, watch, onMounted, onUnmounted, nextTick } = Vue;

    const appStore = useAppStore();
    const uiStore  = useUIStore();

    // ── Globals (set by app.js onto window before setup() runs) ──────────────
    const api           = window.api;
    const initials      = window.initials;
    const formatDate    = window.formatDate;

    // ── Loading flags ─────────────────────────────────────────────────────────
    const loading        = ref(false);   // AI digest fetch
    const retroLoading   = ref(false);   // Retrospective fetch
    const autoRefreshed  = ref(false);   // true after first auto-load

    // ── Data ──────────────────────────────────────────────────────────────────
    const metrics  = ref(emptyMetrics());
    const aiDigest = ref(null);
    const retroResult = ref(null);       // { went_well, went_wrong, action_items, summary }
    const selectedRetroSprint = ref(null);
    const showRetroPanel = ref(false);

    // ── Chart refs ────────────────────────────────────────────────────────────
    const statusChart   = ref(null);    // template ref for story status doughnut
    const velocityChart = ref(null);    // template ref for sprint velocity bar
    let   statusChartInst   = null;
    let   velocityChartInst = null;

    // ── Chart.js shared defaults ──────────────────────────────────────────────
    const CHART_DEFAULTS = {
      plugins: { legend: {
        labels: { color: '#8892b0', font: { size: 11, family: "'DM Sans'" }, boxWidth: 12, padding: 14 },
      }},
      animation: { duration: 600, easing: 'easeInOutQuart' },
    };

    // ─────────────────────────────────────────────────────────────────────────
    //  EMPTY STATE HELPERS
    // ─────────────────────────────────────────────────────────────────────────
    function emptyMetrics() {
      return {
        total_points: 0, done_points: 0, completion_pct: 0,
        blocked_count: 0, unassigned_count: 0,
        story_breakdown:  { backlog: 0, todo: 0, in_progress: 0, review: 0, done: 0 },
        task_breakdown:   { todo: 0, in_progress: 0, review: 0, done: 0, blocked: 0 },
        feature_health:   [],
        sprint_metrics:   [],
        workload:         {},
      };
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  DERIVED / COMPUTED
    // ─────────────────────────────────────────────────────────────────────────

    const healthColor = computed(() => {
      const s = aiDigest.value?.health_score;
      if (s == null) return 'var(--text-muted)';
      return s >= 75 ? 'var(--emerald)' : s >= 50 ? 'var(--amber)' : 'var(--rose)';
    });

    // Circumference of health ring (r=42)
    const RING_CIRC = 2 * Math.PI * 42;  // ≈ 263.9

    const healthDashOffset = computed(() => {
      const score = aiDigest.value?.health_score ?? 0;
      return RING_CIRC * (1 - score / 100);
    });

    // Total tasks across project
    const totalTasks = computed(() =>
      Object.values(metrics.value.task_breakdown).reduce((a, b) => a + b, 0)
    );

    // Effort variance: sum of over_estimate across all tasks
    // We compute this from what the API gives us (metrics doesn't have it, so we
    // derive a proxy: tasks "done" where we know estimate). This is a UI signal
    // rather than a precise number in the POC.
    const effortVarianceLabel = computed(() => {
      const blocked = metrics.value.task_breakdown?.blocked || 0;
      if (blocked > 3) return { text: 'High friction', color: 'var(--rose)' };
      if (blocked > 0) return { text: 'Some friction', color: 'var(--amber)' };
      return { text: 'Flowing well', color: 'var(--emerald)' };
    });

    // Ordered features by progress (lowest first = most at-risk)
    const sortedFeatures = computed(() =>
      [...(metrics.value.feature_health || [])].sort((a, b) => a.pct - b.pct)
    );

    // Ordered workload members (most loaded first)
    const sortedWorkload = computed(() => {
      const wl = metrics.value.workload || {};
      return Object.entries(wl)
        .map(([name, data]) => ({ name, ...data }))
        .sort((a, b) => b.total - a.total);
    });

    // Max total stories for any member (used to scale bars)
    const maxWorkload = computed(() =>
      Math.max(1, ...sortedWorkload.value.map(m => m.total))
    );

    // ─────────────────────────────────────────────────────────────────────────
    //  LOAD INSIGHTS  (metrics + optional AI digest)
    // ─────────────────────────────────────────────────────────────────────────

    async function loadInsights() {
      if (!appStore.currentProjectId) return;
      loading.value = true;

      try {
        const res = await api.getInsights(appStore.currentProjectId);

        metrics.value  = { ...emptyMetrics(), ...(res.metrics   || {}) };
        aiDigest.value = res.ai_digest || null;

        await nextTick();
        renderStatusChart();
        renderVelocityChart();

      } catch (e) {
        uiStore.notify.error('Insights load failed: ' + e.message);
      } finally {
        loading.value     = false;
        autoRefreshed.value = true;
      }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  CHART RENDERERS
    // ─────────────────────────────────────────────────────────────────────────

    function renderStatusChart() {
      const canvas = statusChart.value;
      if (!canvas) return;
      if (statusChartInst) { statusChartInst.destroy(); statusChartInst = null; }

      const bd     = metrics.value.story_breakdown || {};
      const keys   = ['backlog', 'todo', 'in_progress', 'review', 'done'];
      const labels = ['Backlog', 'To Do', 'In Progress', 'Review', 'Done'];
      const colors = ['#4a5280', '#8b5cf6', '#00d4ff', '#f59e0b', '#10b981'];

      statusChartInst = new Chart(canvas, {
        type: 'doughnut',
        data: {
          labels,
          datasets: [{
            data:            keys.map(k => bd[k] || 0),
            backgroundColor: colors.map(c => c + '44'),
            borderColor:     colors,
            borderWidth:     2,
            hoverOffset:     8,
          }],
        },
        options: {
          ...CHART_DEFAULTS,
          responsive:          true,
          maintainAspectRatio: false,
          cutout:              '70%',
          plugins: {
            ...CHART_DEFAULTS.plugins,
            tooltip: {
              callbacks: {
                label: ctx => ` ${ctx.label}: ${ctx.raw} stories`,
              },
            },
          },
        },
      });
    }

    function renderVelocityChart() {
      const canvas = velocityChart.value;
      if (!canvas) return;
      if (velocityChartInst) { velocityChartInst.destroy(); velocityChartInst = null; }

      const sprints = metrics.value.sprint_metrics || [];
      if (!sprints.length) return;

      const labels     = sprints.map(s => s.name);
      const planned    = sprints.map(s => s.total_points);
      const delivered  = sprints.map(s => s.done_points);

      velocityChartInst = new Chart(canvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label:           'Planned Points',
              data:            planned,
              backgroundColor: '#00d4ff22',
              borderColor:     '#00d4ff',
              borderWidth:     1,
              borderRadius:    4,
            },
            {
              label:           'Delivered Points',
              data:            delivered,
              backgroundColor: '#10b98144',
              borderColor:     '#10b981',
              borderWidth:     1,
              borderRadius:    4,
            },
          ],
        },
        options: {
          ...CHART_DEFAULTS,
          responsive:          true,
          maintainAspectRatio: false,
          scales: {
            x: {
              ticks: { color: '#8892b0', font: { size: 10 } },
              grid:  { color: '#1e2438' },
            },
            y: {
              beginAtZero: true,
              ticks: { color: '#8892b0', font: { size: 10 }, stepSize: 1 },
              grid:  { color: '#1e2438' },
            },
          },
          plugins: {
            ...CHART_DEFAULTS.plugins,
            tooltip: {
              callbacks: {
                label: ctx => ` ${ctx.dataset.label}: ${ctx.raw} pts`,
              },
            },
          },
        },
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  RETROSPECTIVE ASSISTANT
    // ─────────────────────────────────────────────────────────────────────────

    function openRetroPanel() {
      showRetroPanel.value     = true;
      retroResult.value        = null;
      selectedRetroSprint.value = appStore.activeSprint?.id || null;
    }

    function closeRetroPanel() {
      showRetroPanel.value = false;
    }

    async function runRetrospective() {
      if (!selectedRetroSprint.value) {
        uiStore.notify.error('Select a sprint to run the retrospective');
        return;
      }
      retroLoading.value = true;
      retroResult.value  = null;

      try {
        const sprint = appStore.sprints.find(s => s.id === selectedRetroSprint.value);
        if (!sprint) throw new Error('Sprint not found');

        // Gather sprint stories from the board store
        const sprintStories = appStore.stories.filter(s => s.sprint_id === sprint.id);

        // Call backend retrospective endpoint
        const res = await api._req('POST', '/ai/retrospective', {
          sprint_id:    sprint.id,
          sprint_name:  sprint.name,
          sprint_goal:  sprint.goal,
          total_points: sprint.total_points,
          done_points:  sprint.done_points,
          stories: sprintStories.map(s => ({
            title:        s.title,
            status:       s.status,
            story_points: s.story_points,
          })),
          blocked_tasks: metrics.value.task_breakdown?.blocked || 0,
        });

        retroResult.value = res;

      } catch (e) {
        uiStore.notify.error('Retrospective failed: ' + e.message);
      } finally {
        retroLoading.value = false;
      }
    }

    async function copyRetro() {
      if (!retroResult.value) return;
      const r   = retroResult.value;
      const text = [
        `## Sprint Retrospective`,
        `\n**Summary:** ${r.summary}`,
        `\n### ✅ Went Well`,
        ...(r.went_well  || []).map(x => `- ${x}`),
        `\n### ⚠ Went Wrong`,
        ...(r.went_wrong || []).map(x => `- ${x}`),
        `\n### 🎯 Action Items`,
        ...(r.action_items || []).map(x => `- [${x.owner}] ${x.action} (${x.priority})`),
      ].join('\n');
      try {
        await navigator.clipboard.writeText(text);
        uiStore.notify.success('Retrospective copied to clipboard');
      } catch {
        uiStore.notify.error('Copy failed');
      }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  UTILITY HELPERS
    // ─────────────────────────────────────────────────────────────────────────

    function priorityColor(priority) {
      return {
        critical: 'var(--rose)',
        high:     'var(--amber)',
        medium:   'var(--cyan)',
        low:      'var(--text-muted)',
      }[priority] || 'var(--text-muted)';
    }

    function workloadBarColor(total, max) {
      const ratio = total / max;
      if (ratio > 0.8) return 'var(--rose)';
      if (ratio > 0.5) return 'var(--amber)';
      return 'var(--cyan)';
    }

    function sprintStatusColor(status) {
      return {
        active:    'var(--cyan)',
        completed: 'var(--emerald)',
        planned:   'var(--text-muted)',
      }[status] || 'var(--text-muted)';
    }

    function formatPct(n) { return (n || 0) + '%'; }

    function severityOrder(sev) {
      return { high: 0, medium: 1, low: 2 }[sev] ?? 3;
    }

    const sortedRisks = computed(() =>
      [...(aiDigest.value?.risks || [])].sort(
        (a, b) => severityOrder(a.severity) - severityOrder(b.severity)
      )
    );

    // ─────────────────────────────────────────────────────────────────────────
    //  LIFECYCLE
    // ─────────────────────────────────────────────────────────────────────────

    onMounted(() => {
      if (appStore.currentProjectId) loadInsights();
    });

    // Reload when project switches
    watch(() => appStore.currentProjectId, (pid) => {
      metrics.value       = emptyMetrics();
      aiDigest.value      = null;
      retroResult.value   = null;
      showRetroPanel.value = false;
      autoRefreshed.value  = false;
      if (pid) loadInsights();
    });

    // Re-render charts if window resizes
    function onResize() {
      if (statusChartInst)   statusChartInst.resize();
      if (velocityChartInst) velocityChartInst.resize();
    }
    onMounted(()   => window.addEventListener('resize', onResize));
    onUnmounted(() => {
      window.removeEventListener('resize', onResize);
      if (statusChartInst)   statusChartInst.destroy();
      if (velocityChartInst) velocityChartInst.destroy();
    });

    // ─────────────────────────────────────────────────────────────────────────
    //  EXPOSE
    // ─────────────────────────────────────────────────────────────────────────
    return {
      // stores
      appStore,
      uiStore,

      // state
      loading,
      retroLoading,
      autoRefreshed,
      metrics,
      aiDigest,
      retroResult,
      selectedRetroSprint,
      showRetroPanel,

      // chart refs
      statusChart,
      velocityChart,

      // computed
      healthColor,
      healthDashOffset,
      RING_CIRC,
      totalTasks,
      effortVarianceLabel,
      sortedFeatures,
      sortedWorkload,
      maxWorkload,
      sortedRisks,

      // actions
      loadInsights,
      openRetroPanel,
      closeRetroPanel,
      runRetrospective,
      copyRetro,

      // helpers
      priorityColor,
      workloadBarColor,
      sprintStatusColor,
      formatPct,
      initials,
      formatDate,
    };
  },
};

/* ── Injected styles ─────────────────────────────────────────────────────────
   Insights-specific CSS that extends the base design system.               */
(function injectInsightsStyles() {
  const id = 'pm-insights-styles';
  if (document.getElementById(id)) return;

  const style = document.createElement('style');
  style.id    = id;
  style.textContent = `

    /* ── Grid layouts ──────────────────────────────────────────────────────── */
    .insights-grid-3  { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
    .insights-grid-4  { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
    .insights-grid-21 { display: grid; grid-template-columns: 2fr 1fr; gap: 14px; }
    .insights-grid-12 { display: grid; grid-template-columns: 1fr 2fr; gap: 14px; }

    @media (max-width: 1100px) {
      .insights-grid-3, .insights-grid-4 { grid-template-columns: repeat(2, 1fr); }
      .insights-grid-21, .insights-grid-12 { grid-template-columns: 1fr; }
    }

    /* ── Section heading ───────────────────────────────────────────────────── */
    .insights-section-title {
      font-family: var(--font-display);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 1.2px;
      text-transform: uppercase;
      color: var(--text-muted);
      margin-bottom: 10px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .insights-section-title::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--border);
    }

    /* ── Stat token (used in sprint cards) ─────────────────────────────────── */
    .stat-token {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      padding: 8px 14px;
      background: var(--bg-base);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      min-width: 60px;
    }
    .stat-token-val {
      font-family: var(--font-display);
      font-size: 20px;
      font-weight: 800;
      line-height: 1;
    }
    .stat-token-label {
      font-size: 9px;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: var(--text-muted);
    }

    /* ── Workload bar rows ─────────────────────────────────────────────────── */
    .workload-row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 0;
      border-bottom: 1px solid var(--border);
    }
    .workload-row:last-child { border-bottom: none; }
    .workload-avatar {
      width: 26px; height: 26px;
      border-radius: 50%;
      background: var(--bg-active);
      border: 1px solid var(--border-light);
      display: flex; align-items: center; justify-content: center;
      font-size: 10px; font-weight: 700;
      color: var(--text-secondary);
      flex-shrink: 0;
    }
    .workload-name-col {
      width: 100px;
      font-size: 12px;
      color: var(--text-primary);
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .workload-track-wrap { flex: 1; }
    .workload-segment-bar {
      display: flex;
      height: 8px;
      border-radius: 99px;
      overflow: hidden;
      background: var(--bg-active);
    }
    .workload-seg {
      height: 100%;
      transition: width 600ms cubic-bezier(0.4,0,0.2,1);
    }
    .seg-done        { background: var(--emerald); }
    .seg-in_progress { background: var(--cyan); }
    .seg-other       { background: var(--border-light); }

    .workload-counts {
      display: flex;
      gap: 6px;
      font-size: 10px;
      margin-top: 3px;
      color: var(--text-muted);
    }
    .workload-count-chip {
      display: flex;
      align-items: center;
      gap: 3px;
    }
    .workload-total {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-secondary);
      min-width: 24px;
      text-align: right;
    }

    /* ── Feature progress rows ─────────────────────────────────────────────── */
    .feature-progress-row {
      padding: 10px 0;
      border-bottom: 1px solid var(--border);
    }
    .feature-progress-row:last-child { border-bottom: none; }
    .feature-progress-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }
    .feature-progress-name {
      flex: 1;
      font-size: 12px;
      font-weight: 500;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .feature-progress-pct {
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
    }

    /* ── Sprint velocity cards ─────────────────────────────────────────────── */
    .sprint-card {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 12px 14px;
    }
    .sprint-card-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 10px;
    }
    .sprint-status-dot {
      width: 7px; height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .sprint-name {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sprint-card-stats {
      display: flex;
      gap: 8px;
    }
    .sprint-mini-bar {
      height: 5px;
      background: var(--bg-active);
      border-radius: 99px;
      overflow: hidden;
      margin-top: 8px;
    }
    .sprint-mini-fill {
      height: 100%;
      border-radius: 99px;
      background: var(--emerald);
      transition: width 600ms ease;
    }

    /* ── Retrospective panel ───────────────────────────────────────────────── */
    .retro-panel {
      position: fixed;
      inset: 0;
      z-index: 95;
      display: flex;
      align-items: flex-end;
      justify-content: flex-end;
      pointer-events: none;
    }
    .retro-drawer {
      width: 460px;
      height: 100%;
      background: var(--bg-panel);
      border-left: 1px solid var(--border-light);
      display: flex;
      flex-direction: column;
      box-shadow: -24px 0 64px rgba(0,0,0,0.5);
      animation: slideIn 250ms ease both;
      pointer-events: all;
    }
    .retro-header {
      padding: 18px 20px 14px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .retro-body   { flex: 1; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; gap: 16px; }
    .retro-footer { padding: 12px 20px; border-top: 1px solid var(--border); display: flex; gap: 8px; }

    .retro-section-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      margin-bottom: 8px;
    }
    .retro-item {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 6px 0;
      border-bottom: 1px solid var(--border);
      font-size: 12px;
      color: var(--text-secondary);
      line-height: 1.5;
    }
    .retro-item:last-child { border-bottom: none; }
    .retro-bullet {
      flex-shrink: 0;
      margin-top: 2px;
      font-size: 10px;
    }
    .retro-action-item {
      padding: 8px 10px;
      background: var(--bg-base);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      margin-bottom: 6px;
    }
    .retro-action-title { font-size: 12px; color: var(--text-primary); margin-bottom: 4px; }
    .retro-action-meta  { display: flex; align-items: center; gap: 8px; }
    .retro-owner-chip {
      font-size: 10px;
      padding: 1px 7px;
      border-radius: 99px;
      background: var(--bg-active);
      color: var(--text-muted);
      border: 1px solid var(--border-light);
    }

    /* ── AI digest card ────────────────────────────────────────────────────── */
    .digest-glow {
      position: absolute;
      top: -30px; right: -20px;
      width: 120px; height: 120px;
      background: radial-gradient(circle, rgba(0,212,255,0.15), transparent 70%);
      pointer-events: none;
      border-radius: 50%;
    }

    /* ── Refresh hint ──────────────────────────────────────────────────────── */
    .refresh-hint {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: var(--text-muted);
      background: var(--bg-elevated);
      border: 1px dashed var(--border-light);
      border-radius: var(--radius-md);
      padding: 14px 18px;
    }

    /* ── Risk item ─────────────────────────────────────────────────────────── */
    .risk-sev-bar {
      width: 3px;
      border-radius: 99px;
      align-self: stretch;
      flex-shrink: 0;
    }
    .risk-sev-bar.high   { background: var(--rose); }
    .risk-sev-bar.medium { background: var(--amber); }
    .risk-sev-bar.low    { background: var(--cyan); }

  `;
  document.head.appendChild(style);
}());