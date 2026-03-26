/**
 * Modals.js — ProjectMind Shared Modal System
 *
 * Handles every modal dialog in the app:
 *   - New / Edit Project
 *   - New / Edit Feature
 *   - New / Edit User Story  (with inline AI: AC generation, assignee suggestion)
 *   - New / Edit Sprint
 *   - Add / Edit Team Member
 *   - Delete confirmations
 *
 * Design rules:
 *   - One modal visible at a time (driven by uiStore.modal string key)
 *   - Shared reactive `form` object reset on each open via watcher
 *   - Field-level validation with inline error messages
 *   - Escape key and backdrop click both dismiss
 *   - AI enhancements available inline (no separate drawer needed for creation)
 *
 * Exposes itself as window.AppModals so app.js can register the component.
 */

window.AppModals = {
  template: '#tpl-modals',

  setup() {
    const { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick } = Vue;

    const appStore = useAppStore();
    const uiStore  = useUIStore();

    // ── Shared form state ─────────────────────────────────────────────────────
    const form = reactive({
      // Project
      name:        '',
      description: '',
      goal:        '',
      status:      'active',
      // Member
      email:       '',
      role:        'Developer',
      skills:      '',
      avatar:      '',
      // Feature
      title:       '',
      priority:    'medium',
      moscow:      'should',
      // Story
      feature_id:           null,
      sprint_id:            null,
      assignee_id:          null,
      story_points:         0,
      story_status:         'backlog',
      acceptance_criteria:  '',
      labels:               '',
      // Sprint
      sprint_goal:  '',
      start_date:   '',
      end_date:     '',
      sprint_status: 'planned',
    });

    // ── Validation errors ──────────────────────────────────────────────────────
    const errors = reactive({});

    function clearErrors() {
      Object.keys(errors).forEach(k => delete errors[k]);
    }

    function validate(rules) {
      clearErrors();
      let valid = true;
      for (const [field, checks] of Object.entries(rules)) {
        for (const check of checks) {
          const result = check(form[field]);
          if (result !== true) {
            errors[field] = result;
            valid = false;
            break;
          }
        }
      }
      return valid;
    }

    const required  = (label) => (v) => (v && String(v).trim()) ? true : `${label} is required`;
    const maxLen    = (n) => (v) => (!v || v.length <= n) ? true : `Max ${n} characters`;
    const validDate = () => (v) => (!v || /^\d{4}-\d{2}-\d{2}$/.test(v)) ? true : 'Use YYYY-MM-DD format';

    // ── AI state (used inside the New Story modal) ─────────────────────────────
    const aiLoading        = ref(false);
    const acSuggestion     = ref('');     // AI-generated acceptance criteria
    const assigneeSuggest  = ref(null);   // { recommended_member_id, recommended_name, reason }
    const aiTaskSuggestions = ref([]);    // tasks to pre-populate on story create

    // ── Editing mode ──────────────────────────────────────────────────────────
    // Some modals can be opened in "edit" mode by passing an entity in modalMeta
    const editTarget = computed(() => uiStore.modalMeta?.edit || null);
    const isEditing  = computed(() => !!editTarget.value);
    const modalTitle = computed(() => {
      const titles = {
        newProject:  isEditing.value ? 'Edit Project'    : 'New Project',
        newFeature:  isEditing.value ? 'Edit Feature'    : 'New Feature',
        newStory:    isEditing.value ? 'Edit Story'      : 'New User Story',
        newSprint:   isEditing.value ? 'Edit Sprint'     : 'New Sprint',
        addMember:   isEditing.value ? 'Edit Member'     : 'Add Team Member',
        confirmDelete: 'Confirm Delete',
      };
      return titles[uiStore.modal] || '';
    });

    // ── Reset & seed form when modal opens ────────────────────────────────────
    watch(() => uiStore.modal, (modal) => {
      clearErrors();
      acSuggestion.value      = '';
      assigneeSuggest.value   = null;
      aiTaskSuggestions.value = [];
      aiLoading.value         = false;

      const meta   = uiStore.modalMeta || {};
      const entity = meta.edit || {};

      // Default resets
      Object.assign(form, {
        name:        entity.name        || '',
        description: entity.description || '',
        goal:        entity.goal        || '',
        status:      entity.status      || 'active',
        email:       entity.email       || '',
        role:        entity.role        || 'Developer',
        skills:      entity.skills      || '',
        avatar:      entity.avatar      || '',
        title:       entity.title       || '',
        priority:    entity.priority    || 'medium',
        moscow:      entity.moscow      || 'should',
        // Story fields
        feature_id:          entity.feature_id  || meta.feature_id || appStore.features[0]?.id || null,
        sprint_id:           entity.sprint_id   || meta.sprint_id  || null,
        assignee_id:         entity.assignee_id || null,
        story_points:        entity.story_points || 0,
        story_status:        entity.status      || meta.status || 'backlog',
        acceptance_criteria: entity.acceptance_criteria || '',
        labels:              entity.labels      || '',
        // Sprint fields
        sprint_goal:   entity.goal        || '',
        start_date:    entity.start_date   || '',
        end_date:      entity.end_date     || '',
        sprint_status: entity.status       || 'planned',
      });

      // Auto-focus first input after render
      if (modal) {
        nextTick(() => {
          const firstInput = document.querySelector('.modal input, .modal textarea');
          if (firstInput) firstInput.focus();
        });
      }
    });

    // ── Keyboard shortcut: Escape to close ────────────────────────────────────
    function onKeydown(evt) {
      if (evt.key === 'Escape' && uiStore.modal) uiStore.closeModal();
    }
    onMounted(()   => document.addEventListener('keydown', onKeydown));
    onUnmounted(() => document.removeEventListener('keydown', onKeydown));

    // ─────────────────────────────────────────────────────────────────────────
    //  SUBMIT HANDLERS
    // ─────────────────────────────────────────────────────────────────────────

    async function submitProject() {
      if (!validate({ name: [required('Project name'), maxLen(120)] })) return;

      const data = {
        name:        form.name.trim(),
        description: form.description.trim(),
        goal:        form.goal.trim(),
        status:      form.status,
      };

      try {
        if (isEditing.value) {
          await appStore.updateProject(editTarget.value.id, data);
          uiStore.notify.success('Project updated');
        } else {
          await appStore.createProject(data);
          uiStore.notify.success('Project created!');
        }
        uiStore.closeModal();
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function submitFeature() {
      if (!validate({
        title:    [required('Feature title'), maxLen(200)],
        priority: [required('Priority')],
        moscow:   [required('MoSCoW')],
      })) return;

      const data = {
        title:       form.title.trim(),
        description: form.description.trim(),
        priority:    form.priority,
        moscow:      form.moscow,
        status:      form.status || 'backlog',
      };

      try {
        if (isEditing.value) {
          await appStore.updateFeature(editTarget.value.id, data);
          uiStore.notify.success('Feature updated');
        } else {
          await appStore.createFeature(data);
          uiStore.notify.success('Feature created!');
        }
        uiStore.closeModal();
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function submitStory() {
      if (!validate({
        title:      [required('Story title'), maxLen(200)],
        feature_id: [required('Feature')],
      })) return;

      const data = {
        title:               form.title.trim(),
        description:         form.description.trim(),
        acceptance_criteria: acSuggestion.value || form.acceptance_criteria.trim(),
        priority:            form.priority,
        story_points:        Number(form.story_points) || 0,
        status:              form.story_status,
        labels:              form.labels.trim(),
        assignee_id:         form.assignee_id  || null,
        sprint_id:           form.sprint_id    || null,
      };

      try {
        if (isEditing.value) {
          await appStore.updateStory(editTarget.value.id, data);
          uiStore.syncDrawerStory?.({ ...editTarget.value, ...data });
          uiStore.notify.success('Story updated');
        } else {
          const story = await appStore.createStory(form.feature_id, data);
          // If AI suggested tasks, create them too
          if (aiTaskSuggestions.value.length) {
            for (const t of aiTaskSuggestions.value) {
              await api.createTask(story.id, {
                title:       t.title,
                description: t.description || '',
                estimate_h:  t.estimate_h  || 0,
              });
            }
            uiStore.notify.success(`Story + ${aiTaskSuggestions.value.length} tasks created!`);
          } else {
            uiStore.notify.success('Story created!');
          }
        }
        uiStore.closeModal();
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function submitSprint() {
      if (!validate({
        name:       [required('Sprint name'), maxLen(100)],
        start_date: [validDate()],
        end_date:   [validDate()],
      })) return;

      // Cross-field validation: end must be after start
      if (form.start_date && form.end_date && form.end_date < form.start_date) {
        errors.end_date = 'End date must be after start date';
        return;
      }

      const data = {
        name:       form.name.trim(),
        goal:       form.sprint_goal.trim(),
        start_date: form.start_date,
        end_date:   form.end_date,
        status:     form.sprint_status,
      };

      try {
        if (isEditing.value) {
          await appStore.updateSprint(editTarget.value.id, data);
          uiStore.notify.success('Sprint updated');
        } else {
          await appStore.createSprint(data);
          uiStore.notify.success('Sprint created!');
        }
        uiStore.closeModal();
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function submitMember() {
      if (!validate({
        name:  [required('Name'), maxLen(100)],
        email: [(v) => (!v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) ? true : 'Invalid email'],
        role:  [required('Role')],
      })) return;

      const data = {
        name:   form.name.trim(),
        email:  form.email.trim(),
        role:   form.role,
        skills: form.skills.trim(),
        avatar: form.avatar.trim(),
      };

      try {
        if (isEditing.value) {
          await appStore.updateMember(editTarget.value.id, data);
          await appStore.loadMembers();
          uiStore.notify.success('Member updated');
        } else {
          await appStore.addMember(data);
          uiStore.notify.success('Member added!');
        }
        uiStore.closeModal();
      } catch (e) { uiStore.notify.error(e.message); }
    }

    async function confirmDelete() {
      const meta = uiStore.modalMeta || {};
      try {
        switch (meta.type) {
          case 'project': await appStore.deleteProject(meta.id); break;
          case 'feature': await appStore.deleteFeature(meta.id); break;
          case 'story':   await appStore.deleteStory(meta.id);   break;
          case 'sprint':  await appStore.deleteSprint(meta.id);  break;
          case 'member':  await appStore.removeMember(meta.id);  break;
          default: throw new Error('Unknown entity type: ' + meta.type);
        }
        uiStore.notify.success(`${meta.label || 'Item'} deleted`);
        uiStore.closeModal();
      } catch (e) { uiStore.notify.error(e.message); }
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  INLINE AI HELPERS  (New Story modal only)
    // ─────────────────────────────────────────────────────────────────────────

    async function generateACFromTitle() {
      const title = form.title.trim();
      if (!title) { uiStore.notify.error('Enter a story title first'); return; }
      aiLoading.value    = true;
      acSuggestion.value = '';

      try {
        // We don't have a story_id yet (unsaved), so we call the LLM directly
        // via a small helper endpoint that accepts raw context
        const res = await api._req('POST', '/ai/suggest-ac', {
          story_title:       title,
          story_description: form.description,
          // Pass raw context so backend can handle pre-save calls too
          raw: true,
        });
        acSuggestion.value = res.acceptance_criteria || '';
        if (!acSuggestion.value) uiStore.notify.info('No AC generated — try a more descriptive title');
      } catch (e) {
        uiStore.notify.error('AI error: ' + e.message);
      } finally {
        aiLoading.value = false;
      }
    }

    async function generateTasksFromTitle() {
      const title = form.title.trim();
      if (!title) { uiStore.notify.error('Enter a story title first'); return; }
      aiLoading.value         = true;
      aiTaskSuggestions.value = [];

      try {
        const res = await api._req('POST', '/ai/suggest-tasks', {
          story_title:       title,
          story_description: form.description,
          raw: true,
        });
        aiTaskSuggestions.value = res.tasks || [];
        if (!aiTaskSuggestions.value.length) uiStore.notify.info('No tasks generated');
      } catch (e) {
        uiStore.notify.error('AI error: ' + e.message);
      } finally {
        aiLoading.value = false;
      }
    }

    async function suggestAssigneeForNew() {
      if (!appStore.members.length) { uiStore.notify.error('Add team members first'); return; }
      aiLoading.value       = true;
      assigneeSuggest.value = null;
      try {
        const res = await api._req('POST', '/ai/suggest-assignee', {
          story_title:       form.title,
          story_description: form.description,
          labels:            form.labels,
          members: appStore.members.map(m => ({
            id: m.id, name: m.name, role: m.role, skills: m.skills,
          })),
          raw: true,
        });
        assigneeSuggest.value = res;
      } catch (e) {
        uiStore.notify.error('AI error: ' + e.message);
      } finally {
        aiLoading.value = false;
      }
    }

    function applyAssigneeSuggestion() {
      if (assigneeSuggest.value?.recommended_member_id) {
        form.assignee_id    = assigneeSuggest.value.recommended_member_id;
        assigneeSuggest.value = null;
        uiStore.notify.success('Assignee applied');
      }
    }

    function removeTask(index) {
      aiTaskSuggestions.value.splice(index, 1);
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  COMPUTED HELPERS
    // ─────────────────────────────────────────────────────────────────────────

    // Display name for currently selected assignee
    const assigneeName = computed(() => {
      if (!form.assignee_id) return null;
      return appStore.members.find(m => m.id === form.assignee_id)?.name || null;
    });

    // For delete confirmation modal
    const deleteConfirmText = computed(() => {
      const meta = uiStore.modalMeta || {};
      return `Delete "${meta.label || 'this item'}"? This action cannot be undone.`;
    });

    // Formatted point option label
    const POINT_OPTIONS = [
      { value: 0,  label: '— Not estimated' },
      { value: 1,  label: '1 pt — Trivial'  },
      { value: 2,  label: '2 pts — Small'   },
      { value: 3,  label: '3 pts — Medium'  },
      { value: 5,  label: '5 pts — Large'   },
      { value: 8,  label: '8 pts — X-Large' },
      { value: 13, label: '13 pts — Epic (consider splitting)' },
    ];

    const ROLES = ['Owner', 'Developer', 'Designer', 'QA', 'Stakeholder', 'Manager'];

    const STORY_STATUSES = [
      { value: 'backlog',     label: 'Backlog'     },
      { value: 'todo',        label: 'To Do'       },
      { value: 'in_progress', label: 'In Progress' },
      { value: 'review',      label: 'Review'      },
      { value: 'done',        label: 'Done'        },
    ];

    const SPRINT_STATUSES = [
      { value: 'planned',   label: 'Planned'   },
      { value: 'active',    label: 'Active'    },
      { value: 'completed', label: 'Completed' },
    ];

    // ─────────────────────────────────────────────────────────────────────────
    //  EXPOSE
    // ─────────────────────────────────────────────────────────────────────────
    return {
      appStore,
      uiStore,

      // form + validation
      form,
      errors,

      // computed
      editTarget,
      isEditing,
      modalTitle,
      assigneeName,
      deleteConfirmText,
      POINT_OPTIONS,
      ROLES,
      STORY_STATUSES,
      SPRINT_STATUSES,

      // submit handlers
      submitProject,
      submitFeature,
      submitStory,
      submitSprint,
      submitMember,
      confirmDelete,

      // AI helpers
      aiLoading,
      acSuggestion,
      assigneeSuggest,
      aiTaskSuggestions,
      generateACFromTitle,
      generateTasksFromTitle,
      suggestAssigneeForNew,
      applyAssigneeSuggestion,
      removeTask,

      // utils
      initials,
    };
  },
};

/* ── Inject modal styles ─────────────────────────────────────────────────────
   Extends the base design system with form validation and modal-specific UI. */
(function injectModalStyles() {
  const id = 'pm-modal-styles';
  if (document.getElementById(id)) return;

  const style = document.createElement('style');
  style.id    = id;
  style.textContent = `

    /* ── Field error messages ──────────────────────────────────────────────── */
    .field-error {
      font-size: 11px;
      color: var(--rose);
      margin-top: 4px;
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .form-input.has-error,
    .form-textarea.has-error,
    .form-select.has-error {
      border-color: var(--rose) !important;
      box-shadow: 0 0 0 3px var(--rose-dim) !important;
    }

    /* ── Point selector pills ──────────────────────────────────────────────── */
    .point-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .point-pill {
      padding: 5px 12px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-light);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 12px;
      font-weight: 600;
      font-family: var(--font-mono);
      cursor: pointer;
      transition: all 180ms ease;
    }
    .point-pill:hover { border-color: var(--cyan); color: var(--cyan); }
    .point-pill.selected {
      background: var(--cyan-dim);
      border-color: var(--cyan);
      color: var(--cyan);
      box-shadow: 0 0 0 2px var(--border-glow);
    }

    /* ── Moscow selector pills ─────────────────────────────────────────────── */
    .moscow-grid { display: flex; gap: 6px; flex-wrap: wrap; }
    .moscow-pill {
      padding: 4px 12px;
      border-radius: 99px;
      font-size: 11px; font-weight: 700;
      cursor: pointer;
      transition: all 180ms ease;
      opacity: 0.55;
    }
    .moscow-pill.selected { opacity: 1; box-shadow: 0 0 0 2px currentColor; }
    .moscow-pill:hover    { opacity: 0.85; }

    /* ── Priority selector pills ───────────────────────────────────────────── */
    .priority-grid { display: flex; gap: 6px; }
    .priority-pill {
      flex: 1;
      padding: 5px 8px;
      border-radius: var(--radius-sm);
      font-size: 11px; font-weight: 700;
      text-align: center;
      cursor: pointer;
      transition: all 180ms ease;
      border: 1px solid transparent;
      opacity: 0.5;
    }
    .priority-pill:hover    { opacity: 0.8; }
    .priority-pill.selected { opacity: 1; }
    .priority-pill.critical { border-color: var(--rose);   color: var(--rose);   background: var(--rose-dim);   }
    .priority-pill.high     { border-color: var(--amber);  color: var(--amber);  background: var(--amber-dim);  }
    .priority-pill.medium   { border-color: var(--cyan);   color: var(--cyan);   background: var(--cyan-dim);   }
    .priority-pill.low      { border-color: var(--border); color: var(--text-muted); background: var(--bg-elevated); }

    /* ── Character counter ─────────────────────────────────────────────────── */
    .char-counter {
      font-size: 10px;
      color: var(--text-muted);
      text-align: right;
      margin-top: 2px;
    }
    .char-counter.warn { color: var(--amber); }
    .char-counter.over { color: var(--rose);  }

    /* ── Assignee picker ───────────────────────────────────────────────────── */
    .assignee-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .assignee-chip {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px 4px 4px;
      border-radius: 99px;
      border: 1px solid var(--border-light);
      background: var(--bg-elevated);
      cursor: pointer;
      font-size: 12px;
      color: var(--text-secondary);
      transition: all 180ms ease;
    }
    .assignee-chip:hover { border-color: var(--cyan); color: var(--cyan); }
    .assignee-chip.selected {
      background: var(--cyan-dim);
      border-color: var(--cyan);
      color: var(--cyan);
    }
    .assignee-chip .assignee-chip-avatar {
      width: 22px; height: 22px;
      border-radius: 50%;
      background: var(--bg-active);
      border: 1px solid var(--border-light);
      display: flex; align-items: center; justify-content: center;
      font-size: 9px; font-weight: 700;
    }

    /* ── AI suggestion block inside modal ──────────────────────────────────── */
    .modal-ai-block {
      background: linear-gradient(135deg, rgba(0,212,255,0.05), rgba(139,92,246,0.05));
      border: 1px solid var(--border-glow);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      font-size: 12px;
    }
    .modal-ai-header {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 6px;
      color: var(--cyan);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.3px;
    }
    .modal-ai-text {
      color: var(--text-secondary);
      line-height: 1.6;
      white-space: pre-wrap;
      font-family: var(--font-mono);
      font-size: 11px;
    }

    /* ── Suggested task list inside modal ──────────────────────────────────── */
    .suggested-task-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 5px 8px;
      background: var(--bg-base);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      margin-bottom: 4px;
    }
    .suggested-task-row:last-child { margin-bottom: 0; }
    .suggested-task-title { flex: 1; font-size: 12px; color: var(--text-primary); }
    .suggested-task-est   { font-size: 11px; color: var(--text-muted); font-family: var(--font-mono); }

    /* ── Delete confirmation modal ─────────────────────────────────────────── */
    .delete-warning {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 14px;
      background: var(--rose-dim);
      border: 1px solid var(--rose);
      border-radius: var(--radius-sm);
    }
    .delete-warning-icon { font-size: 22px; flex-shrink: 0; }
    .delete-warning-text { font-size: 13px; color: var(--text-primary); line-height: 1.6; }

    /* ── Modal section divider ─────────────────────────────────────────────── */
    .modal-section-label {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: var(--text-muted);
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .modal-section-label::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--border);
    }

    /* ── Emoji avatar picker ───────────────────────────────────────────────── */
    .emoji-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .emoji-btn {
      width: 30px; height: 30px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      font-size: 15px;
      display: flex; align-items: center; justify-content: center;
      cursor: pointer;
      transition: all 150ms ease;
    }
    .emoji-btn:hover  { border-color: var(--cyan); background: var(--cyan-dim); }
    .emoji-btn.picked { border-color: var(--cyan); background: var(--cyan-dim); box-shadow: 0 0 0 2px var(--border-glow); }

  `;
  document.head.appendChild(style);
}());
