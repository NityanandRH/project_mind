/**
 * app.js — ProjectMind Frontend
 * Vue 3 (CDN) + Pinia + Vue Router — no build step required.
 *
 * Boots the app, defines all Pinia stores, registers global components,
 * and wires up the API layer that talks to Flask (localhost:5000).
 */

const { createApp, ref, computed, reactive, watch, nextTick, onMounted, onUnmounted } = Vue;
const { createPinia, defineStore }        = Pinia;
const { createRouter, createWebHashHistory } = VueRouter;

/* ═══════════════════════════════════════════════════════════════════════════
   API LAYER  — thin fetch wrapper that talks to Flask
═══════════════════════════════════════════════════════════════════════════ */
const BASE = 'http://localhost:5000/api';

const api = {
  async _req(method, path, body = null, isFormData = false) {
    const opts = {
      method,
      headers: isFormData ? {} : { 'Content-Type': 'application/json' },
      body: body
        ? (isFormData ? body : JSON.stringify(body))
        : undefined,
    };
    const res = await fetch(BASE + path, opts);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    return res.json();
  },

  // ── Projects ──────────────────────────────────────────────────────────────
  getProjects:       ()       => api._req('GET',    '/projects'),
  getProject:        (id)     => api._req('GET',    `/projects/${id}`),
  createProject:     (data)   => api._req('POST',   '/projects', data),
  updateProject:     (id, d)  => api._req('PUT',    `/projects/${id}`, d),
  deleteProject:     (id)     => api._req('DELETE', `/projects/${id}`),

  // ── Members ───────────────────────────────────────────────────────────────
  getMembers:        (pid)    => api._req('GET',    `/projects/${pid}/members`),
  addMember:         (pid, d) => api._req('POST',   `/projects/${pid}/members`, d),
  updateMember:      (mid, d) => api._req('PUT',    `/members/${mid}`, d),
  deleteMember:      (mid)    => api._req('DELETE', `/members/${mid}`),

  // ── Sprints ───────────────────────────────────────────────────────────────
  getSprints:        (pid)    => api._req('GET',    `/projects/${pid}/sprints`),
  createSprint:      (pid, d) => api._req('POST',   `/projects/${pid}/sprints`, d),
  updateSprint:      (sid, d) => api._req('PUT',    `/sprints/${sid}`, d),
  deleteSprint:      (sid)    => api._req('DELETE', `/sprints/${sid}`),

  // ── Features ──────────────────────────────────────────────────────────────
  getFeatures:       (pid)    => api._req('GET',    `/projects/${pid}/features`),
  createFeature:     (pid, d) => api._req('POST',   `/projects/${pid}/features`, d),
  updateFeature:     (fid, d) => api._req('PUT',    `/features/${fid}`, d),
  deleteFeature:     (fid)    => api._req('DELETE', `/features/${fid}`),
  getFeature:        (fid)    => api._req('GET',    `/features/${fid}`),

  // ── Stories ───────────────────────────────────────────────────────────────
  getProjectStories: (pid, params = {}) => {
    const q = new URLSearchParams(params).toString();
    return api._req('GET', `/projects/${pid}/stories${q ? '?' + q : ''}`);
  },
  getStories:        (fid)    => api._req('GET',    `/features/${fid}/stories`),
  createStory:       (fid, d) => api._req('POST',   `/features/${fid}/stories`, d),
  getStory:          (sid)    => api._req('GET',    `/stories/${sid}`),
  updateStory:       (sid, d) => api._req('PUT',    `/stories/${sid}`, d),
  deleteStory:       (sid)    => api._req('DELETE', `/stories/${sid}`),

  // ── Tasks ─────────────────────────────────────────────────────────────────
  getTasks:          (sid)    => api._req('GET',    `/stories/${sid}/tasks`),
  createTask:        (sid, d) => api._req('POST',   `/stories/${sid}/tasks`, d),
  updateTask:        (tid, d) => api._req('PUT',    `/tasks/${tid}`, d),
  deleteTask:        (tid)    => api._req('DELETE', `/tasks/${tid}`),

  // ── Planner ───────────────────────────────────────────────────────────────
  listSessions:  (pid)  => api._req('GET',  `/planner/sessions?project_id=${pid || ''}`),
  createSession: (data) => api._req('POST', '/planner/sessions', data),
  getSession:    (sid)  => api._req('GET',  `/planner/sessions/${sid}`),
  plannerChat:   (data) => api._req('POST', '/planner/chat', data),
  plannerUpload: (form) => api._req('POST', '/planner/upload', form, true),
  importPlan:    (data) => api._req('POST', '/planner/import', data),

  // ── Board AI ──────────────────────────────────────────────────────────────
  aiSuggestTasks:    (data) => api._req('POST', '/ai/suggest-tasks',    data),
  aiSuggestAC:       (data) => api._req('POST', '/ai/suggest-ac',       data),
  aiSuggestAssignee: (data) => api._req('POST', '/ai/suggest-assignee', data),
  aiBoardHealth:     (pid)  => api._req('GET',  `/ai/board-health/${pid}`),

  // ── Insights ──────────────────────────────────────────────────────────────
  getInsights: (pid) => api._req('GET', `/insights/${pid}`),
};


