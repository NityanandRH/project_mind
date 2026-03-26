/**
 * StoryDrawer.js — ProjectMind: Story Detail Slide-in Panel
 *
 * Opens from the right edge when a story card is clicked on the Board.
 * Provides a full editing surface for a single story without leaving the board:
 *
 *   - Inline title editing (click to edit, Enter/blur to save)
 *   - Quick status buttons (5 states, 1 click)
 *   - Assignee chip picker with AI "Suggest Assignee" 
 *   - Sprint re-assignment dropdown
 *   - Description & Acceptance Criteria editing (click-to-edit)
 *   - Task list with checkbox toggle, status indicator, estimate hours
 *   - Quick-add task (inline input row)
 *   - AI Suggest Tasks  → panel of suggestions, accept individually or all
 *   - AI Generate AC    → replaces textarea contents
 *   - AI Suggest Assignee → card with recommended member + reason
 *   - Labels editing
 *   - Story points pill picker
 *   - Task progress bar (live updates as tasks are toggled)
 *   - "Edit in modal" button → opens full newStory modal pre-filled for edits
 *   - Delete story with confirmation
 *
 * Closes on Escape key, backdrop click, or close button.
 * Exposes itself as window.StoryDrawer so app.js can register the component.
 */

window.StoryDrawer = {
  template: '#tpl-story-drawer',

  setup() {
    const {
      ref, computed, watch, nextTick, onMounted, onUnmounted,
    } = Vue;

    const appStore = useAppStore();
    const uiStore  = useUIStore();

    // ── Core refs ─────────────────────────────────────────────────────────────
    const story     = computed(() => uiStore.storyDrawer);
    const tasks     = ref([]);
    const aiLoading = ref(false);

    // ── AI result panels ──────────────────────────────────────────────────────
    const suggestedTasks      = ref([]);
    const assigneeSuggestion  = ref(null);

    // ── Task quick-add ────────────────────────────────────────────────────────
    const addTaskMode  = ref(false);
    const newTaskTitle = ref('');
    const newTaskHours = ref('');

    // ── Inline field editing ──────────────────────────────────────────────────
    const editingTitle  = ref(false);
    const editingDesc   = ref(false);
    const editingAC     = ref(false);
    const editingLabels = ref(false);

    const draftTitle  = ref('');
    const draftDesc   = ref('');
    const draftAC     = ref('');
    const draftLabels = ref('');

    // ── Status definitions ────────────────────────────────────────────────────
    const STATUSES = [
      { val: 'backlog',     label: 'Backlog',      color: 'var(--text-muted)' },
      { val: 'todo',        label: 'To Do',        color: 'var(--violet)'     },
      { val: 'in_progress', label: 'In Progress',  color: 'var(--cyan)'       },
      { val: 'review',      label: 'Review',       color: 'var(--amber)'      },
      { val: 'done',        label: 'Done',         color: 'var(--emerald)'    },
    ];

    const POINT_OPTIONS = [0, 1, 2, 3, 5, 8, 13];

    // ── Derived ───────────────────────────────────────────────────────────────
    const taskProgress = computed(() => {
      if (!tasks.value.length) return 0;
      return Math.round(tasks.value.filter(t => t.status === 'done').length / tasks.value.length * 100);
    });

    const doneTaskCount = computed(() =>
      tasks.value.filter(t => t.status === 'done').length
    );

    const assignee = computed(() =>
      story.value?.assignee_id
        ? appStore.members.find(m => m.id === story.value.assignee_id) || null
        : null
    );

    const featureName = computed(() =>
      story.value?.feature_id
        ? appStore.features.find(f => f.id === story.value.feature_id)?.title || null
        : null
    );

    const sprintName = computed(() =>
      story.value?.sprint_id
        ? appStore.sprints.find(s => s.id === story.value.sprint_id)?.name || null
        : null
    );

    // ── Load tasks when story changes ─────────────────────────────────────────
    watch(story, async (s, prev) => {
      if (!s) return;
      // Reset all transient state
      tasks.value           = [];
      suggestedTasks.value  = [];
      assigneeSuggestion.value = null;
      addTaskMode.value     = false;
      newTaskTitle.value    = '';
      newTaskHours.value    = '';
      editingTitle.value    = false;
      editingDesc.value     = false;
      editingAC.value       = false;
      editingLabels.value   = false;
      aiLoading.value       = false;

      try {
        tasks.value = await api.getTasks(s.id);
      } catch (e) {
        console.error('loadTasks:', e.message);
      }
    }, { immediate: true });

    // ─────────────────────────────────────────────────────────────────────────
    //  CLOSE
    // ─────────────────────────────────────────────────────────────────────────
    const close = () => uiStore.closeDrawer();

    function onKeydown(e) {
      if (e.key === 'Escape' && uiStore.storyDrawer) close();
    }
    onMounted(()   => document.addEventListener('keydown', onKeydown));
    onUnmounted(() => document.removeEventListener('keydown', onKeydown));

    // ─────────────────────────────────────────────────────────────────────────
    //  INLINE TITLE EDIT
    // ─────────────────────────────────────────────────────────────────────────
    function startEditTitle() {
      draftTitle.value   = story.value.title;
      editingTitle.value = true;
      nextTick(() => document.getElementById('drawer-title-input')?.select());
    }

    async function saveTitle() {
      const trimmed = draftTitle.value.trim();
      if (!trimmed || trimmed === story.value.title) { editingTitle.value = false; return; }
      try {
        const updated = await appStore.updateStory(story.value.id, { title: trimmed });
        uiStore.syncDrawerStory(updated);
      } catch (e) { uiStore.notify.error(e.message); }
      finally { editingTitle.value = false; }
    }

    function onTitleKeydown(e) {
      if (e.key === 'Enter')  { e.preventDefault(); saveTitle(); }
      if (e.key === 'Escape') { editingTitle.value = false; }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  INLINE DESCRIPTION EDIT
    // ─────────────────────────────────────────────────────────────────────────
    function startEditDesc() {
      draftDesc.value   = story.value.description || '';
      editingDesc.value = true;
      nextTick(() => document.getElementById('drawer-desc-input')?.focus());
    }

    async function saveDesc() {
      editingDesc.value = false;
      if (draftDesc.value === (story.value.description || '')) return;
      try {
        const updated = await appStore.updateStory(story.value.id, { description: draftDesc.value });
        uiStore.syncDrawerStory(updated);
      } catch (e) { uiStore.notify.error(e.message); }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  INLINE AC EDIT
    // ─────────────────────────────────────────────────────────────────────────
    function startEditAC() {
      draftAC.value   = story.value.acceptance_criteria || '';
      editingAC.value = true;
      nextTick(() => document.getElementById('drawer-ac-input')?.focus());
    }

    async function saveAC() {
      editingAC.value = false;
      if (draftAC.value === (story.value.acceptance_criteria || '')) return;
      try {
        const updated = await appStore.updateStory(story.value.id, { acceptance_criteria: draftAC.value });
        uiStore.syncDrawerStory(updated);
        uiStore.notify.success('Acceptance criteria saved');
      } catch (e) { uiStore.notify.error(e.message); }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  INLINE LABELS EDIT
    // ─────────────────────────────────────────────────────────────────────────
    function startEditLabels() {
      draftLabels.value   = story.value.labels || '';
      editingLabels.value = true;
      nextTick(() => document.getElementById('drawer-labels-input')?.focus());
    }

    async function saveLabels() {
      editingLabels.value = false;
      if (draftLabels.value === (story.value.labels || '')) return;
      try {
        const updated = await appStore.updateStory(story.value.id, { labels: draftLabels.value });
        uiStore.syncDrawerStory(updated);
      } catch (e) { uiStore.notify.error(e.message); }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  QUICK FIELD UPDATES  (no inline editing UI needed)
    // ─────────────────────────────────────────────────────────────────────────
    async function updateStatus(status) {
      if (story.value.status === status) return;
      try {
        const updated = await appStore.updateStory(story.value.id, { status });
        uiStore.syncDrawerStory(updated);
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function updateAssignee(memberId) {
      const assignee_id = memberId || null;
      try {
        const updated = await appStore.updateStory(story.value.id, { assignee_id });
        uiStore.syncDrawerStory(updated);
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function updateSprint(val) {
      const sprint_id = val ? parseInt(val) : null;
      try {
        const updated = await appStore.updateStory(story.value.id, { sprint_id });
        uiStore.syncDrawerStory(updated);
        uiStore.notify.success(sprint_id ? 'Added to sprint' : 'Removed from sprint');
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function updatePoints(pts) {
      try {
        const updated = await appStore.updateStory(story.value.id, { story_points: pts });
        uiStore.syncDrawerStory(updated);
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function updateFeature(val) {
      const feature_id = val ? parseInt(val) : null;
      if (!feature_id) return;
      try {
        const updated = await appStore.updateStory(story.value.id, { feature_id });
        uiStore.syncDrawerStory(updated);
        uiStore.notify.success('Feature updated');
      } catch (e) { uiStore.notify.error(e.message); }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  TASKS
    // ─────────────────────────────────────────────────────────────────────────
    async function toggleTask(task) {
      const newStatus = task.status === 'done' ? 'todo' : 'done';
      try {
        const updated = await api.updateTask(task.id, { status: newStatus });
        const idx = tasks.value.findIndex(t => t.id === task.id);
        if (idx !== -1) tasks.value[idx] = { ...tasks.value[idx], ...updated };
        // Sync story task counts
        _syncTaskCounts();
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function quickAddTask() {
      const title = newTaskTitle.value.trim();
      if (!title) return;
      const hours = parseFloat(newTaskHours.value) || 0;
      try {
        const t = await api.createTask(story.value.id, {
          title,
          estimate_h: hours || undefined,
        });
        tasks.value.push(t);
        newTaskTitle.value = '';
        newTaskHours.value = '';
        addTaskMode.value  = false;
        _syncTaskCounts();
        uiStore.notify.success('Task added');
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function deleteTask(taskId) {
      try {
        await api.deleteTask(taskId);
        tasks.value = tasks.value.filter(t => t.id !== taskId);
        _syncTaskCounts();
      } catch (e) { uiStore.notify.error(e.message); }
    }

    function _syncTaskCounts() {
      const done  = tasks.value.filter(t => t.status === 'done').length;
      const total = tasks.value.length;
      uiStore.syncDrawerStory({
        ...story.value,
        task_count:        total,
        done_task_count:   done,
        task_progress_pct: total ? Math.round(done / total * 100) : 0,
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  AI — SUGGEST TASKS
    // ─────────────────────────────────────────────────────────────────────────
    async function suggestTasks() {
      aiLoading.value       = true;
      suggestedTasks.value  = [];
      try {
        const res = await api.aiSuggestTasks({ story_id: story.value.id });
        suggestedTasks.value = res.tasks || [];
        if (!suggestedTasks.value.length) uiStore.notify.info('No task suggestions returned');
      } catch (e) { uiStore.notify.error('AI error: ' + e.message); }
      finally { aiLoading.value = false; }
    }

    async function acceptTask(t) {
      try {
        const created = await api.createTask(story.value.id, {
          title:       t.title,
          description: t.description || '',
          estimate_h:  t.estimate_h  || 0,
        });
        tasks.value.push(created);
        suggestedTasks.value = suggestedTasks.value.filter(x => x !== t);
        _syncTaskCounts();
        uiStore.notify.success('Task added');
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function acceptAllTasks() {
      for (const t of [...suggestedTasks.value]) {
        await acceptTask(t);
      }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  AI — GENERATE ACCEPTANCE CRITERIA
    // ─────────────────────────────────────────────────────────────────────────
    async function generateAC() {
      aiLoading.value = true;
      try {
        const res = await api.aiSuggestAC({ story_id: story.value.id });
        if (res.acceptance_criteria) {
          const updated = await appStore.updateStory(story.value.id, {
            acceptance_criteria: res.acceptance_criteria,
          });
          uiStore.syncDrawerStory(updated);
          uiStore.notify.success('Acceptance criteria generated');
        }
      } catch (e) { uiStore.notify.error('AI error: ' + e.message); }
      finally { aiLoading.value = false; }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  AI — SUGGEST ASSIGNEE
    // ─────────────────────────────────────────────────────────────────────────
    async function suggestAssignee() {
      aiLoading.value          = true;
      assigneeSuggestion.value = null;
      try {
        const res = await api.aiSuggestAssignee({ story_id: story.value.id });
        assigneeSuggestion.value = res;
      } catch (e) { uiStore.notify.error('AI error: ' + e.message); }
      finally { aiLoading.value = false; }
    }

    async function applyAssignee() {
      if (!assigneeSuggestion.value?.recommended_member_id) return;
      await updateAssignee(assigneeSuggestion.value.recommended_member_id);
      assigneeSuggestion.value = null;
      uiStore.notify.success('Assignee applied');
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  DELETE STORY
    // ─────────────────────────────────────────────────────────────────────────
    function deleteStory() {
      uiStore.openModal('confirmDelete', {
        type:  'story',
        id:    story.value.id,
        label: story.value.title,
      });
      // The confirm-delete modal will call appStore.deleteStory and close the drawer
      // via a watch on appStore.stories inside the modal component.
      // We also watch here to auto-close the drawer if the story disappears.
    }

    // Auto-close drawer if the story gets deleted from the store
    watch(() => appStore.stories, (list) => {
      if (story.value && !list.find(s => s.id === story.value.id)) {
        uiStore.closeDrawer();
      }
    });

    // ─────────────────────────────────────────────────────────────────────────
    //  OPEN FULL EDIT MODAL
    // ─────────────────────────────────────────────────────────────────────────
    function openEditModal() {
      uiStore.openModal('newStory', { edit: story.value });
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  LABEL HELPERS
    // ─────────────────────────────────────────────────────────────────────────
    const labelList = computed(() =>
      (story.value?.labels || '')
        .split(',')
        .map(l => l.trim())
        .filter(Boolean)
    );

    // ─────────────────────────────────────────────────────────────────────────
    //  EXPOSE
    // ─────────────────────────────────────────────────────────────────────────
    return {
      // stores
      appStore,
      uiStore,

      // state
      story,
      tasks,
      aiLoading,
      suggestedTasks,
      assigneeSuggestion,
      addTaskMode,
      newTaskTitle,
      newTaskHours,

      // inline editing
      editingTitle, draftTitle, startEditTitle, saveTitle, onTitleKeydown,
      editingDesc,  draftDesc,  startEditDesc,  saveDesc,
      editingAC,    draftAC,    startEditAC,    saveAC,
      editingLabels, draftLabels, startEditLabels, saveLabels,

      // computed
      taskProgress,
      doneTaskCount,
      assignee,
      featureName,
      sprintName,
      labelList,

      // constants
      STATUSES,
      POINT_OPTIONS,

      // actions
      close,
      updateStatus,
      updateAssignee,
      updateSprint,
      updatePoints,
      updateFeature,
      toggleTask,
      quickAddTask,
      deleteTask,
      suggestTasks,
      acceptTask,
      acceptAllTasks,
      generateAC,
      suggestAssignee,
      applyAssignee,
      deleteStory,
      openEditModal,

      // utils
      initials,
      formatDate,
    };
  },
};

/* ── StoryDrawer injected styles ─────────────────────────────────────────────
   Extends the shared drawer CSS from index.html.                            */
(function injectDrawerStyles() {
  const id = 'pm-drawer-styles';
  if (document.getElementById(id)) return;

  const style = document.createElement('style');
  style.id    = id;
  style.textContent = `

    /* ── Inline editable field ─────────────────────────────────────────────── */
    .drawer-editable {
      cursor: text;
      border-radius: var(--radius-sm);
      padding: 4px 6px;
      margin: -4px -6px;
      transition: background 150ms ease;
      position: relative;
    }
    .drawer-editable:hover {
      background: var(--bg-hover);
    }
    .drawer-editable:hover::after {
      content: '✎';
      position: absolute;
      right: 4px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 11px;
      color: var(--text-muted);
      pointer-events: none;
    }
    .drawer-editable-active {
      background: var(--bg-elevated) !important;
      outline: 1px solid var(--cyan);
      border-radius: var(--radius-sm);
    }

    /* ── Status button row ─────────────────────────────────────────────────── */
    .status-btn-row {
      display: flex;
      gap: 4px;
      flex-wrap: wrap;
    }
    .status-btn {
      flex: 1;
      min-width: 68px;
      padding: 5px 6px;
      border-radius: var(--radius-sm);
      font-size: 11px;
      font-weight: 600;
      text-align: center;
      border: 1px solid var(--border-light);
      background: var(--bg-elevated);
      color: var(--text-muted);
      cursor: pointer;
      transition: all 180ms ease;
      white-space: nowrap;
    }
    .status-btn:hover    { border-color: currentColor; opacity: 0.8; }
    .status-btn.active   { color: #07090f; }

    /* ── Assignee chips ────────────────────────────────────────────────────── */
    .drawer-assignee-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .drawer-assignee-chip {
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 3px 9px 3px 3px;
      border-radius: 99px;
      border: 1px solid var(--border-light);
      background: var(--bg-elevated);
      cursor: pointer;
      font-size: 11px;
      color: var(--text-secondary);
      transition: all 150ms ease;
    }
    .drawer-assignee-chip:hover  { border-color: var(--cyan); color: var(--cyan); }
    .drawer-assignee-chip.active {
      background: var(--cyan-dim);
      border-color: var(--cyan);
      color: var(--cyan);
    }
    .drawer-chip-avatar {
      width: 20px; height: 20px;
      border-radius: 50%;
      background: var(--bg-active);
      border: 1px solid var(--border-light);
      display: flex; align-items: center; justify-content: center;
      font-size: 9px; font-weight: 700;
      flex-shrink: 0;
    }

    /* ── Task row ──────────────────────────────────────────────────────────── */
    .task-row-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 8px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--bg-base);
      margin-bottom: 4px;
      transition: background 150ms ease;
    }
    .task-row-item:last-child { margin-bottom: 0; }
    .task-row-item:hover { background: var(--bg-elevated); }
    .task-row-item:hover .task-del-btn { opacity: 1; }

    .task-del-btn {
      opacity: 0;
      padding: 1px 5px;
      font-size: 11px;
      color: var(--text-muted);
      border-radius: 4px;
      transition: all 150ms ease;
      flex-shrink: 0;
    }
    .task-del-btn:hover { color: var(--rose); background: var(--rose-dim); }

    /* ── Task progress bar inside drawer ───────────────────────────────────── */
    .drawer-task-progress {
      height: 5px;
      background: var(--bg-active);
      border-radius: 99px;
      overflow: hidden;
      margin-top: 6px;
    }
    .drawer-task-progress-fill {
      height: 100%;
      background: var(--emerald);
      border-radius: 99px;
      transition: width 400ms ease;
    }

    /* ── Story points pills ────────────────────────────────────────────────── */
    .drawer-points-row {
      display: flex;
      gap: 5px;
      flex-wrap: wrap;
    }
    .drawer-point-btn {
      width: 34px; height: 30px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-light);
      background: var(--bg-base);
      color: var(--text-secondary);
      font-family: var(--font-mono);
      font-size: 12px; font-weight: 600;
      display: flex; align-items: center; justify-content: center;
      cursor: pointer;
      transition: all 150ms ease;
    }
    .drawer-point-btn:hover { border-color: var(--cyan); color: var(--cyan); }
    .drawer-point-btn.active {
      background: var(--cyan);
      color: #07090f;
      border-color: var(--cyan);
      box-shadow: 0 0 8px var(--cyan-mid);
    }

    /* ── Label chips ───────────────────────────────────────────────────────── */
    .label-chip {
      font-size: 10px;
      padding: 2px 7px;
      border-radius: 99px;
      background: var(--bg-active);
      border: 1px solid var(--border-light);
      color: var(--text-secondary);
    }

    /* ── Section header ────────────────────────────────────────────────────── */
    .drawer-section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }
    .drawer-section-actions {
      display: flex;
      gap: 5px;
      align-items: center;
    }

    /* ── Quick-add task row ────────────────────────────────────────────────── */
    .quick-add-task-row {
      display: flex;
      gap: 6px;
      align-items: center;
      margin-top: 6px;
      padding: 6px 8px;
      background: var(--bg-elevated);
      border: 1px dashed var(--border-light);
      border-radius: var(--radius-sm);
    }

    /* ── AI panel inside drawer ────────────────────────────────────────────── */
    .drawer-ai-suggestion-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 7px 8px;
      background: var(--bg-base);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      margin-bottom: 5px;
    }
    .drawer-ai-suggestion-row:last-of-type { margin-bottom: 0; }

    /* ── Metadata row in header ────────────────────────────────────────────── */
    .drawer-meta-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      margin-top: 6px;
    }

    /* ── Feature pill ──────────────────────────────────────────────────────── */
    .drawer-feature-pill {
      font-size: 10px;
      padding: 2px 8px;
      border-radius: 99px;
      background: var(--violet-dim);
      border: 1px solid var(--violet);
      color: var(--violet);
      white-space: nowrap;
      max-width: 160px;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* ── Sprint pill ───────────────────────────────────────────────────────── */
    .drawer-sprint-pill {
      font-size: 10px;
      padding: 2px 8px;
      border-radius: 99px;
      background: var(--cyan-dim);
      border: 1px solid var(--cyan-mid);
      color: var(--cyan);
      white-space: nowrap;
    }

  `;
  document.head.appendChild(style);
}());
