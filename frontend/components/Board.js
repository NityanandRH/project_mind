/**
 * Board.js — ProjectMind Tab 1: Board View
 *
 * Provides two sub-views:
 *   - Kanban   : Drag-and-drop columns (Backlog → Done) powered by SortableJS
 *   - Backlog  : Feature-grouped list view with expand/collapse
 *
 * AI features wired here:
 *   - Board Health Check  : full board analysis with score + suggestions
 *   - Story-level AI      : triggered via the drawer (handled in StoryDrawer)
 *
 * Loaded BEFORE app.js, so stores are referenced lazily inside setup().
 * Exposes itself as window.BoardView so app.js can register the component.
 */

window.BoardView = {
  template: '#tpl-board',

  setup() {
    const { ref, computed, watch, onMounted, onUnmounted, nextTick } = Vue;

    // ── Stores (defined in app.js, available by the time setup() runs) ──────
    const appStore = useAppStore();
    const uiStore  = useUIStore();

    // ── Local state ──────────────────────────────────────────────────────────
    const view            = ref('kanban');     // 'kanban' | 'backlog'
    const selectedSprint  = ref(null);         // null = all sprints
    const openFeatures    = ref([]);           // feature IDs expanded in backlog
    const healthResult    = ref(null);         // AI health check output
    const aiLoading       = ref(false);
    const sortInstances   = ref([]);           // SortableJS instances (for cleanup)
    const searchQuery     = ref('');

    // ── Column definitions ───────────────────────────────────────────────────
    const COLUMNS = [
      { status: 'backlog',     label: 'Backlog',      icon: '○' },
      { status: 'todo',        label: 'To Do',        icon: '◷' },
      { status: 'in_progress', label: 'In Progress',  icon: '◑' },
      { status: 'review',      label: 'Review',       icon: '◕' },
      { status: 'done',        label: 'Done',         icon: '●' },
    ];

    // ── Derived story lists ──────────────────────────────────────────────────

    /** Stories filtered by sprint + search query */
    const filteredStories = computed(() => {
      let list = appStore.stories;

      if (selectedSprint.value !== null) {
        list = list.filter(s => s.sprint_id === selectedSprint.value);
      }

      if (searchQuery.value.trim()) {
        const q = searchQuery.value.toLowerCase();
        list = list.filter(s =>
          s.title.toLowerCase().includes(q) ||
          (s.labels || '').toLowerCase().includes(q) ||
          (s.assignee_name || '').toLowerCase().includes(q)
        );
      }

      return list;
    });

    /** Stories bucketed by Kanban status */
    const storiesByStatus = (status) =>
      filteredStories.value.filter(s => s.status === status);

    /** Stories belonging to a feature (used in backlog view) */
    const storiesForFeature = (featureId) =>
      appStore.stories.filter(s => s.feature_id === featureId);

    // ── Summary counts for the header bar ────────────────────────────────────
    const inProgressCount = computed(() =>
      appStore.stories.filter(s => s.status === 'in_progress').length
    );
    const blockedCount = computed(() =>
      appStore.stories.filter(s => s.status === 'blocked').length
    );
    const totalPoints = computed(() =>
      appStore.stories.reduce((acc, s) => acc + (s.story_points || 0), 0)
    );
    const donePoints = computed(() =>
      appStore.stories.filter(s => s.status === 'done')
                      .reduce((acc, s) => acc + (s.story_points || 0), 0)
    );
    const velocityPct = computed(() =>
      totalPoints.value ? Math.round(donePoints.value / totalPoints.value * 100) : 0
    );

    // ── Backlog expand/collapse ───────────────────────────────────────────────
    function toggleFeature(fid) {
      const idx = openFeatures.value.indexOf(fid);
      idx === -1
        ? openFeatures.value.push(fid)
        : openFeatures.value.splice(idx, 1);
    }

    function expandAll()   { openFeatures.value = appStore.features.map(f => f.id); }
    function collapseAll() { openFeatures.value = []; }

    // Auto-expand all features when switching to backlog view
    watch(view, (v) => {
      if (v === 'backlog') expandAll();
    });

    // Re-init drag-drop when view switches to kanban or stories change
    watch([view, () => appStore.stories.length], async ([v]) => {
      if (v === 'kanban') {
        await nextTick();
        initSortable();
      } else {
        destroySortable();
      }
    });

    // ── SortableJS drag-drop ─────────────────────────────────────────────────
    function initSortable() {
      destroySortable();
      if (typeof Sortable === 'undefined') return;

      COLUMNS.forEach(col => {
        const el = document.getElementById('col-' + col.status);
        if (!el) return;

        const inst = Sortable.create(el, {
          group:     'stories',        // shared group = cards can move between columns
          animation: 160,
          ghostClass: 'story-card--ghost',
          chosenClass: 'story-card--chosen',
          dragClass:   'story-card--drag',
          handle:      '.story-card',
          delay:       80,             // small delay prevents accidental drags on click

          onEnd(evt) {
            // Determine the target column status from the container id
            const targetColId = evt.to.id;                     // e.g. "col-in_progress"
            const newStatus   = targetColId.replace('col-', '');
            const storyId     = parseInt(evt.item.dataset.storyId);

            if (!storyId || !newStatus) return;
            const story = appStore.stories.find(s => s.id === storyId);
            if (!story || story.status === newStatus) return;

            // Optimistic local update so the card stays in place instantly
            appStore.updateStory(storyId, { status: newStatus })
              .then(() => {
                uiStore.notify.success(`Moved to ${newStatus.replace('_', ' ')}`);
              })
              .catch(err => {
                uiStore.notify.error('Move failed: ' + err.message);
                // Reload to revert
                appStore.loadStories();
              });
          },
        });

        sortInstances.value.push(inst);
      });
    }

    function destroySortable() {
      sortInstances.value.forEach(inst => inst.destroy());
      sortInstances.value = [];
    }

    // ── Navigation helpers ────────────────────────────────────────────────────
    function openStory(story) {
      uiStore.openDrawer(story);
    }

    function openNewStory(status = null, featureId = null) {
      const meta = {};
      if (status)    meta.status     = status;
      if (featureId) meta.feature_id = featureId;
      uiStore.openModal('newStory', meta);
    }

    // ── AI Board Health Check ─────────────────────────────────────────────────
    async function runHealthCheck() {
      if (!appStore.currentProjectId) {
        uiStore.notify.error('Select a project first');
        return;
      }
      aiLoading.value    = true;
      healthResult.value = null;

      try {
        healthResult.value = await api.aiBoardHealth(appStore.currentProjectId);
      } catch (e) {
        uiStore.notify.error('Health check failed: ' + e.message);
      } finally {
        aiLoading.value = false;
      }
    }

    function dismissHealth() { healthResult.value = null; }

    // ── Severity colour helper ────────────────────────────────────────────────
    function healthScoreColor(score) {
      if (score >= 75) return 'var(--emerald)';
      if (score >= 50) return 'var(--amber)';
      return 'var(--rose)';
    }

    // ── Sprint quick-actions ──────────────────────────────────────────────────
    async function setSprintActive(sprintId) {
      try {
        // Deactivate all sprints first, then activate selected
        for (const s of appStore.sprints) {
          if (s.status === 'active' && s.id !== sprintId) {
            await appStore.updateSprint(s.id, { status: 'planned' });
          }
        }
        await appStore.updateSprint(sprintId, { status: 'active' });
        uiStore.notify.success('Sprint activated');
      } catch (e) {
        uiStore.notify.error(e.message);
      }
    }

    // ── Quick status cycle on right-click ─────────────────────────────────────
    // (Right-click a card to cycle its status without opening the drawer)
    const STATUS_CYCLE = ['backlog', 'todo', 'in_progress', 'review', 'done'];

    async function cycleStatus(evt, story) {
      evt.preventDefault();
      const idx    = STATUS_CYCLE.indexOf(story.status);
      const next   = STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
      try {
        await appStore.updateStory(story.id, { status: next });
      } catch (e) {
        uiStore.notify.error(e.message);
      }
    }

    // ── Lifecycle ─────────────────────────────────────────────────────────────
    onMounted(async () => {
      await nextTick();
      if (view.value === 'kanban') initSortable();
    });

    onUnmounted(() => {
      destroySortable();
    });

    // ── Expose to template ────────────────────────────────────────────────────
    return {
      // stores
      appStore,
      uiStore,

      // state
      view,
      selectedSprint,
      openFeatures,
      healthResult,
      aiLoading,
      searchQuery,

      // constants
      columns: COLUMNS,

      // computed
      filteredStories,
      inProgressCount,
      blockedCount,
      totalPoints,
      donePoints,
      velocityPct,

      // methods
      storiesByStatus,
      storiesForFeature,
      toggleFeature,
      expandAll,
      collapseAll,
      openStory,
      openNewStory,
      runHealthCheck,
      dismissHealth,
      healthScoreColor,
      setSprintActive,
      cycleStatus,

      // helpers
      initials,
      formatDate,
    };
  },
};

/* ── Inject drag-ghost styles once ──────────────────────────────────────────
   SortableJS adds these classes during drag. Defined here so they live
   alongside the component rather than cluttering index.html. */
(function injectDragStyles() {
  const id = 'pm-drag-styles';
  if (document.getElementById(id)) return;

  const style = document.createElement('style');
  style.id    = id;
  style.textContent = `
    .story-card--ghost {
      opacity: 0.35;
      background: var(--bg-active) !important;
      border: 1px dashed var(--cyan) !important;
    }
    .story-card--chosen {
      box-shadow: 0 0 0 2px var(--cyan), 0 16px 32px rgba(0,0,0,0.5) !important;
      transform: rotate(1.5deg) scale(1.02) !important;
    }
    .story-card--drag {
      opacity: 0.9;
      transform: rotate(1.5deg) scale(1.02);
    }
    /* Highlight column drop target while dragging */
    .kanban-col-body.sortable-over {
      background: var(--cyan-dim);
      outline: 1px dashed var(--cyan-mid);
      border-radius: 0 0 var(--radius-md) var(--radius-md);
    }
  `;
  document.head.appendChild(style);
}());