/* ═══════════════════════════════════════════════════════════════════════════
   GLOBAL HELPERS
═══════════════════════════════════════════════════════════════════════════ */
function initials(name = '') {
  return name.trim().split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2);
}

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function formatFileSize(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024)        return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

/* ── Expose globals to window so component files (Planner.js, Insights.js)
   can access them inside setup() which runs after app.js boots.          */
window.api            = api;
window.initials       = initials;
window.formatDate     = formatDate;
window.formatDateTime = formatDateTime;
window.formatFileSize = formatFileSize;


/* ═══════════════════════════════════════════════════════════════════════════
   STORE 1 — APP STORE  (projects, members, features, stories, sprints)
═══════════════════════════════════════════════════════════════════════════ */
const useAppStore = defineStore('app', () => {

  const projects         = ref([]);
  const currentProjectId = ref(null);
  const members          = ref([]);
  const sprints          = ref([]);
  const features         = ref([]);
  const stories          = ref([]);

  const currentProject = computed(() =>
    projects.value.find(p => p.id === currentProjectId.value) || null
  );

  const activeSprint = computed(() =>
    sprints.value.find(s => s.status === 'active') || sprints.value[0] || null
  );

  // ── Projects ──────────────────────────────────────────────────────────────
  async function loadProjects() {
    projects.value = await api.getProjects();
    if (!currentProjectId.value && projects.value.length) {
      await selectProject(projects.value[0].id);
    }
  }

  async function selectProject(id) {
    currentProjectId.value = id;
    await Promise.all([loadMembers(), loadSprints(), loadFeatures(), loadStories()]);
  }

  async function createProject(data) {
    const p = await api.createProject(data);
    projects.value.unshift(p);
    await selectProject(p.id);
    return p;
  }

  async function updateProject(id, data) {
    const updated = await api.updateProject(id, data);
    const idx = projects.value.findIndex(p => p.id === id);
    if (idx !== -1) projects.value[idx] = { ...projects.value[idx], ...updated };
    return updated;
  }

  async function deleteProject(id) {
    await api.deleteProject(id);
    projects.value = projects.value.filter(p => p.id !== id);
    if (currentProjectId.value === id) {
      currentProjectId.value = projects.value[0]?.id || null;
      if (currentProjectId.value) await selectProject(currentProjectId.value);
      else { members.value = []; sprints.value = []; features.value = []; stories.value = []; }
    }
  }

  // ── Members ───────────────────────────────────────────────────────────────
  async function loadMembers() {
    if (!currentProjectId.value) return;
    members.value = await api.getMembers(currentProjectId.value);
  }

  async function addMember(data) {
    const m = await api.addMember(currentProjectId.value, data);
    members.value.push(m);
    return m;
  }

  async function updateMember(mid, data) {
    const updated = await api.updateMember(mid, data);
    const idx = members.value.findIndex(m => m.id === mid);
    if (idx !== -1) members.value[idx] = { ...members.value[idx], ...updated };
    return updated;
  }

  async function removeMember(mid) {
    await api.deleteMember(mid);
    members.value = members.value.filter(m => m.id !== mid);
  }

  // ── Sprints ───────────────────────────────────────────────────────────────
  async function loadSprints() {
    if (!currentProjectId.value) return;
    sprints.value = await api.getSprints(currentProjectId.value);
  }

  async function createSprint(data) {
    const s = await api.createSprint(currentProjectId.value, data);
    sprints.value.push(s);
    return s;
  }

  async function updateSprint(sid, data) {
    const updated = await api.updateSprint(sid, data);
    const idx = sprints.value.findIndex(s => s.id === sid);
    if (idx !== -1) sprints.value[idx] = { ...sprints.value[idx], ...updated };
    return updated;
  }

  async function deleteSprint(sid) {
    await api.deleteSprint(sid);
    sprints.value = sprints.value.filter(s => s.id !== sid);
    stories.value = stories.value.map(s =>
      s.sprint_id === sid ? { ...s, sprint_id: null } : s
    );
  }

  // ── Features ──────────────────────────────────────────────────────────────
  async function loadFeatures() {
    if (!currentProjectId.value) return;
    features.value = await api.getFeatures(currentProjectId.value);
  }

  async function createFeature(data) {
    const f = await api.createFeature(currentProjectId.value, data);
    features.value.push(f);
    return f;
  }

  async function updateFeature(fid, data) {
    const updated = await api.updateFeature(fid, data);
    const idx = features.value.findIndex(f => f.id === fid);
    if (idx !== -1) features.value[idx] = { ...features.value[idx], ...updated };
    return updated;
  }

  async function deleteFeature(fid) {
    await api.deleteFeature(fid);
    features.value = features.value.filter(f => f.id !== fid);
    stories.value  = stories.value.filter(s => s.feature_id !== fid);
  }

  // ── Stories ───────────────────────────────────────────────────────────────
  async function loadStories(params = {}) {
    if (!currentProjectId.value) return;
    stories.value = await api.getProjectStories(currentProjectId.value, params);
  }

  async function createStory(featureId, data) {
    const s = await api.createStory(featureId, data);
    stories.value.unshift(s);
    const f = features.value.find(f => f.id === featureId);
    if (f) f.story_count = (f.story_count || 0) + 1;
    return s;
  }

  async function updateStory(sid, data) {
    const updated = await api.updateStory(sid, data);
    const idx = stories.value.findIndex(s => s.id === sid);
    if (idx !== -1) stories.value[idx] = { ...stories.value[idx], ...updated };
    return updated;
  }

  async function deleteStory(sid) {
    const story = stories.value.find(s => s.id === sid);
    await api.deleteStory(sid);
    stories.value = stories.value.filter(s => s.id !== sid);
    if (story) {
      const f = features.value.find(f => f.id === story.feature_id);
      if (f) f.story_count = Math.max(0, (f.story_count || 1) - 1);
    }
  }

  return {
    projects, currentProjectId, members, sprints, features, stories,
    currentProject, activeSprint,
    loadProjects, selectProject,
    createProject, updateProject, deleteProject,
    addMember, loadMembers, updateMember, removeMember,
    createSprint, loadSprints, updateSprint, deleteSprint, deleteSprint,
    createFeature, loadFeatures, updateFeature, deleteFeature,
    loadStories, createStory, updateStory, deleteStory,
  };
});


