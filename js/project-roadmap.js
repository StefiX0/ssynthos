/**
 * SYNTH OS v2.0 — Project Roadmap & AI Checkpoints Module
 * Renders the collapsible checkpoints drawer triggered by the top LED Progress Bar,
 * handles manual CRUD + auto-recalculated progress %, and integrates Gemini AI
 * milestone suggestions with an interactive user selection/edit modal.
 * Strictly XSS-safe (DOM API / textContent only, zero raw innerHTML, zero emojis).
 */

import { computeCheckpointsProgress } from './firebase-client.js';
import { generateGeminiJson } from './gemini-client.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvg(size, children, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);

  for (const [tag, attrs] of children) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    svg.appendChild(node);
  }
  return svg;
}

function makeCheckpointId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return 'cp_' + crypto.randomUUID().slice(0, 12);
  }
  return 'cp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

export function initProjectRoadmap({ getProject, saveProject }) {
  const triggerBtn = document.getElementById('roadmap-toggle-btn');
  const drawerEl = document.getElementById('roadmap-drawer');
  const ledBarEl = document.getElementById('detail-led-bar');
  const ledFillEl = document.getElementById('detail-led-fill');
  const pctLabelEl = document.getElementById('detail-progress-pct');
  const summaryLabelEl = document.getElementById('detail-progress-summary');
  const listEl = document.getElementById('checkpoints-list');
  const addForm = document.getElementById('checkpoint-add-form');
  const addInput = document.getElementById('checkpoint-add-input');
  const btnAiSuggest = document.getElementById('btn-ai-roadmap');

  // AI Selection Modal elements
  const aiModal = document.getElementById('ai-roadmap-modal');
  const aiListEl = document.getElementById('ai-roadmap-list');
  const aiCountEl = document.getElementById('ai-roadmap-selected-count');
  const aiCustomInput = document.getElementById('ai-roadmap-custom-input');
  const btnAiAddCustom = document.getElementById('btn-ai-roadmap-add-custom');
  const btnAiApply = document.getElementById('btn-ai-roadmap-apply');
  const btnAiClose = document.getElementById('btn-close-ai-roadmap');
  const btnAiCancel = document.getElementById('btn-cancel-ai-roadmap');

  let aiProposals = [];
  let editingCheckpointId = null;
  let isSaving = false;

  function setDrawerOpen(open) {
    triggerBtn.setAttribute('aria-expanded', String(open));
    drawerEl.classList.toggle('hidden', !open);
  }

  triggerBtn.addEventListener('click', () => {
    const isOpen = triggerBtn.getAttribute('aria-expanded') === 'true';
    setDrawerOpen(!isOpen);
  });

  async function persistCheckpoints(nextList, successToast = '') {
    if (isSaving) return;
    isSaving = true;
    try {
      const progress = computeCheckpointsProgress(nextList);
      await saveProject({ checkpoints: nextList, progress });
      if (successToast) {
        window.SynthShell?.showToast(successToast, 'mint');
      }
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'Uložení checkpointů selhalo.', 'danger', 4000);
    } finally {
      isSaving = false;
    }
  }

  function renderCheckpoints(project) {
    const checkpoints = Array.isArray(project?.checkpoints) ? project.checkpoints : [];
    const total = checkpoints.length;
    const doneCount = checkpoints.filter((c) => Boolean(c.done)).length;
    const pct = total > 0 ? computeCheckpointsProgress(checkpoints) : Number(project?.progress) || 0;

    pctLabelEl.textContent = `${pct}%`;
    pctLabelEl.style.color = pct >= 100 ? 'var(--accent-mint)' : 'var(--accent-cyan)';
    summaryLabelEl.textContent =
      total > 0
        ? `${doneCount} / ${total} CHECKPOINTŮ SPLNĚNO`
        : 'ŽÁDNÉ CHECKPOINTY — KLIKNI PRO ROZBALENÍ ROADMAPY';

    ledBarEl.dataset.progress = String(pct);
    ledBarEl.setAttribute('aria-valuenow', String(pct));
    ledBarEl.classList.toggle('is-complete', pct >= 100);
    ledFillEl.style.setProperty('--progress', `${pct}%`);

    listEl.textContent = '';

    if (total === 0) {
      const empty = document.createElement('div');
      empty.className = 'rounded-lg bg-[#0D1015] border border-dashed border-[#2A3444] p-5 text-center';

      const msg = document.createElement('p');
      msg.className = 'font-mono text-xs uppercase tracking-wider text-[#8B949E] m-0';
      msg.textContent = 'Roadmapa je prázdná. Přidej vlastní milník nebo nech AI navrhnout kroky.';

      empty.appendChild(msg);
      listEl.appendChild(empty);
      return;
    }

    checkpoints.forEach((cp, index) => {
      const row = document.createElement('div');
      row.className = cp.done ? 'synth-checkpoint-row is-done' : 'synth-checkpoint-row';

      // Checkbox switch
      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = cp.done ? 'synth-check-btn is-checked' : 'synth-check-btn';
      checkBtn.setAttribute('role', 'checkbox');
      checkBtn.setAttribute('aria-checked', String(Boolean(cp.done)));
      checkBtn.setAttribute('aria-label', `Označit checkpoint ${cp.title}`);
      checkBtn.appendChild(createSvg(13, [['polyline', { points: '20 6 9 17 4 12' }]]));
      checkBtn.addEventListener('click', () => {
        const next = checkpoints.map((item) =>
          item.id === cp.id ? { ...item, done: !item.done } : item
        );
        persistCheckpoints(next);
      });

      // Index code
      const indexBadge = document.createElement('span');
      indexBadge.className = 'font-mono text-[10px] text-[#5A6472] tabular-nums shrink-0';
      indexBadge.textContent = String(index + 1).padStart(2, '0');

      row.appendChild(checkBtn);
      row.appendChild(indexBadge);

      if (editingCheckpointId === cp.id) {
        const editForm = document.createElement('form');
        editForm.className = 'flex-1 flex items-center gap-2 min-w-0';

        const editInput = document.createElement('input');
        editInput.type = 'text';
        editInput.maxLength = 220;
        editInput.value = cp.title;
        editInput.className = 'synth-input !py-1.5 !px-3 !text-sm flex-1 min-w-0';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'synth-btn synth-btn--mint synth-btn--sm shrink-0';
        saveBtn.textContent = 'Uložit';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'synth-btn synth-btn--sm shrink-0';
        cancelBtn.textContent = 'Zrušit';
        cancelBtn.addEventListener('click', () => {
          editingCheckpointId = null;
          renderCheckpoints(getProject());
        });

        editForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const newTitle = editInput.value.trim();
          if (!newTitle) return;
          editingCheckpointId = null;
          const next = checkpoints.map((item) =>
            item.id === cp.id ? { ...item, title: newTitle } : item
          );
          await persistCheckpoints(next, 'Checkpoint upraven.');
        });

        editForm.appendChild(editInput);
        editForm.appendChild(saveBtn);
        editForm.appendChild(cancelBtn);
        row.appendChild(editForm);

        setTimeout(() => editInput.focus(), 20);
      } else {
        const textWrap = document.createElement('div');
        textWrap.className = 'flex-1 min-w-0';

        const titleSpan = document.createElement('span');
        titleSpan.className = cp.done
          ? 'text-sm text-[#8B949E] line-through break-words'
          : 'text-sm text-[#F3F4F6] break-words';
        titleSpan.textContent = cp.title;
        textWrap.appendChild(titleSpan);

        const actions = document.createElement('div');
        actions.className = 'flex items-center gap-1.5 shrink-0';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'synth-icon-btn';
        editBtn.setAttribute('aria-label', `Upravit checkpoint ${cp.title}`);
        editBtn.appendChild(
          createSvg(13, [
            ['path', { d: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7' }],
            ['path', { d: 'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z' }]
          ])
        );
        editBtn.addEventListener('click', () => {
          editingCheckpointId = cp.id;
          renderCheckpoints(getProject());
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'synth-icon-btn synth-icon-btn--danger';
        delBtn.setAttribute('aria-label', `Smazat checkpoint ${cp.title}`);
        delBtn.appendChild(
          createSvg(13, [
            ['polyline', { points: '3 6 5 6 21 6' }],
            ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
          ])
        );
        delBtn.addEventListener('click', () => {
          const next = checkpoints.filter((item) => item.id !== cp.id);
          persistCheckpoints(next, 'Checkpoint odstraněn.');
        });

        actions.appendChild(editBtn);
        actions.appendChild(delBtn);

        row.appendChild(textWrap);
        row.appendChild(actions);
      }

      listEl.appendChild(row);
    });
  }

  // Manual checkpoint add
  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const project = getProject();
    if (!project) return;
    const title = addInput.value.trim();
    if (!title) return;

    const current = Array.isArray(project.checkpoints) ? project.checkpoints : [];
    if (current.length >= 200) {
      window.SynthShell?.showToast('Dosažen maximální limit 200 checkpointů.', 'warn');
      return;
    }

    const next = [...current, { id: makeCheckpointId(), title, done: false, note: '' }];
    addInput.value = '';
    await persistCheckpoints(next, 'Checkpoint přidán.');
  });

  /* ======================================================================
     AI ROADMAP PROPOSAL MODAL
     ====================================================================== */

  function updateAiSelectedCount() {
    const selected = aiProposals.filter((p) => p.selected && p.title.trim().length > 0).length;
    aiCountEl.textContent = `VYBRÁNO: ${selected} / ${aiProposals.length}`;
    btnAiApply.disabled = selected === 0;
  }

  function renderAiProposals() {
    aiListEl.textContent = '';

    aiProposals.forEach((prop, idx) => {
      const row = document.createElement('div');
      row.className = 'flex items-center gap-3 p-2.5 rounded-lg bg-[#0D1015] border border-[#1E242E]';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = prop.selected ? 'synth-check-btn is-checked' : 'synth-check-btn';
      toggleBtn.setAttribute('role', 'checkbox');
      toggleBtn.setAttribute('aria-checked', String(prop.selected));
      toggleBtn.setAttribute('aria-label', `Vybrat návrh ${idx + 1}`);
      toggleBtn.appendChild(createSvg(13, [['polyline', { points: '20 6 9 17 4 12' }]]));
      toggleBtn.addEventListener('click', () => {
        prop.selected = !prop.selected;
        toggleBtn.className = prop.selected ? 'synth-check-btn is-checked' : 'synth-check-btn';
        toggleBtn.setAttribute('aria-checked', String(prop.selected));
        updateAiSelectedCount();
      });

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.maxLength = 220;
      titleInput.value = prop.title;
      titleInput.className = 'synth-input !py-1.5 !px-3 !text-sm flex-1 min-w-0';
      titleInput.setAttribute('aria-label', `Název navrhovaného checkpointu ${idx + 1}`);
      titleInput.addEventListener('input', (e) => {
        prop.title = e.target.value;
        updateAiSelectedCount();
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'synth-icon-btn synth-icon-btn--danger shrink-0';
      removeBtn.setAttribute('aria-label', 'Odebrat návrh');
      removeBtn.appendChild(
        createSvg(13, [
          ['line', { x1: 18, y1: 6, x2: 6, y2: 18 }],
          ['line', { x1: 6, y1: 6, x2: 18, y2: 18 }]
        ])
      );
      removeBtn.addEventListener('click', () => {
        aiProposals.splice(idx, 1);
        renderAiProposals();
      });

      row.appendChild(toggleBtn);
      row.appendChild(titleInput);
      row.appendChild(removeBtn);
      aiListEl.appendChild(row);
    });

    updateAiSelectedCount();
  }

  function closeAiModal() {
    aiModal.classList.add('hidden');
    aiProposals = [];
    aiCustomInput.value = '';
  }

  btnAiAddCustom.addEventListener('click', () => {
    const val = aiCustomInput.value.trim();
    if (!val) return;
    aiProposals.push({ title: val, selected: true });
    aiCustomInput.value = '';
    renderAiProposals();
  });

  aiCustomInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      btnAiAddCustom.click();
    }
  });

  btnAiClose.addEventListener('click', closeAiModal);
  btnAiCancel.addEventListener('click', closeAiModal);
  aiModal.addEventListener('click', (e) => {
    if (e.target === aiModal) closeAiModal();
  });

  btnAiApply.addEventListener('click', async () => {
    const project = getProject();
    if (!project) return;

    const chosen = aiProposals
      .filter((p) => p.selected && p.title.trim().length > 0)
      .map((p) => ({
        id: makeCheckpointId(),
        title: p.title.trim().slice(0, 220),
        done: false,
        note: ''
      }));

    if (chosen.length === 0) return;

    const existing = Array.isArray(project.checkpoints) ? project.checkpoints : [];
    const merged = [...existing, ...chosen].slice(0, 200);

    btnAiApply.disabled = true;
    btnAiApply.textContent = 'UKLÁDÁM...';
    try {
      await persistCheckpoints(merged, `Přidáno ${chosen.length} checkpointů do roadmapy.`);
      closeAiModal();
      setDrawerOpen(true);
    } finally {
      btnAiApply.disabled = false;
      btnAiApply.textContent = 'Přidat vybrané milníky';
    }
  });

  btnAiSuggest.addEventListener('click', async () => {
    const project = getProject();
    if (!project) return;

    const originalText = btnAiSuggest.querySelector('span')?.textContent || 'Navrhnout checkpointy pomocí AI';
    const labelSpan = btnAiSuggest.querySelector('span');
    btnAiSuggest.disabled = true;
    if (labelSpan) labelSpan.textContent = 'GENERUJI ROADMAPU...';

    try {
      const existingTitles = (project.checkpoints || []).map((c) => c.title);
      const prompt = [
        `Projekt: ${project.name}`,
        `Kontext a cíl: ${project.description || 'Není blíže specifikován.'}`,
        project.tags?.length ? `Štítky: ${project.tags.join(', ')}` : '',
        existingTitles.length
          ? `Už existující checkpointy (neopakuj je): ${existingTitles.join(' | ')}`
          : ''
      ]
        .filter(Boolean)
        .join('\n');

      const systemInstruction =
        'Jsi zkušený technický projektový architekt (hardware, firmware, software). Navrhni 6 až 8 konkrétních, logicky seřazených, měřitelných checkpointů (milníků) v češtině pro zadaný projekt. Každý checkpoint má být stručný (max 90 znaků), bez emoji a bez číslování na začátku. Vrať výhradně JSON objekt ve tvaru {"checkpoints": ["Milník 1", "Milník 2", ...]}.';

      const { data } = await generateGeminiJson({
        systemInstruction,
        prompt,
        temperature: 0.35
      });

      const rawItems = Array.isArray(data)
        ? data
        : Array.isArray(data?.checkpoints)
          ? data.checkpoints
          : Array.isArray(data?.milestones)
            ? data.milestones
            : [];

      const parsed = rawItems
        .map((item) => (typeof item === 'string' ? item : item?.title || item?.name || ''))
        .map((s) => String(s).trim().slice(0, 220))
        .filter((s) => s.length > 0);

      if (parsed.length === 0) {
        console.error('[SYNTH Roadmap] AI vrátilo prázdný nebo nečekaný JSON tvar:', data);
        throw new Error('Chyba formátu odpovědi: AI nevrátilo žádné použitelné milníky.');
      }

      aiProposals = parsed.map((title) => ({ title, selected: true }));
      renderAiProposals();
      aiModal.classList.remove('hidden');
    } catch (err) {
      console.error('[SYNTH Roadmap] Generování milníků selhalo:', {
        status: err?.status ?? null,
        apiMessage: err?.apiMessage ?? null,
        message: err?.message,
        error: err
      });
      window.SynthShell?.showToast(
        err?.message || 'Generování milníků selhalo (neznámá chyba).',
        'danger',
        5500
      );
    } finally {
      btnAiSuggest.disabled = false;
      if (labelSpan) labelSpan.textContent = originalText;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !aiModal.classList.contains('hidden')) {
      closeAiModal();
    }
  });

  return {
    render: renderCheckpoints,
    setDrawerOpen
  };
}
