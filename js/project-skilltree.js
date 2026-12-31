/**
 * SYNTH OS v2.0 — Tab 3: Deep Technical Skill Tree (Interactive Progression Map + Guide)
 * Generates and manages real technical skills required to build the project
 * (not milestones/tasks), structured into discipline branches with progression
 * tiers (basic -> intermediate -> advanced), interactive Skill Detail modal
 * (project application, learning guide & pitfalls, anti-404 resource links,
 * instant MASTERED toggle saved to Firestore), and legacy tree compatibility.
 * Strictly XSS-safe (DOM/SVG API + textContent only, zero raw innerHTML, zero emojis).
 */

import { isSafeHttpUrl } from './firebase-client.js';
import { generateGeminiJson } from './gemini-client.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const BRANCH_COLORS = [
  { label: 'Azurová (Elektronika & Obvody)', hex: '#00E5FF' },
  { label: 'Elektrická máta (Mechanika & CAD)', hex: '#00FFA3' },
  { label: 'Jantarová (Firmware & Embedded)', hex: '#F59E0B' },
  { label: 'Fialová (Software & Systémy)', hex: '#A78BFA' },
  { label: 'Korálová (Výroba & Testování)', hex: '#FB7185' }
];

const DEFAULT_BRANCHES = [
  { id: 'br_electronics', name: 'Elektronika & Obvody', color: '#00E5FF' },
  { id: 'br_mechanics', name: 'Mechanika & CAD', color: '#00FFA3' },
  { id: 'br_firmware', name: 'Firmware & Embedded', color: '#F59E0B' }
];

const STATUS_META = {
  none: { label: 'Neumím', badgeClass: 'synth-badge' },
  learning: { label: 'Učím se', badgeClass: 'synth-badge synth-badge--warn' },
  mastered: { label: 'MASTERED', badgeClass: 'synth-badge synth-badge--mint' }
};

const LEVEL_META = {
  basic: { label: 'ZÁKLADY', order: 0, ringRadius: 182 },
  intermediate: { label: 'POKROČILÉ', order: 1, ringRadius: 246 },
  advanced: { label: 'EXPERT', order: 2, ringRadius: 304 }
};

const IMPORTANCE_META = {
  core: { label: 'CORE', radius: 21 },
  important: { label: 'IMPORTANT', radius: 16 },
  optional: { label: 'OPTIONAL', radius: 12 }
};

function makeId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function truncateLabel(text, maxLen = 19) {
  const str = String(text || '').trim();
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 1) + '...';
}

function sanitizeResourceUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || !isSafeHttpUrl(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeResources(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length && out.length < 6; i++) {
    const item = rawList[i];
    const url = sanitizeResourceUrl(item?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const label = String(item?.label || item?.title || '').trim().slice(0, 120);
    let host = url;
    try {
      host = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      // keep raw
    }
    out.push({ label: label || host, url });
  }
  return out;
}

function getResourceDomainTag(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host.includes('youtube.com') && parsed.pathname.includes('/results')) {
      return 'YOUTUBE SEARCH';
    }
    if (host.includes('google.com') && parsed.pathname.includes('/search')) {
      return 'WEB SEARCH';
    }
    return host.toUpperCase();
  } catch {
    return 'LINK';
  }
}

function hasDeepSkillData(node) {
  if (!node) return false;
  return Boolean(
    (node.application && node.application.trim()) ||
      (node.howToLearn && node.howToLearn.trim()) ||
      (Array.isArray(node.resources) && node.resources.length > 0)
  );
}

function isLegacySkillTree(tree) {
  return tree.nodes.length > 0 && tree.nodes.every((n) => !hasDeepSkillData(n));
}

function getEffectiveLevel(node, nodeById) {
  if (node?.level && LEVEL_META[node.level]) return node.level;
  // Infer progression depth from parent chain for nodes without explicit level
  let depth = 0;
  let cursor = node;
  const visited = new Set([node?.id]);
  while (cursor?.parentId && nodeById.has(cursor.parentId) && depth < 3) {
    const parent = nodeById.get(cursor.parentId);
    if (visited.has(parent.id)) break;
    visited.add(parent.id);
    depth += 1;
    cursor = parent;
  }
  if (depth >= 2) return 'advanced';
  if (depth === 1) return 'intermediate';
  return 'basic';
}

function sortBranchNodesForLearningPath(branchNodes, nodeById) {
  const levelOrder = (n) => LEVEL_META[getEffectiveLevel(n, nodeById)]?.order ?? 0;
  return [...branchNodes].sort((a, b) => {
    const diff = levelOrder(a) - levelOrder(b);
    if (diff !== 0) return diff;
    const impWeight = { core: 0, important: 1, optional: 2 };
    return (impWeight[a.importance] ?? 1) - (impWeight[b.importance] ?? 1);
  });
}

