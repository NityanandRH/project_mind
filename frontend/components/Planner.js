/**
 * Planner.js — ProjectMind Tab 2: AI Project Planner
 */

window.PlannerView = {
  template: '#tpl-planner',

  setup() {
      const { ref, computed, watch, nextTick, onMounted } = Vue;
      const appStore = useAppStore();
      const uiStore  = useUIStore();

      // Use the globals directly or from window
      const api = window.api; 
      const formatDate = window.formatDate;
      const formatFileSize = window.formatFileSize;


      // 2. We no longer use inject(). We rely on the global 'api', 'formatDate', 
      // and 'formatFileSize' defined in app.js (exactly how Board.js does it).

      // ── Session list ──────────────────────────────────────────────────────────
      const sessions        = ref([]);
      const currentSession  = ref(null);

      // ── Chat state ────────────────────────────────────────────────────────────
      const messages        = ref([]);     
      const inputText       = ref('');
      const thinking        = ref(false);  
      const latestPlan      = ref(null);   
      const importing       = ref(false);
      const importResult    = ref(null);   

      // ── File upload ───────────────────────────────────────────────────────────
      const selectedFile    = ref(null);
      const fileInputRef    = ref(null);   
      const uploadLoading   = ref(false);

      // ── Plan preview expansion ────────────────────────────────────────────────
      const expandedFeatures = ref([]);    

      // ── Scroll anchor ─────────────────────────────────────────────────────────
      const chatMessages    = ref(null);   

      // ─────────────────────────────────────────────────────────────────────────
      //  SESSION MANAGEMENT
      // ─────────────────────────────────────────────────────────────────────────

      async function loadSessions() {
        if (!api) return; // Safety check
        try {
          sessions.value = await api.listSessions(appStore.currentProjectId || '');
        } catch (e) {
          console.error('loadSessions:', e.message);
        }
      }

      async function newSession() {
        try {
          const s = await api.createSession({
            project_id: appStore.currentProjectId || null,
            title:      'New Plan',
          });
          sessions.value.unshift(s);
          await openSession(s);
        } catch (e) {
          uiStore.notify.error('Could not create session: ' + e.message);
        }
      }

      async function openSession(sessionMeta) {
        messages.value        = [];
        latestPlan.value      = null;
        importResult.value    = null;
        expandedFeatures.value = [];

        currentSession.value = sessionMeta;

        try {
          const full = await api.getSession(sessionMeta.id);
          messages.value = (full.messages || []).map(m => ({
            role:    m.role,
            content: m.content,
          }));
          scrollToBottom();
        } catch (e) {
          uiStore.notify.error('Could not load session');
        }
      }

      // Safely reload sessions when the project changes
      watch(() => appStore.currentProjectId, async (pid) => {
        messages.value       = [];
        currentSession.value = null;
        latestPlan.value     = null;
        importResult.value   = null;
        
        if (pid) {
          await loadSessions();
        } else {
          sessions.value  = [];
        }
      }, { immediate: true });

      // ─────────────────────────────────────────────────────────────────────────
      //  CHAT — SEND MESSAGE
      // ─────────────────────────────────────────────────────────────────────────

      async function sendMessage() {
        const text = inputText.value.trim();
        if (!text || thinking.value) return;

        messages.value.push({ role: 'user', content: text });
        inputText.value = '';
        thinking.value  = true;
        autoResizeInput();
        scrollToBottom();

        try {
          const res = await api.plannerChat({
            session_id: currentSession.value?.id || null,
            message:    text,
            project_id: appStore.currentProjectId || null,
          });

          if (res.session_id) {
            if (!currentSession.value || currentSession.value.id !== res.session_id) {
              currentSession.value = { id: res.session_id, title: text.slice(0, 60) };
              await loadSessions();
              const found = sessions.value.find(s => s.id === res.session_id);
              if (found) currentSession.value = found;
            }
          }

          const aiMessage = buildAIMessage(res);
          messages.value.push(aiMessage);

          if (res.plan?.features?.length) {
            latestPlan.value   = res.plan;
            importResult.value = null;   
          }

        } catch (e) {
          messages.value.push({
            role:    'assistant',
            content: `⚠ Agent pipeline error: ${e.message}. Check that Flask is running.`,
            isError: true,
          });
        } finally {
          thinking.value = false;
          scrollToBottom();
        }
      }

      function buildAIMessage(res) {
        return {
          role:              'assistant',
          content:           res.reply      || '',
          plan:              res.plan       || null,
          warnings:          res.warnings   || [],
          gaps:              res.gaps       || [],
          estimation_notes:  res.estimation_notes || '',
          isError:           false,
        };
      }

      function onInputKeydown(evt) {
        if (evt.key === 'Enter' && !evt.shiftKey) {
          evt.preventDefault();
          sendMessage();
        }
      }

      function autoResizeInput() {
        nextTick(() => {
          const el = document.getElementById('planner-input');
          if (!el) return;
          el.style.height = 'auto';
          el.style.height = Math.min(el.scrollHeight, 140) + 'px';
        });
      }

      // ─────────────────────────────────────────────────────────────────────────
      //  FILE UPLOAD
      // ─────────────────────────────────────────────────────────────────────────

      function onFileSelect(evt) {
        const file = evt.target.files?.[0];
        if (!file) return;

        const allowed = ['text/plain', 'application/pdf'];
        const extOk   = file.name.endsWith('.txt') || file.name.endsWith('.pdf');

        if (!allowed.includes(file.type) && !extOk) {
          uiStore.notify.error('Only .txt and .pdf files are supported');
          return;
        }
        selectedFile.value = file;
      }

      function clearFile() {
        selectedFile.value = null;
        if (fileInputRef.value) fileInputRef.value.value = '';
      }

      async function uploadFile() {
        if (!selectedFile.value || uploadLoading.value) return;

        uploadLoading.value = true;
        thinking.value      = true;

        messages.value.push({
          role:    'user',
          content: `📎 Uploaded document: **${selectedFile.value.name}** (${formatFileSize(selectedFile.value.size)})`,
          isFile:  true,
        });
        scrollToBottom();

        const form = new FormData();
        form.append('file', selectedFile.value);
        if (currentSession.value?.id) form.append('session_id', currentSession.value.id);
        if (appStore.currentProjectId) form.append('project_id', appStore.currentProjectId);

        try {
          const res = await api.plannerUpload(form);

          if (res.session_id) {
            if (!currentSession.value || currentSession.value.id !== res.session_id) {
              currentSession.value = { id: res.session_id };
              await loadSessions();
              const found = sessions.value.find(s => s.id === res.session_id);
              if (found) currentSession.value = found;
            }
          }

          const aiMessage = buildAIMessage(res);
          messages.value.push(aiMessage);

          if (res.plan?.features?.length) {
            latestPlan.value   = res.plan;
            importResult.value = null;
          }

          clearFile();

        } catch (e) {
          uiStore.notify.error('Upload failed: ' + e.message);
          messages.value.push({
            role:    'assistant',
            content: `⚠ File processing error: ${e.message}`,
            isError: true,
          });
        } finally {
          uploadLoading.value = false;
          thinking.value      = false;
          scrollToBottom();
        }
      }

      // ─────────────────────────────────────────────────────────────────────────
      //  PLAN IMPORT
      // ─────────────────────────────────────────────────────────────────────────

      async function importPlan() {
        if (!latestPlan.value) return;
        if (!appStore.currentProjectId) {
          uiStore.notify.error('Select a project before importing');
          return;
        }
        importing.value = true;
        try {
          const res = await api.importPlan({
            project_id: appStore.currentProjectId,
            plan:       latestPlan.value,
          });

          importResult.value = res.created;   

          uiStore.notify.success(
            `Imported ${res.created.features} features · ${res.created.stories} stories · ${res.created.tasks} tasks`
          );

          await appStore.loadFeatures();
          await appStore.loadStories();

          if (currentSession.value) {
            const s = sessions.value.find(s => s.id === currentSession.value.id);
            if (s) s.imported = true;
          }

          messages.value.push({
            role:    'assistant',
            content: `✅ Plan imported to the Board! Created ${res.created.features} features, ${res.created.stories} stories, and ${res.created.tasks} tasks. Switch to the Board tab to start assigning and prioritising.`,
            isSystem: true,
          });

          latestPlan.value = null;
          scrollToBottom();

        } catch (e) {
          uiStore.notify.error('Import failed: ' + e.message);
        } finally {
          importing.value = false;
        }
      }

      // ─────────────────────────────────────────────────────────────────────────
      //  PLAN PREVIEW HELPERS
      // ─────────────────────────────────────────────────────────────────────────

      function togglePlanFeature(idx) {
        const pos = expandedFeatures.value.indexOf(idx);
        pos === -1
          ? expandedFeatures.value.push(idx)
          : expandedFeatures.value.splice(pos, 1);
      }

      function isPlanFeatureOpen(idx) {
        return expandedFeatures.value.includes(idx);
      }

      function totalStories(plan) {
        return (plan?.features || []).reduce((a, f) => a + (f.stories?.length || 0), 0);
      }

      function totalTasks(plan) {
        return (plan?.features || []).reduce((a, f) =>
          a + (f.stories || []).reduce((b, s) => b + (s.tasks?.length || 0), 0), 0
        );
      }

      function totalPoints(plan) {
        return (plan?.features || []).reduce((a, f) =>
          a + (f.stories || []).reduce((b, s) => b + (s.story_points || 0), 0), 0
        );
      }

      function moscowCounts(plan) {
        const counts = { must: 0, should: 0, could: 0, wont: 0 };
        (plan?.features || []).forEach(f => { counts[f.moscow] = (counts[f.moscow] || 0) + 1; });
        return counts;
      }

      // ─────────────────────────────────────────────────────────────────────────
      //  UTILITY
      // ─────────────────────────────────────────────────────────────────────────

      function scrollToBottom() {
        nextTick(() => {
          if (chatMessages.value) {
            chatMessages.value.scrollTop = chatMessages.value.scrollHeight;
          }
        });
      }

      async function copyMessage(content) {
        try {
          await navigator.clipboard.writeText(content);
          uiStore.notify.success('Copied to clipboard');
        } catch {
          uiStore.notify.error('Copy failed');
        }
      }

      const SUGGESTIONS = [
        'Build a SaaS project management tool for small teams',
        'Plan a 3-month marketing campaign for a product launch',
        'Create an e-commerce platform with inventory and payments',
        'Organise a company-wide migration to a new CRM system',
      ];

      function useSuggestion(text) {
        inputText.value = text;
        autoResizeInput();
        nextTick(() => document.getElementById('planner-input')?.focus());
      }

      const showWelcome = computed(() => messages.value.length === 0 && !thinking.value);
      const sessionTitle = computed(() => currentSession.value?.title || 'New Session');

      return {
        appStore, uiStore, sessions, currentSession, sessionTitle, messages,
        inputText, thinking, showWelcome, chatMessages, latestPlan, importing,
        importResult, expandedFeatures, selectedFile, fileInputRef, uploadLoading,
        loadSessions, newSession, openSession, sendMessage, onInputKeydown,
        autoResizeInput, onFileSelect, clearFile, uploadFile, importPlan,
        togglePlanFeature, isPlanFeatureOpen, totalStories, totalTasks,
        totalPoints, moscowCounts, copyMessage, useSuggestion, SUGGESTIONS,
        
        // Return the globals directly so the template can use them
        formatDate, formatFileSize,
      };
  },
};