/* ═══════════════════════════════════════════════════════════════════════════
   STORE 2 — UI STORE  (modals, drawer, toasts)
═══════════════════════════════════════════════════════════════════════════ */
const useUIStore = defineStore('ui', () => {

  // Modal
  const modal     = ref(null);
  const modalMeta = ref({});
  function openModal(name, meta = {}) { modal.value = name; modalMeta.value = meta; }
  function closeModal()               { modal.value = null; modalMeta.value = {}; }

  // Story drawer
  const storyDrawer = ref(null);
  function openDrawer(story)      { storyDrawer.value = story; }
  function closeDrawer()          { storyDrawer.value = null; }
  function syncDrawerStory(updated) {
    if (storyDrawer.value?.id === updated.id) {
      storyDrawer.value = { ...storyDrawer.value, ...updated };
    }
  }

  // Toasts
  const toasts = ref([]);
  let _tid = 0;
  function toast(message, type = 'info', duration = 3500) {
    const id = ++_tid;
    toasts.value.push({ id, message, type });
    setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id); }, duration);
  }
  const notify = {
    success: (msg) => toast(msg, 'success'),
    error:   (msg) => toast(msg, 'error', 5000),
    info:    (msg) => toast(msg, 'info'),
  };

  return {
    modal, modalMeta, openModal, closeModal,
    storyDrawer, openDrawer, closeDrawer, syncDrawerStory,
    toasts, notify,
  };
});


/* ═══════════════════════════════════════════════════════════════════════════
   COMPONENTS — defined in components/*.js, loaded before app.js.
   Each file sets window.BoardView / window.PlannerView / etc.
═══════════════════════════════════════════════════════════════════════════ */
const BoardView    = window.BoardView;
const PlannerView  = window.PlannerView;
const InsightsView = window.InsightsView;
const AppModals    = window.AppModals;
const StoryDrawer  = window.StoryDrawer;

/* ═══════════════════════════════════════════════════════════════════════════
   ROUTER  (hash-based — works with file:// and any static server)
═══════════════════════════════════════════════════════════════════════════ */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    // 1. Explicitly define the root route so it stops redirecting
    { path: '/', component: { template: '<div></div>' } }, 
    
    // 2. Catch-all for anything else
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ],
});


/* ═══════════════════════════════════════════════════════════════════════════
   ROOT COMPONENT
═══════════════════════════════════════════════════════════════════════════ */
const RootApp = {
  setup() {
    const appStore   = useAppStore();
    const uiStore    = useUIStore();
    const currentTab = ref('board');

    onMounted(async () => {
      try {
        await appStore.loadProjects();
      } catch (e) {
        uiStore.notify.error('Cannot reach backend — is Flask running on :5000?');
      }
    });

    return { appStore, uiStore, currentTab, initials };
  },
};


/* ═══════════════════════════════════════════════════════════════════════════
   BOOT
═══════════════════════════════════════════════════════════════════════════ */
const pinia = createPinia();
const app   = createApp(RootApp);

app.use(pinia);
app.use(router);

app.component('board-view',    BoardView);
app.component('planner-view',  PlannerView);
app.component('insights-view', InsightsView);
app.component('app-modals',    AppModals);
app.component('story-drawer',  StoryDrawer);

app.provide('api',            api);
app.provide('initials',       initials);
app.provide('formatDate',     formatDate);
app.provide('formatDateTime', formatDateTime);
app.provide('formatFileSize', formatFileSize);

app.mount('#app');