function createExternalLinkIcon() {
  const svg = svgEl('svg', {
    width: '13',
    height: '13',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    class: 'shrink-0 opacity-75'
  });
  svg.appendChild(svgEl('path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }));
  svg.appendChild(svgEl('polyline', { points: '15 3 21 3 21 9' }));
  svg.appendChild(svgEl('line', { x1: '10', y1: '14', x2: '21', y2: '3' }));
  return svg;
}

export function initProjectSkillTree({ getProject, saveProject }) {
  const svgContainer = document.getElementById('skilltree-svg-container');
  const dashboardEl = document.getElementById('skilltree-dashboard');
  const emptyStateEl = document.getElementById('skilltree-empty');
  const legacyBannerEl = document.getElementById('skilltree-legacy-banner');
  const masteryPctEl = document.getElementById('skilltree-mastery-pct');
  const masteryCountsEl = document.getElementById('skilltree-mastery-counts');
  const masteryBarEl = document.getElementById('skilltree-mastery-bar');
  const masteryFillEl = document.getElementById('skilltree-mastery-fill');

  const btnAiGenerate = document.getElementById('btn-skilltree-ai');
  const btnUpgradeAi = document.getElementById('btn-skilltree-upgrade-ai');
  const btnAddNode = document.getElementById('btn-skilltree-add-node');
  const btnAddBranch = document.getElementById('btn-skilltree-add-branch');

  // Node Detail / Edit Modal
  const nodeModal = document.getElementById('skill-node-modal');
  const nodeModalCode = document.getElementById('skill-modal-code');
  const nodeModalTitle = document.getElementById('skill-modal-title');
  const btnToggleEditMode = document.getElementById('btn-skill-toggle-edit');
  const btnCloseNodeModal = document.getElementById('btn-close-skill-modal');

  // Interactive Detail View elements
  const detailViewEl = document.getElementById('skill-detail-view');
  const detailBadgesEl = document.getElementById('skill-detail-badges');
  const btnMasteredToggle = document.getElementById('btn-skill-mastered-toggle');
  const masteredToggleLabel = document.getElementById('skill-mastered-toggle-label');
  const detailStatusBtns = document.querySelectorAll('.js-skill-detail-status-btn');
  const detailMissingBox = document.getElementById('skill-detail-missing-box');
  const btnEnrichAi = document.getElementById('btn-skill-enrich-ai');
  const sectionAppEl = document.getElementById('skill-section-application');
  const detailAppEl = document.getElementById('skill-detail-application');
  const sectionHowToEl = document.getElementById('skill-section-howto');
  const detailHowToEl = document.getElementById('skill-detail-howto');
  const sectionResourcesEl = document.getElementById('skill-section-resources');
  const detailResourcesEl = document.getElementById('skill-detail-resources');
  const detailNotesInput = document.getElementById('skill-detail-notes-input');
  const btnSaveDetailNotes = document.getElementById('btn-skill-save-notes');

  // Create / Edit Form elements
  const nodeForm = document.getElementById('skill-node-form');
  const nodeTitleInput = document.getElementById('skill-input-title');
  const nodeBranchSelect = document.getElementById('skill-input-branch');
  const nodeLevelSelect = document.getElementById('skill-input-level');
  const nodeParentSelect = document.getElementById('skill-input-parent');
  const nodeImportanceSelect = document.getElementById('skill-input-importance');
  const nodeAppInput = document.getElementById('skill-input-application');
  const nodeHowToInput = document.getElementById('skill-input-howto');
  const nodeNotesInput = document.getElementById('skill-input-notes');
  const nodeStatusBtns = document.querySelectorAll('.js-skill-status-btn');
  const btnDeleteNode = document.getElementById('btn-skill-delete');
  const btnCancelNodeModal = document.getElementById('btn-cancel-skill-modal');
  const btnSubmitNode = document.getElementById('btn-skill-submit');

  // Branch Modal
  const branchModal = document.getElementById('skill-branch-modal');
  const branchForm = document.getElementById('skill-branch-form');
  const branchNameInput = document.getElementById('skill-branch-name');
  const branchColorSelect = document.getElementById('skill-branch-color');
  const btnCloseBranchModal = document.getElementById('btn-close-branch-modal');
  const btnCancelBranchModal = document.getElementById('btn-cancel-branch-modal');

  let activeNodeId = null;
  let modalMode = 'detail'; // 'detail' | 'edit' | 'create'
  let activeFormStatus = 'none';
  let activeBranchFilter = 'all';
  let isSaving = false;
  let isGeneratingTree = false;

  // Populate color options for branch creation
  branchColorSelect.textContent = '';
  BRANCH_COLORS.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.hex;
    opt.textContent = c.label;
    branchColorSelect.appendChild(opt);
  });

  function getTree(project) {
    const raw = project?.skillTree && typeof project.skillTree === 'object' ? project.skillTree : {};
    const branches = Array.isArray(raw.branches) ? raw.branches : [];
    const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
    return { branches, nodes };
  }

  async function persistTree(nextTree, toastMsg = '') {
    if (isSaving) return;
    isSaving = true;
    try {
      await saveProject({ skillTree: nextTree });
      if (toastMsg) window.SynthShell?.showToast(toastMsg, 'mint');
    } catch (err) {
      console.error('[SYNTH SkillTree] Uložení Skill Tree selhalo:', err);
      window.SynthShell?.showToast(err?.message || 'Uložení Skill Tree selhalo.', 'danger', 4500);
    } finally {
      isSaving = false;
    }
  }

  function setFormStatusSelection(status) {
    activeFormStatus = status;
    nodeStatusBtns.forEach((btn) => {
      const isSelected = btn.dataset.status === status;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
  }

  nodeStatusBtns.forEach((btn) => {
    btn.addEventListener('click', () => setFormStatusSelection(btn.dataset.status));
  });

  function populateBranchSelect(branches, selectedId = '') {
    nodeBranchSelect.textContent = '';
    const list = branches.length > 0 ? branches : DEFAULT_BRANCHES;
    list.forEach((br) => {
      const opt = document.createElement('option');
      opt.value = br.id;
      opt.textContent = br.name;
      if (br.id === selectedId) opt.selected = true;
      nodeBranchSelect.appendChild(opt);
    });
  }

  function populateParentSelect(nodes, branchId, currentId, selectedParentId = '') {
    nodeParentSelect.textContent = '';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = 'Žádná (základní uzel větve)';
    nodeParentSelect.appendChild(noneOpt);

    nodes
      .filter((n) => n.branchId === branchId && n.id !== currentId)
      .forEach((candidate) => {
        const opt = document.createElement('option');
        opt.value = candidate.id;
        opt.textContent = candidate.title;
        if (candidate.id === selectedParentId) opt.selected = true;
        nodeParentSelect.appendChild(opt);
      });
  }

  nodeBranchSelect.addEventListener('change', () => {
    const tree = getTree(getProject());
    populateParentSelect(tree.nodes, nodeBranchSelect.value, activeNodeId, '');
  });

  /* ======================================================================
     INTERACTIVE SKILL DETAIL & EDIT MODAL
     ====================================================================== */

  function renderHowToBlocks(container, text) {
    container.textContent = '';
    const lines = String(text || '')
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) return;

    lines.forEach((line) => {
      const p = document.createElement('p');
      p.className = 'm-0';
      p.textContent = line;
      container.appendChild(p);
    });
  }

  function renderDetailView(node, tree) {
    const branch = tree.branches.find((b) => b.id === node.branchId);
    const nodeById = new Map(tree.nodes.map((n) => [n.id, n]));
    const levelKey = getEffectiveLevel(node, nodeById);
    const levelInfo = LEVEL_META[levelKey] || LEVEL_META.basic;
    const impInfo = IMPORTANCE_META[node.importance] || IMPORTANCE_META.important;
    const isMastered = node.status === 'mastered';

    nodeModalCode.textContent = `SKILL // ${(branch?.name || 'OBOR').toUpperCase()} • ${levelInfo.label}`;
    nodeModalTitle.textContent = node.title;
    btnToggleEditMode.classList.remove('hidden');
    btnToggleEditMode.querySelector('span').textContent = 'Upravit uzel';

    // Badges row
    detailBadgesEl.textContent = '';

    if (branch) {
      const brChip = document.createElement('span');
      brChip.className = 'synth-badge';
      brChip.style.borderColor = branch.color;
      brChip.style.color = branch.color;
      brChip.textContent = branch.name;
      detailBadgesEl.appendChild(brChip);
    }

    const lvlChip = document.createElement('span');
    lvlChip.className = 'synth-badge synth-badge--cyan';
    lvlChip.textContent = levelInfo.label;
    detailBadgesEl.appendChild(lvlChip);

    const impChip = document.createElement('span');
    impChip.className = 'synth-badge';
    impChip.textContent = impInfo.label;
    detailBadgesEl.appendChild(impChip);

    if (node.parentId && nodeById.has(node.parentId)) {
      const parentNode = nodeById.get(node.parentId);
      const prereqBtn = document.createElement('button');
      prereqBtn.type = 'button';
      prereqBtn.className = 'synth-badge hover:border-[#00E5FF] cursor-pointer transition-colors';
      prereqBtn.title = `Přejít na prerekvizitu: ${parentNode.title}`;
      prereqBtn.textContent = `NAVAZUJE NA: ${truncateLabel(parentNode.title, 26)}`;
      prereqBtn.addEventListener('click', () => openNodeDetail(parentNode));
      detailBadgesEl.appendChild(prereqBtn);
    }

    // Prominent MASTERED toggle button
    btnMasteredToggle.classList.toggle('is-mastered', isMastered);
    btnMasteredToggle.setAttribute('aria-checked', String(isMastered));
    masteredToggleLabel.textContent = isMastered ? 'MASTERED' : 'OZNAČIT MASTERED';

    // Secondary 3-state selector
    detailStatusBtns.forEach((btn) => {
      const isSelected = btn.dataset.status === (node.status || 'none');
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });

    // Deep guide sections
    const hasApp = Boolean(node.application && node.application.trim());
    const hasHowTo = Boolean(node.howToLearn && node.howToLearn.trim());
    const resources = sanitizeResources(node.resources);
    const hasRes = resources.length > 0;
    const missingDeep = !hasApp && !hasHowTo && !hasRes;

    detailMissingBox.classList.toggle('hidden', !missingDeep);

    sectionAppEl.classList.toggle('hidden', !hasApp);
    detailAppEl.textContent = hasApp ? node.application : '';

    sectionHowToEl.classList.toggle('hidden', !hasHowTo);
    renderHowToBlocks(detailHowToEl, hasHowTo ? node.howToLearn : '');

    sectionResourcesEl.classList.toggle('hidden', !hasRes);
    detailResourcesEl.textContent = '';
    resources.forEach((res) => {
      const link = document.createElement('a');
      link.href = res.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'synth-resource-link';

      const textWrap = document.createElement('div');
      textWrap.className = 'min-w-0 flex-1';

      const titleEl = document.createElement('div');
      titleEl.className = 'text-xs font-medium text-[#F3F4F6] truncate';
      titleEl.textContent = res.label;

      const domainEl = document.createElement('div');
      domainEl.className = 'font-mono text-[9px] uppercase tracking-wider text-[#8B949E] mt-0.5 truncate';
      domainEl.textContent = getResourceDomainTag(res.url);

      textWrap.appendChild(titleEl);
      textWrap.appendChild(domainEl);

      link.appendChild(textWrap);
      link.appendChild(createExternalLinkIcon());
      detailResourcesEl.appendChild(link);
    });

    // Personal notes (only overwrite if user isn't actively typing in it)
    if (document.activeElement !== detailNotesInput) {
      detailNotesInput.value = node.notes || '';
    }
  }

  function populateEditForm(node, tree) {
    const branches = tree.branches.length > 0 ? tree.branches : DEFAULT_BRANCHES;
    const branchId = node?.branchId || branches[0].id;
    const nodeById = new Map(tree.nodes.map((n) => [n.id, n]));

    populateBranchSelect(tree.branches, branchId);
    populateParentSelect(tree.nodes, branchId, node?.id || null, node?.parentId || '');

    nodeTitleInput.value = node?.title || '';
    nodeLevelSelect.value = node ? getEffectiveLevel(node, nodeById) : 'basic';
    nodeImportanceSelect.value = node?.importance || 'important';
    nodeAppInput.value = node?.application || '';
    nodeHowToInput.value = node?.howToLearn || '';
    nodeNotesInput.value = node?.notes || '';
    setFormStatusSelection(node?.status || 'none');

    btnDeleteNode.classList.toggle('hidden', !node);
    btnSubmitNode.textContent = node ? 'Uložit změny' : 'Přidat do mapy';
  }

  function showModalMode(mode, node = null) {
    const tree = getTree(getProject());
    modalMode = mode;

    if (mode === 'detail' && node) {
      activeNodeId = node.id;
      detailViewEl.classList.remove('hidden');
      nodeForm.classList.add('hidden');
      renderDetailView(node, tree);
    } else if (mode === 'edit' && node) {
      activeNodeId = node.id;
      detailViewEl.classList.add('hidden');
      nodeForm.classList.remove('hidden');
      nodeModalCode.textContent = 'SKILL // EDIT_NODE';
      nodeModalTitle.textContent = `Upravit: ${node.title}`;
      btnToggleEditMode.classList.remove('hidden');
      btnToggleEditMode.querySelector('span').textContent = 'Zpět na detail';
      populateEditForm(node, tree);
      setTimeout(() => nodeTitleInput.focus(), 30);
    } else {
      activeNodeId = null;
      detailViewEl.classList.add('hidden');
      nodeForm.classList.remove('hidden');
      nodeModalCode.textContent = 'SKILL // NEW_NODE';
      nodeModalTitle.textContent = 'Přidat technickou dovednost';
      btnToggleEditMode.classList.add('hidden');
      populateEditForm(null, tree);
      setTimeout(() => nodeTitleInput.focus(), 30);
    }

    nodeModal.classList.remove('hidden');
  }

  function openNodeDetail(node) {
    showModalMode('detail', node);
  }

  function openCreateNodeModal() {
    showModalMode('create', null);
  }

  function closeNodeModal() {
    nodeModal.classList.add('hidden');
    activeNodeId = null;
    modalMode = 'detail';
    nodeForm.reset();
  }

  function openBranchModal() {
    branchForm.reset();
    branchModal.classList.remove('hidden');
    setTimeout(() => branchNameInput.focus(), 40);
  }

  function closeBranchModal() {
    branchModal.classList.add('hidden');
    branchForm.reset();
  }

  async function updateActiveNodeStatus(nextStatus) {
    const project = getProject();
    if (!project || !activeNodeId) return;
    const tree = getTree(project);
    const target = tree.nodes.find((n) => n.id === activeNodeId);
    if (!target || target.status === nextStatus) return;

    const nodes = tree.nodes.map((n) =>
      n.id === activeNodeId ? { ...n, status: nextStatus } : n
    );
    const toastMsg =
      nextStatus === 'mastered'
        ? `Dovednost „${target.title}“ označena jako MASTERED.`
        : `Stav dovednosti aktualizován (${STATUS_META[nextStatus]?.label || nextStatus}).`;

    await persistTree({ branches: tree.branches, nodes }, toastMsg);
  }

  btnMasteredToggle.addEventListener('click', () => {
    const tree = getTree(getProject());
    const target = tree.nodes.find((n) => n.id === activeNodeId);
    if (!target) return;
    const nextStatus = target.status === 'mastered' ? 'none' : 'mastered';
    updateActiveNodeStatus(nextStatus);
  });

  detailStatusBtns.forEach((btn) => {
    btn.addEventListener('click', () => updateActiveNodeStatus(btn.dataset.status));
  });

  btnSaveDetailNotes.addEventListener('click', async () => {
    const project = getProject();
    if (!project || !activeNodeId) return;
    const tree = getTree(project);
    const nextNotes = detailNotesInput.value.trim();
    const nodes = tree.nodes.map((n) =>
      n.id === activeNodeId ? { ...n, notes: nextNotes } : n
    );
    btnSaveDetailNotes.disabled = true;
    try {
      await persistTree({ branches: tree.branches, nodes }, 'Poznámky uloženy.');
    } finally {
      btnSaveDetailNotes.disabled = false;
    }
  });

  btnToggleEditMode.addEventListener('click', () => {
    const tree = getTree(getProject());
    const node = tree.nodes.find((n) => n.id === activeNodeId);
    if (!node) return;
    if (modalMode === 'detail') {
      showModalMode('edit', node);
    } else {
      showModalMode('detail', node);
    }
  });

  /* ======================================================================
     SVG PROGRESSION NODE MAP RENDERER (3 TIER RINGS + PREREQUISITE EDGES)
     ====================================================================== */

  function renderSvgMap(project, tree) {
    svgContainer.textContent = '';

    const branches = tree.branches;
    const nodes = tree.nodes;
    const nodeById = new Map(nodes.map((n) => [n.id, n]));

    const width = 980;
    const height = 660;
    const cx = width / 2;
    const cy = height / 2;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      class: 'w-full h-auto block select-none',
      role: 'img',
      'aria-label': `Interaktivní Skill Tree mapa projektu ${project?.name || ''}`
    });

    // Concentric progression guide rings
    const ringsGroup = svgEl('g', { opacity: '0.4' });
    const ringSpecs = [
      { r: 104, label: '' },
      { r: LEVEL_META.basic.ringRadius, label: 'ZÁKLADY' },
      { r: LEVEL_META.intermediate.ringRadius, label: 'POKROČILÉ' },
      { r: LEVEL_META.advanced.ringRadius, label: 'EXPERT' }
    ];

    ringSpecs.forEach(({ r, label }) => {
      ringsGroup.appendChild(
        svgEl('circle', {
          cx,
          cy,
          r,
          fill: 'none',
          stroke: '#1E242E',
          'stroke-width': '1',
          'stroke-dasharray': '4 6'
        })
      );
      if (label) {
        const labelAngle = -Math.PI / 4;
        const lx = cx + Math.cos(labelAngle) * r + 6;
        const ly = cy + Math.sin(labelAngle) * r - 4;
        const ringText = svgEl('text', {
          x: lx.toFixed(1),
          y: ly.toFixed(1),
          fill: '#5A6472',
          'font-family': 'JetBrains Mono, monospace',
          'font-size': '8.5',
          'letter-spacing': '0.12em'
        });
        ringText.textContent = label;
        ringsGroup.appendChild(ringText);
      }
    });
    svg.appendChild(ringsGroup);

    const edgesGroup = svgEl('g');
    const nodesGroup = svgEl('g');
    svg.appendChild(edgesGroup);
    svg.appendChild(nodesGroup);

    const branchCount = Math.max(branches.length, 1);
    const branchRadius = 104;
    const sectorSpan = (Math.PI * 2) / branchCount;

    branches.forEach((branch, bIdx) => {
      const dimmed = activeBranchFilter !== 'all' && activeBranchFilter !== branch.id;
      const branchAngle = -Math.PI / 2 + bIdx * sectorSpan;
      const bx = cx + Math.cos(branchAngle) * branchRadius;
      const by = cy + Math.sin(branchAngle) * branchRadius;

      // Edge: Core -> Branch Hub
      edgesGroup.appendChild(
        svgEl('line', {
          x1: cx,
          y1: cy,
          x2: bx.toFixed(1),
          y2: by.toFixed(1),
          stroke: branch.color,
          'stroke-width': '2',
          'stroke-opacity': dimmed ? '0.12' : '0.45'
        })
      );

      // Group nodes in this branch by progression tier (basic / intermediate / advanced)
      const branchNodes = nodes.filter((n) => n.branchId === branch.id);
      const tierBuckets = { basic: [], intermediate: [], advanced: [] };
      branchNodes.forEach((node) => {
        const lvl = getEffectiveLevel(node, nodeById);
        tierBuckets[lvl].push(node);
      });

      // Compute coordinates for every node in this branch first so parent->child edges connect accurately
      const posByNodeId = new Map();
      const maxSpread = Math.min(sectorSpan * 0.82, Math.PI * 0.62);

      ['basic', 'intermediate', 'advanced'].forEach((tierKey) => {
        const bucket = tierBuckets[tierKey];
        const count = bucket.length;
        const baseR = LEVEL_META[tierKey].ringRadius;

        bucket.forEach((node, idx) => {
          const t = count === 1 ? 0 : idx / (count - 1) - 0.5;
          const angle = branchAngle + t * maxSpread;
          const r = count > 3 && idx % 2 === 1 ? baseR + 14 : baseR;
          posByNodeId.set(node.id, {
            x: cx + Math.cos(angle) * r,
            y: cy + Math.sin(angle) * r
          });
        });
      });

      // Draw edges & skill nodes
      branchNodes.forEach((node) => {
        const pos = posByNodeId.get(node.id);
        if (!pos) return;
        const { x: nx, y: ny } = pos;
        const imp = IMPORTANCE_META[node.importance] || IMPORTANCE_META.important;
        const r = imp.radius;

        // Connect from prerequisite parent inside the same branch, or from branch hub
        const parentPos = node.parentId && posByNodeId.has(node.parentId) ? posByNodeId.get(node.parentId) : null;
        const sx = parentPos ? parentPos.x : bx;
        const sy = parentPos ? parentPos.y : by;
        const midX = (sx + nx) / 2;
        const midY = (sy + ny) / 2;

        edgesGroup.appendChild(
          svgEl('path', {
            d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${nx.toFixed(1)} ${ny.toFixed(1)}`,
            fill: 'none',
            stroke: node.status === 'mastered' ? '#00FFA3' : branch.color,
            'stroke-width': node.importance === 'core' ? '2' : '1.4',
            'stroke-opacity': dimmed ? '0.1' : node.status === 'none' ? '0.32' : '0.82',
            'stroke-dasharray': node.status === 'none' ? '4 4' : 'none'
          })
        );

        const g = svgEl('g', {
          class: 'synth-skill-node-group',
          opacity: dimmed ? '0.2' : '1',
          tabindex: '0',
          role: 'button',
          'aria-label': `${node.title} (${STATUS_META[node.status]?.label || 'Neumím'})`
        });

        // Outer halo for learning/mastered
        if (node.status === 'mastered' || node.status === 'learning') {
          g.appendChild(
            svgEl('circle', {
              cx: nx.toFixed(1),
              cy: ny.toFixed(1),
              r: String(r + 5),
              fill: 'none',
              stroke: node.status === 'mastered' ? '#00FFA3' : branch.color,
              'stroke-width': '1.2',
              'stroke-opacity': '0.45'
            })
          );
        }

        const fill =
          node.status === 'mastered'
            ? '#0C241E'
            : node.status === 'learning'
              ? '#111A24'
              : '#0A0D12';

        const stroke =
          node.status === 'mastered'
            ? '#00FFA3'
            : node.status === 'learning'
              ? branch.color
              : '#2A3444';

        g.appendChild(
          svgEl('circle', {
            cx: nx.toFixed(1),
            cy: ny.toFixed(1),
            r: String(r),
            fill,
            stroke,
            'stroke-width': node.importance === 'core' ? '2.4' : '1.8',
            class: 'synth-skill-circle'
          })
        );

        // Inner status glyph
        if (node.status === 'mastered') {
          g.appendChild(
            svgEl('polyline', {
              points: `${(nx - 5).toFixed(1)},${ny.toFixed(1)} ${(nx - 1.5).toFixed(1)},${(ny + 3.5).toFixed(1)} ${(nx + 5.5).toFixed(1)},${(ny - 4).toFixed(1)}`,
              fill: 'none',
              stroke: '#00FFA3',
              'stroke-width': '2.2',
              'stroke-linecap': 'round',
              'stroke-linejoin': 'round'
            })
          );
        } else if (node.status === 'learning') {
          g.appendChild(
            svgEl('circle', {
              cx: nx.toFixed(1),
              cy: ny.toFixed(1),
              r: '4',
              fill: branch.color
            })
          );
        } else {
          g.appendChild(
            svgEl('circle', {
              cx: nx.toFixed(1),
              cy: ny.toFixed(1),
              r: '2.5',
              fill: '#5A6472'
            })
          );
        }

        const label = svgEl('text', {
          x: nx.toFixed(1),
          y: (ny + r + 14).toFixed(1),
          'text-anchor': 'middle',
          fill: node.status === 'mastered' ? '#00FFA3' : '#F3F4F6',
          'font-family': 'JetBrains Mono, monospace',
          'font-size': node.importance === 'core' ? '10' : '9.2',
          'font-weight': node.importance === 'core' ? '600' : '500'
        });
        label.textContent = truncateLabel(node.title, 20);
        g.appendChild(label);

        g.addEventListener('click', () => openNodeDetail(node));
        g.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openNodeDetail(node);
          }
        });

        nodesGroup.appendChild(g);
      });

      // Branch Hub Node
      const bg = svgEl('g', {
        opacity: dimmed ? '0.25' : '1',
        class: 'cursor-pointer'
      });

      bg.appendChild(
        svgEl('circle', {
          cx: bx.toFixed(1),
          cy: by.toFixed(1),
          r: '11',
          fill: '#0D1015',
          stroke: branch.color,
          'stroke-width': '2'
        })
      );
      bg.appendChild(
        svgEl('circle', {
          cx: bx.toFixed(1),
          cy: by.toFixed(1),
          r: '3.5',
          fill: branch.color
        })
      );

      const bLabel = svgEl('text', {
        x: bx.toFixed(1),
        y: (by - 16).toFixed(1),
        'text-anchor': 'middle',
        fill: branch.color,
        'font-family': 'JetBrains Mono, monospace',
        'font-size': '9.5',
        'font-weight': '700',
        'letter-spacing': '0.08em'
      });
      bLabel.textContent = truncateLabel(branch.name.toUpperCase(), 20);
      bg.appendChild(bLabel);

      bg.addEventListener('click', () => {
        activeBranchFilter = activeBranchFilter === branch.id ? 'all' : branch.id;
        renderSkillTree(getProject());
      });

      nodesGroup.appendChild(bg);
    });

    // Central Project Core Node
    const coreGroup = svgEl('g', { class: 'cursor-pointer' });
    coreGroup.appendChild(
      svgEl('circle', {
        cx,
        cy,
        r: '30',
        fill: '#05070A',
        stroke: '#00E5FF',
        'stroke-width': '2'
      })
    );
    coreGroup.appendChild(
      svgEl('circle', {
        cx,
        cy,
        r: '36',
        fill: 'none',
        stroke: '#00E5FF',
        'stroke-width': '1',
        'stroke-opacity': '0.3'
      })
    );
    const coreLabel = svgEl('text', {
      x: cx,
      y: cy + 3,
      'text-anchor': 'middle',
      fill: '#F3F4F6',
      'font-family': 'JetBrains Mono, monospace',
      'font-size': '9.5',
      'font-weight': '700',
      'letter-spacing': '0.1em'
    });
    coreLabel.textContent = 'CORE';
    coreGroup.appendChild(coreLabel);
    coreGroup.addEventListener('click', () => {
      activeBranchFilter = 'all';
      renderSkillTree(getProject());
    });
    nodesGroup.appendChild(coreGroup);

    svgContainer.appendChild(svg);
  }

  /* ======================================================================
     DASHBOARD BRANCH CARDS RENDERER (PROGRESSION ORDER)
     ====================================================================== */

  function renderDashboard(tree) {
    dashboardEl.textContent = '';
    const nodeById = new Map(tree.nodes.map((n) => [n.id, n]));

    tree.branches.forEach((branch) => {
      const rawBranchNodes = tree.nodes.filter((n) => n.branchId === branch.id);
      const branchNodes = sortBranchNodesForLearningPath(rawBranchNodes, nodeById);
      const mastered = branchNodes.filter((n) => n.status === 'mastered').length;

      const card = document.createElement('div');
      card.className = 'rounded-xl bg-[#090C11] border border-[#1E242E] p-4 flex flex-col gap-3';
      if (activeBranchFilter === branch.id) {
        card.style.borderColor = branch.color;
      }

      const header = document.createElement('div');
      header.className = 'flex items-center justify-between gap-2 pb-2.5 border-b border-[#1E242E]';

      const titleBtn = document.createElement('button');
      titleBtn.type = 'button';
      titleBtn.className = 'flex items-center gap-2 text-left bg-transparent border-0 p-0 cursor-pointer';

      const dot = document.createElement('span');
      dot.className = 'w-2.5 h-2.5 rounded-full shrink-0';
      dot.style.backgroundColor = branch.color;
      dot.style.boxShadow = `0 0 8px ${branch.color}`;

      const nameEl = document.createElement('span');
      nameEl.className = 'font-mono text-xs font-bold uppercase tracking-[0.12em] text-[#F3F4F6]';
      nameEl.textContent = branch.name;

      titleBtn.appendChild(dot);
      titleBtn.appendChild(nameEl);
      titleBtn.addEventListener('click', () => {
        activeBranchFilter = activeBranchFilter === branch.id ? 'all' : branch.id;
        renderSkillTree(getProject());
      });

      const counter = document.createElement('span');
      counter.className = 'font-mono text-[10px] text-[#8B949E] tabular-nums';
      counter.textContent = `${mastered}/${branchNodes.length}`;

      header.appendChild(titleBtn);
      header.appendChild(counter);
      card.appendChild(header);

      const list = document.createElement('div');
      list.className = 'flex flex-col gap-1.5';

      if (branchNodes.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'font-mono text-[10px] text-[#5A6472] uppercase tracking-wider';
        empty.textContent = 'Zatím žádné dovednosti';
        list.appendChild(empty);
      } else {
        branchNodes.forEach((node) => {
          const levelKey = getEffectiveLevel(node, nodeById);
          const levelInfo = LEVEL_META[levelKey] || LEVEL_META.basic;
          const resCount = sanitizeResources(node.resources).length;

          const itemBtn = document.createElement('button');
          itemBtn.type = 'button';
          itemBtn.className =
            node.status === 'mastered'
              ? 'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0B1713] border border-[#00FFA3]/30 hover:border-[#00FFA3]/60 text-left cursor-pointer transition-colors'
              : 'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0D1015] border border-[#1E242E] hover:border-[#2A3444] text-left cursor-pointer transition-colors';

          const left = document.createElement('div');
          left.className = 'min-w-0 flex-1';

          const t = document.createElement('div');
          t.className =
            node.status === 'mastered'
              ? 'text-xs font-medium text-[#D1FAE5] truncate'
              : 'text-xs font-medium text-[#F3F4F6] truncate';
          t.textContent = node.title;

          const meta = document.createElement('div');
          meta.className = 'font-mono text-[9px] uppercase tracking-wider text-[#5A6472] mt-0.5 truncate';
          const parts = [levelInfo.label, IMPORTANCE_META[node.importance]?.label || 'IMPORTANT'];
          if (resCount > 0) parts.push(`${resCount} ZDROJE`);
          meta.textContent = parts.join(' // ');

          left.appendChild(t);
          left.appendChild(meta);

          const st = STATUS_META[node.status] || STATUS_META.none;
          const badge = document.createElement('span');
          badge.className = st.badgeClass;
          badge.textContent = st.label;

          itemBtn.appendChild(left);
          itemBtn.appendChild(badge);
          itemBtn.addEventListener('click', () => openNodeDetail(node));
          list.appendChild(itemBtn);
        });
      }

      card.appendChild(list);
      dashboardEl.appendChild(card);
    });
  }

  function renderSkillTree(project) {
    const tree = getTree(project);
    const total = tree.nodes.length;
    const mastered = tree.nodes.filter((n) => n.status === 'mastered').length;
    const learning = tree.nodes.filter((n) => n.status === 'learning').length;
    const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;

    masteryPctEl.textContent = `${pct}%`;
    masteryPctEl.style.color = pct >= 100 ? 'var(--accent-mint)' : 'var(--accent-cyan)';
    masteryCountsEl.textContent = `MASTERED ${mastered} // UČÍM SE ${learning} // CELKEM ${total}`;
    masteryBarEl.dataset.progress = String(pct);
    masteryBarEl.setAttribute('aria-valuenow', String(pct));
    masteryBarEl.classList.toggle('is-complete', pct >= 100);
    masteryFillEl.style.setProperty('--progress', `${pct}%`);

    const hasData = tree.branches.length > 0 && tree.nodes.length > 0;
    emptyStateEl.classList.toggle('hidden', hasData);
    svgContainer.classList.toggle('hidden', !hasData);
    dashboardEl.classList.toggle('hidden', tree.branches.length === 0);
    legacyBannerEl.classList.toggle('hidden', !isLegacySkillTree(tree));

    if (hasData) {
      renderSvgMap(project, tree);
    } else {
      svgContainer.textContent = '';
    }

    if (tree.branches.length > 0) {
      renderDashboard(tree);
    } else {
      dashboardEl.textContent = '';
    }

    // Keep open Detail Modal synchronized with Firestore updates (e.g. MASTERED toggle)
    if (!nodeModal.classList.contains('hidden') && modalMode === 'detail' && activeNodeId) {
      const updatedNode = tree.nodes.find((n) => n.id === activeNodeId);
      if (updatedNode) {
        renderDetailView(updatedNode, tree);
      } else {
        closeNodeModal();
      }
    }
  }

  /* ======================================================================
     CRUD HANDLERS & DEEP TECHNICAL AI SKILL TREE GENERATOR
     ====================================================================== */

  nodeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const project = getProject();
    if (!project) return;

    const title = nodeTitleInput.value.trim();
    if (!title) return;

    const tree = getTree(project);
    let branches = [...tree.branches];
    if (branches.length === 0) {
      branches = DEFAULT_BRANCHES.map((b) => ({ ...b }));
    }

    const branchId = nodeBranchSelect.value || branches[0].id;
    const level = nodeLevelSelect.value || 'basic';
    const parentId = nodeParentSelect.value || null;
    const importance = nodeImportanceSelect.value || 'important';
    const application = nodeAppInput.value.trim();
    const howToLearn = nodeHowToInput.value.trim();
    const notes = nodeNotesInput.value.trim();
    const status = activeFormStatus;

    let nodes;
    let msg;

    if (activeNodeId && modalMode === 'edit') {
      nodes = tree.nodes.map((n) =>
        n.id === activeNodeId
          ? {
              ...n,
              title,
              branchId,
              level,
              parentId: parentId === n.id ? null : parentId,
              importance,
              status,
              application,
              howToLearn,
              notes
            }
          : n
      );
      msg = 'Dovednost uložena.';
    } else {
      nodes = [
        ...tree.nodes,
        {
          id: makeId('sk'),
          title,
          branchId,
          level,
          parentId,
          importance,
          status,
          application,
          howToLearn,
          resources: [],
          notes
        }
      ];
      msg = 'Dovednost přidána do Skill Tree.';
    }

    btnSubmitNode.disabled = true;
    try {
      await persistTree({ branches, nodes }, msg);
      if (activeNodeId && modalMode === 'edit') {
        const updated = nodes.find((n) => n.id === activeNodeId);
        if (updated) {
          showModalMode('detail', updated);
        } else {
          closeNodeModal();
        }
      } else {
        closeNodeModal();
      }
    } finally {
      btnSubmitNode.disabled = false;
    }
  });

  btnDeleteNode.addEventListener('click', async () => {
    const project = getProject();
    if (!project || !activeNodeId) return;
    const tree = getTree(project);
    const nodes = tree.nodes
      .filter((n) => n.id !== activeNodeId)
      .map((n) => (n.parentId === activeNodeId ? { ...n, parentId: null } : n));
    await persistTree({ branches: tree.branches, nodes }, 'Dovednost odstraněna.');
    closeNodeModal();
  });

  branchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const project = getProject();
    if (!project) return;
    const name = branchNameInput.value.trim();
    if (!name) return;

    const color = branchColorSelect.value || '#00E5FF';
    const tree = getTree(project);
    const nextBranches = [...tree.branches, { id: makeId('br'), name, color }];

    await persistTree({ branches: nextBranches, nodes: tree.nodes }, `Větev "${name}" přidána.`);
    closeBranchModal();
  });

  async function runAiSkillTreeGeneration(triggerButton) {
    const project = getProject();
    if (!project || isGeneratingTree) return;

    isGeneratingTree = true;
    const labelSpan = triggerButton?.querySelector('span');
    const origLabel = labelSpan ? labelSpan.textContent : '';
    btnAiGenerate.disabled = true;
    if (btnUpgradeAi) btnUpgradeAi.disabled = true;
    if (labelSpan) labelSpan.textContent = 'GENERUJI TECHNICKÝ SKILL TREE...';

    try {
      const bomNames = (project.bom || [])
        .map((b) => `${b.name}${b.spec ? ' (' + b.spec + ')' : ''}`)
        .slice(0, 18);
      const cpNames = (project.checkpoints || []).map((c) => c.title).slice(0, 15);

      const prompt = [
        `Projekt: ${project.name}`,
        `Cíl a technický kontext: ${project.description || 'Obecný technický / hardware / software projekt'}`,
        project.tags?.length ? `Štítky: ${project.tags.join(', ')}` : '',
        bomNames.length ? `Součástky a hardware z kusovníku (BOM): ${bomNames.join(', ')}` : '',
        cpNames.length ? `Kontext kroků projektu (NEOPISUJ je jako úkoly, odvoď z nich potřebné technické dovednosti): ${cpNames.join(' | ')}` : ''
      ]
        .filter(Boolean)
        .join('\n');

      const systemInstruction =
        'Jsi seniorní technický mentor a lektor (elektronika, mechanika/CAD, embedded firmware, software). ' +
        'Vytvoř pro zadaný projekt hloubkový strom TECHNICKÝCH DOVEDNOSTÍ v češtině, které se uživatel musí naučit nebo v nich zlepšit, aby projekt kvalitně postavil.\n' +
        'ZÁSADNÍ PRAVIDLA:\n' +
        '1) NIKDY negeneruj projektové úkoly ani checkpointy (např. "Nakoupit součástky", "Sestavit prototyp", "Otestovat finální produkt" — ty patří do Milestones). Každý uzel MUSÍ být skutečná přenositelná technická dovednost specifická pro tento projekt (např. "Pájení THT a SMD komponent", "Parametrické 3D modelování dílů v CAD", "Návrh obvodů a PWM řízení ventilátorů MOSFETem", "Práce s I2C senzory na ESP32").\n' +
        '2) Rozděl strom do 3 až 4 hlavních technických kategorií / větví s barvami z palety (#00E5FF Elektronika, #00FFA3 Mechanika/CAD, #F59E0B Firmware, #A78BFA Software, #FB7185 Výroba/Testování).\n' +
        '3) V každé větvi vytvoř 3 až 4 konkrétní pod-dovednosti (celkem 10 až 14 uzlů) s logickou návazností od základů po pokročilé: "level" ("basic" | "intermediate" | "advanced") a "parentId" (null pro základní uzel, jinak id předchozího navazujícího uzlu ve STEJNÉ větvi).\n' +
        '4) Pro každý uzel vyplň do hloubky:\n' +
        '   - "title": konkrétní název technické dovednosti (max 52 znaků)\n' +
        '   - "importance": "core" | "important" | "optional"\n' +
        '   - "application": 1 až 3 konkrétní věty, k čemu přesně tuto dovednost uživatel využije v TOMTO projektu.\n' +
        '   - "howToLearn": 3 až 5 praktických vět — postup jak se to naučit, klíčové technické pojmy (včetně anglických termínů pro vyhledávání) a nejčastější začátečnické chyby, na které si dát pozor.\n' +
        '   - "resources": 2 až 4 kvalitní zdroje {"label": "...", "url": "https://..."}.\n' +
        '5) KRITICKÉ PRAVIDLO PROTI 404 CHYBÁM V ODKAZECH: NIKDY si nevymýšlej hluboké konkrétní URL cesty článků nebo videí (jako "/blog/jak-pajet-2024" nebo "/watch?v=..."), protože často neexistují. Používej VÝHRADNĚ:\n' +
        '   a) ověřené hlavní domény / rozcestníky dokumentace (např. "https://docs.espressif.com/", "https://randomnerdtutorials.com/", "https://learn.adafruit.com/", "https://www.allaboutcircuits.com/", "https://docs.arduino.cc/", "https://docs.kicad.org/", "https://help.prusa3d.com/", "https://developer.mozilla.org/", "https://www.freecad.org/"), NEBO\n' +
        '   b) přesně zacílené vyhledávací URL, které nikdy nevrátí 404 — zejména "https://www.youtube.com/results?search_query=..." s konkrétním anglickým technickým dotazem (mezery nahraď znakem "+"), případně "https://www.google.com/search?q=...".\n' +
        '6) Striktně NEPOUŽÍVEJ žádné emoji znaky.\n' +
        'Vrať výhradně validní JSON objekt: {"branches":[{"id":"br_1","name":"Elektronika & Obvody","color":"#00E5FF"}],"nodes":[{"id":"sk_1","title":"...","branchId":"br_1","parentId":null,"level":"basic","importance":"core","application":"...","howToLearn":"...","resources":[{"label":"YouTube: ...","url":"https://www.youtube.com/results?search_query=..."},{"label":"All About Circuits","url":"https://www.allaboutcircuits.com/"}]}]}.';

      const { data } = await generateGeminiJson({
        systemInstruction,
        prompt,
        temperature: 0.35
      });

      const rawBranches = Array.isArray(data?.branches) ? data.branches : [];
      const rawNodes = Array.isArray(data?.nodes) ? data.nodes : [];

      if (rawBranches.length === 0 || rawNodes.length === 0) {
        console.error('[SYNTH SkillTree] Neplatný JSON tvar Skill Tree:', data);
        throw new Error('Chyba formátu odpovědi: AI nevrátilo platné větve a dovednosti.');
      }

      // Preserve mastered/learning status & personal notes for matching titles on regeneration
      const prevNodes = getTree(project).nodes;
      const prevByTitle = new Map(prevNodes.map((n) => [n.title.toLowerCase(), n]));
      const allowedLevels = new Set(['basic', 'intermediate', 'advanced']);
      const allowedImp = new Set(['core', 'important', 'optional']);

      const mergedNodes = rawNodes.map((n, idx) => {
        const title = String(n?.title || '').trim().slice(0, 120);
        const prev = prevByTitle.get(title.toLowerCase());
        return {
          id: String(n?.id || `sk_${idx + 1}`).slice(0, 48),
          title,
          branchId: String(n?.branchId || rawBranches[0].id),
          parentId: n?.parentId ? String(n.parentId).slice(0, 48) : null,
          level: allowedLevels.has(n?.level) ? n.level : 'basic',
          importance: allowedImp.has(n?.importance) ? n.importance : 'important',
          status: prev ? prev.status : 'none',
          application: String(n?.application || '').trim().slice(0, 1200),
          howToLearn: String(n?.howToLearn || '').trim().slice(0, 2500),
          resources: sanitizeResources(n?.resources),
          notes: prev && prev.notes ? prev.notes : ''
        };
      });

      activeBranchFilter = 'all';
      await persistTree(
        { branches: rawBranches, nodes: mergedNodes },
        `Technický Skill Tree vygenerován (${rawBranches.length} větví, ${mergedNodes.length} dovedností).`
      );
    } catch (err) {
      console.error('[SYNTH SkillTree] Generování Skill Tree selhalo:', {
        status: err?.status ?? null,
        apiMessage: err?.apiMessage ?? null,
        message: err?.message,
        error: err
      });
      window.SynthShell?.showToast(
        err?.message || 'Generování Skill Tree selhalo.',
        'danger',
        5500
      );
    } finally {
      isGeneratingTree = false;
      btnAiGenerate.disabled = false;
      if (btnUpgradeAi) btnUpgradeAi.disabled = false;
      if (labelSpan && origLabel) labelSpan.textContent = origLabel;
    }
  }

  btnAiGenerate.addEventListener('click', () => runAiSkillTreeGeneration(btnAiGenerate));
  if (btnUpgradeAi) {
    btnUpgradeAi.addEventListener('click', () => runAiSkillTreeGeneration(btnUpgradeAi));
  }

  // Per-node AI enrichment (for manually added or legacy skills)
  btnEnrichAi.addEventListener('click', async () => {
    const project = getProject();
    if (!project || !activeNodeId) return;
    const tree = getTree(project);
    const target = tree.nodes.find((n) => n.id === activeNodeId);
    if (!target) return;

    const labelSpan = btnEnrichAi.querySelector('span');
    const origLabel = labelSpan ? labelSpan.textContent : 'Doplnit průvodce přes AI';
    btnEnrichAi.disabled = true;
    if (labelSpan) labelSpan.textContent = 'GENERUJI PRŮVODCE...';

    try {
      const branch = tree.branches.find((b) => b.id === target.branchId);
      const prompt = [
        `Projekt: ${project.name}`,
        `Popis projektu: ${project.description || 'Technický projekt'}`,
        `Oborová větev: ${branch?.name || 'Obecný obor'}`,
        `Technická dovednost k rozpracování: ${target.title}`
      ].join('\n');

      const systemInstruction =
        'Jsi seniorní technický mentor. Pro zadanou technickou dovednost v kontextu uvedeného projektu vygeneruj v češtině hloubkový studijní detail bez jakýchkoliv emoji.\n' +
        'Vrať výhradně JSON objekt:\n' +
        '{"application":"1-3 konkrétní věty, k čemu přesně se dovednost využije v tomto projektu","howToLearn":"3-5 vět: praktický postup jak se to naučit, klíčové pojmy a nejčastější začátečnické chyby","resources":[{"label":"...","url":"https://..."}]}.\n' +
        'KRITICKÉ PRAVIDLO PROTI 404 ODKAZŮM: Nevymýšlej hluboké URL cesty článků. Použij 2 až 4 odkazy jen na ověřené hlavní domény dokumentací (např. https://docs.espressif.com/, https://randomnerdtutorials.com/, https://learn.adafruit.com/, https://www.allaboutcircuits.com/) nebo vyhledávací URL https://www.youtube.com/results?search_query=... s konkrétním anglickým technickým dotazem.';

      const { data } = await generateGeminiJson({
        systemInstruction,
        prompt,
        temperature: 0.3
      });

      const application = String(data?.application || '').trim().slice(0, 1200);
      const howToLearn = String(data?.howToLearn || '').trim().slice(0, 2500);
      const resources = sanitizeResources(data?.resources);

      if (!application && !howToLearn && resources.length === 0) {
        throw new Error('AI nevrátilo žádný obsah průvodce.');
      }

      const nodes = tree.nodes.map((n) =>
        n.id === activeNodeId ? { ...n, application, howToLearn, resources } : n
      );
      await persistTree({ branches: tree.branches, nodes }, 'Průvodce dovednosti doplněn.');
    } catch (err) {
      console.error('[SYNTH SkillTree] Doplnění průvodce selhalo:', err);
      window.SynthShell?.showToast(err?.message || 'Doplnění průvodce selhalo.', 'danger', 5000);
    } finally {
      btnEnrichAi.disabled = false;
      if (labelSpan) labelSpan.textContent = origLabel;
    }
  });

  btnAddNode.addEventListener('click', openCreateNodeModal);
  btnAddBranch.addEventListener('click', openBranchModal);
  btnCloseNodeModal.addEventListener('click', closeNodeModal);
  btnCancelNodeModal.addEventListener('click', () => {
    if (modalMode === 'edit' && activeNodeId) {
      const node = getTree(getProject()).nodes.find((n) => n.id === activeNodeId);
      if (node) {
        showModalMode('detail', node);
        return;
      }
    }
    closeNodeModal();
  });
  btnCloseBranchModal.addEventListener('click', closeBranchModal);
  btnCancelBranchModal.addEventListener('click', closeBranchModal);

  nodeModal.addEventListener('click', (e) => {
    if (e.target === nodeModal) closeNodeModal();
  });
  branchModal.addEventListener('click', (e) => {
    if (e.target === branchModal) closeBranchModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!nodeModal.classList.contains('hidden')) closeNodeModal();
      if (!branchModal.classList.contains('hidden')) closeBranchModal();
    }
  });

  return {
    render: renderSkillTree
  };
}