(function injectPlannerStyles() {
  const id = 'pm-planner-styles';
  if (document.getElementById(id)) return;

  const style = document.createElement('style');
  style.id    = id;
  style.textContent = `
    .suggestion-bubble {
      display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px;
      border-radius: 99px; border: 1px solid var(--border-light);
      background: var(--bg-elevated); color: var(--text-secondary);
      font-size: 12px; cursor: pointer; transition: all 180ms ease;
      white-space: nowrap; max-width: 280px; overflow: hidden; text-overflow: ellipsis;
    }
    .suggestion-bubble:hover {
      border-color: var(--cyan); color: var(--cyan);
      background: var(--cyan-dim); transform: translateY(-1px);
    }
    .plan-feature-title {
      display: flex; align-items: center; gap: 8px; padding: 8px 12px;
      cursor: pointer; border-bottom: 1px solid var(--border); transition: background 180ms ease;
    }
    .plan-feature-title:last-child { border-bottom: none; }
    .plan-feature-title:hover { background: var(--bg-hover); }
    .plan-story-list { background: var(--bg-base); border-top: 1px solid var(--border); }
    .plan-story-row {
      display: flex; align-items: center; gap: 8px; padding: 6px 12px 6px 28px;
      border-bottom: 1px solid var(--border); font-size: 12px; color: var(--text-secondary);
    }
    .plan-story-row:last-child { border-bottom: none; }
    .plan-story-row::before { content: '└'; color: var(--text-muted); font-size: 11px; flex-shrink: 0; }
    .import-result-banner {
      display: flex; align-items: center; gap: 12px; padding: 10px 14px;
      background: var(--emerald-dim); border: 1px solid var(--emerald);
      border-radius: var(--radius-sm); font-size: 12px; color: var(--emerald); margin-top: 10px;
    }
    .estimation-note {
      display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px;
      background: var(--violet-dim); border: 1px solid var(--violet);
      border-radius: var(--radius-sm); font-size: 12px; color: var(--violet); margin-top: 8px;
    }
    .msg-copy-btn {
      opacity: 0; transition: opacity 180ms ease; padding: 3px 8px;
      border-radius: var(--radius-sm); font-size: 11px; color: var(--text-muted);
      background: var(--bg-elevated); border: 1px solid var(--border);
    }
    .msg-ai:hover .msg-copy-btn { opacity: 1; }
    .msg-copy-btn:hover { color: var(--text-primary); }
    .file-chip {
      display: flex; align-items: center; gap: 6px; padding: 4px 10px 4px 8px;
      background: var(--bg-elevated); border: 1px solid var(--border-light);
      border-radius: 99px; font-size: 12px; color: var(--text-secondary); max-width: 200px;
    }
    .file-chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .file-chip-remove {
      color: var(--text-muted); font-size: 14px; line-height: 1;
      flex-shrink: 0; cursor: pointer; transition: color 150ms ease;
    }
    .file-chip-remove:hover { color: var(--rose); }
    .msg-system {
      text-align: center; font-size: 12px; color: var(--emerald); padding: 8px 16px;
      background: var(--emerald-dim); border: 1px solid var(--emerald);
      border-radius: var(--radius-sm); margin: 4px auto; max-width: 480px;
    }
    .typing-dots { display: inline-flex; align-items: center; gap: 4px; }
    .typing-dots span {
      display: inline-block; width: 6px; height: 6px; background: var(--cyan);
      border-radius: 50%; animation: typingBounce 1.2s ease infinite;
    }
    .typing-dots span:nth-child(2) { animation-delay: 0.2s; }
    .typing-dots span:nth-child(3) { animation-delay: 0.4s; }
    @keyframes typingBounce {
      0%, 80%, 100% { transform: translateY(0); opacity: 0.4; }
      40% { transform: translateY(-5px); opacity: 1; }
    }
    .plan-chevron { font-size: 10px; color: var(--text-muted); transition: transform 180ms ease; flex-shrink: 0; }
    .plan-chevron.open { transform: rotate(90deg); }
    .welcome-suggestions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; max-width: 560px; margin: 0 auto; }
    .session-item-actions { display: none; align-items: center; gap: 4px; margin-left: auto; flex-shrink: 0; }
    .session-item:hover .session-item-actions { display: flex; }
    .session-action-btn {
      padding: 2px 5px; border-radius: 4px; font-size: 11px;
      color: var(--text-muted); transition: all 150ms ease;
    }
    .session-action-btn:hover { background: var(--bg-hover); color: var(--text-primary); }
  `;
  document.head.appendChild(style);
}());