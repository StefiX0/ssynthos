/**
 * SYNTH OS v2.0 — Tab 3: Skill Tree (Hybrid Interactive SVG Map + Dashboard)
 * Color-coded discipline branches (Electronics=Cyan, Mechanics/CAD=Mint,
 * Firmware=Amber, Software=Violet, etc.), node sizing by importance
 * (core / important / optional), status tracking (Neumím / Učím se / Ovládám),
 * notes, manual editing, and Gemini AI Skill Tree generation.
 * Strictly XSS-safe (DOM/SVG API + textContent only, zero raw innerHTML, zero emojis).
 */

import { generateGeminiJson } from './gemini-client.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const BRANCH_COLORS = [
  { label: 'Azurová (Elektronika)', hex: '#00E5FF' },
  { label: 'Elektrická máta (CAD / Mechanika)', hex: '#00FFA3' },
  { label: 'Jantarová (Firmware)', hex: '#F59E0B' },
  { label: 'Fialová (Software)', hex: '#A78BFA' },
  { label: 'Korálová (Výroba / Testování)', hex: '#FB7185' }
];

const DEFAULT_BRANCHES = [
  { id: 'br_electronics', name: 'Elektronika', color: '#00E5FF' },
  { id: 'br_mechanics', name: 'Mechanika / CAD', color: '#00FFA3' },
  { id: 'br_firmware', name: 'Firmware', color: '#F59E0B' }
];

const STATUS_META = {
  none: { label: 'Neumím', badgeClass: 'synth-badge' },
  learning: { label: 'Učím se', badgeClass: 'synth-badge synth-badge--warn' },
  mastered: { label: 'Ovládám', badgeClass: 'synth-badge synth-badge--mint' }
};

const IMPORTANCE_META = {
  core: { label: 'CORE', radius: 22 },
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

function truncateLabel(text, maxLen = 18) {
  const str = String(text || '').trim();
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 1) + '...';
}

export function initProjectSkillTree({ getProject, saveProject }) {
  const svgContainer = document.getElementById('skilltree-svg-container');
  const dashboardEl = document.getElementById('skilltree-dashboard');
  const emptyStateEl = document.getElementById('skilltree-empty');
  const masteryPctEl = document.getElementById('skilltree-mastery-pct');
  const masteryCountsEl = document.getElementById('skilltree-mastery-counts');
  const masteryBarEl = document.getElementById('skilltree-mastery-bar');
  const masteryFillEl = document.getElementById('skilltree-mastery-fill');

  const btnAiGenerate = document.getElementById('btn-skilltree-ai');
  const btnAddNode = document.getElementById('btn-skilltree-add-node');
  const btnAddBranch = document.getElementById('btn-skilltree-add-branch');

  // Node Detail / Create Modal
  const nodeModal = document.getElementById('skill-node-modal');
  const nodeModalCode = document.getElementById('skill-modal-code');
  const nodeModalTitle = document.getElementById('skill-modal-title');
  const nodeForm = document.getElementById('skill-node-form');
  const nodeTitleInput = document.getElementById('skill-input-title');
  const nodeBranchSelect = document.getElementById('skill-input-branch');
  const nodeImportanceSelect = document.getElementById('skill-input-importance');
  const nodeNotesInput = document.getElementById('skill-input-notes');
  const nodeStatusBtns = document.querySelectorAll('.js-skill-status-btn');
  const btnDeleteNode = document.getElementById('btn-skill-delete');
  const btnCloseNodeModal = document.getElementById('btn-close-skill-modal');
  const btnCancelNodeModal = document.getElementById('btn-cancel-skill-modal');
  const btnSubmitNode = document.getElementById('btn-skill-submit');

  // Branch Modal
  const branchModal = document.getElementById('skill-branch-modal');
  const branchForm = document.getElementById('skill-branch-form');
  const branchNameInput = document.getElementById('skill-branch-name');
  const branchColorSelect = document.getElementById('skill-branch-color');
  const btnCloseBranchModal = document.getElementById('btn-close-branch-modal');
  const btnCancelBranchModal = document.getElementById('btn-cancel-branch-modal');

  let editingNodeId = null;
  let activeNodeStatus = 'none';
  let activeBranchFilter = 'all';
  let isSaving = false;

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
      window.SynthShell?.showToast(err.message || 'Uložení Skill Tree selhalo.', 'danger', 4000);
    } finally {
      isSaving = false;
    }
  }

  function setStatusSelection(status) {
    activeNodeStatus = status;
    nodeStatusBtns.forEach((btn) => {
      const isSelected = btn.dataset.status === status;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
  }

  nodeStatusBtns.forEach((btn) => {
    btn.addEventListener('click', () => setStatusSelection(btn.dataset.status));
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

  function openNodeModal(node = null) {
    const project = getProject();
    const tree = getTree(project);
    populateBranchSelect(tree.branches, node?.branchId || '');

    editingNodeId = node ? node.id : null;
    nodeModalCode.textContent = node ? 'SKILL // NODE_DETAIL' : 'SKILL // NEW_NODE';
    nodeModalTitle.textContent = node ? 'Detail dovednosti' : 'Přidat dovednost';
    btnSubmitNode.textContent = node ? 'Uložit dovednost' : 'Přidat do mapy';
    btnDeleteNode.classList.toggle('hidden', !node);

    nodeTitleInput.value = node?.title || '';
    nodeImportanceSelect.value = node?.importance || 'important';
    nodeNotesInput.value = node?.notes || '';
    setStatusSelection(node?.status || 'none');

    nodeModal.classList.remove('hidden');
    setTimeout(() => nodeTitleInput.focus(), 40);
  }

  function closeNodeModal() {
    nodeModal.classList.add('hidden');
    editingNodeId = null;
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

  /* ======================================================================
     SVG RADIAL NODE MAP RENDERER
     ====================================================================== */

  function renderSvgMap(project, tree) {
    svgContainer.textContent = '';

    const branches = tree.branches;
    const nodes = tree.nodes;
    const width = 920;
    const height = 520;
    const cx = width / 2;
    const cy = height / 2;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      class: 'w-full h-auto block select-none',
      role: 'img',
      'aria-label': `Interaktivní Skill Tree mapa projektu ${project?.name || ''}`
    });

    // Subtle concentric telemetry rings
    const ringsGroup = svgEl('g', { opacity: '0.35' });
    [115, 215].forEach((r) => {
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
    });
    svg.appendChild(ringsGroup);

    const edgesGroup = svgEl('g');
    const nodesGroup = svgEl('g');
    svg.appendChild(edgesGroup);
    svg.appendChild(nodesGroup);

    const branchCount = Math.max(branches.length, 1);
    const branchRadius = 115;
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

      // Nodes belonging to this branch
      const branchNodes = nodes.filter((n) => n.branchId === branch.id);
      const count = branchNodes.length;
      const maxSpread = Math.min(sectorSpan * 0.78, Math.PI * 0.58);

      branchNodes.forEach((node, nIdx) => {
        const t = count === 1 ? 0 : (nIdx / (count - 1)) - 0.5;
        const angle = branchAngle + t * maxSpread;
        const ringOffset = count > 4 && nIdx % 2 === 1 ? 232 : 204;
        const nx = cx + Math.cos(angle) * ringOffset;
        const ny = cy + Math.sin(angle) * ringOffset;

        const imp = IMPORTANCE_META[node.importance] || IMPORTANCE_META.important;
        const r = imp.radius;

        // Curved edge from Branch Hub -> Skill Node
        const midX = (bx + nx) / 2;
        const midY = (by + ny) / 2;
        edgesGroup.appendChild(
          svgEl('path', {
            d: `M ${bx.toFixed(1)} ${by.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${nx.toFixed(1)} ${ny.toFixed(1)}`,
            fill: 'none',
            stroke: node.status === 'mastered' ? '#00FFA3' : branch.color,
            'stroke-width': node.importance === 'core' ? '2' : '1.4',
            'stroke-opacity': dimmed ? '0.1' : node.status === 'none' ? '0.32' : '0.78',
            'stroke-dasharray': node.status === 'none' ? '4 4' : 'none'
          })
        );

        // Interactive Skill Node Group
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
              'stroke-opacity': '0.42'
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

        // Inner status mark
        if (node.status === 'mastered') {
          const check = svgEl('polyline', {
            points: `${(nx - 5).toFixed(1)},${ny.toFixed(1)} ${(nx - 1.5).toFixed(1)},${(ny + 3.5).toFixed(1)} ${(nx + 5.5).toFixed(1)},${(ny - 4).toFixed(1)}`,
            fill: 'none',
            stroke: '#00FFA3',
            'stroke-width': '2.2',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round'
          });
          g.appendChild(check);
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

        // Skill Label positioned cleanly below node
        const label = svgEl('text', {
          x: nx.toFixed(1),
          y: (ny + r + 15).toFixed(1),
          'text-anchor': 'middle',
          fill: node.status === 'mastered' ? '#00FFA3' : '#F3F4F6',
          'font-family': 'JetBrains Mono, monospace',
          'font-size': node.importance === 'core' ? '10.5' : '9.5',
          'font-weight': node.importance === 'core' ? '600' : '500'
        });
        label.textContent = truncateLabel(node.title, 20);
        g.appendChild(label);

        g.addEventListener('click', () => openNodeModal(node));
        g.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openNodeModal(node);
          }
        });

        nodesGroup.appendChild(g);
      });

      // Branch Hub Pill Node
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
        'font-size': '10',
        'font-weight': '700',
        'letter-spacing': '0.08em'
      });
      bLabel.textContent = truncateLabel(branch.name.toUpperCase(), 18);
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
        r: '32',
        fill: '#05070A',
        stroke: '#00E5FF',
        'stroke-width': '2'
      })
    );
    coreGroup.appendChild(
      svgEl('circle', {
        cx,
        cy,
        r: '38',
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
     DASHBOARD BRANCH CARDS RENDERER
     ====================================================================== */

  function renderDashboard(tree) {
    dashboardEl.textContent = '';

    tree.branches.forEach((branch) => {
      const branchNodes = tree.nodes.filter((n) => n.branchId === branch.id);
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
        empty.textContent = 'Zatím žádné uzly';
        list.appendChild(empty);
      } else {
        branchNodes.forEach((node) => {
          const itemBtn = document.createElement('button');
          itemBtn.type = 'button';
          itemBtn.className = 'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0D1015] border border-[#1E242E] hover:border-[#2A3444] text-left cursor-pointer transition-colors';

          const left = document.createElement('div');
          left.className = 'min-w-0 flex-1';

          const t = document.createElement('div');
          t.className = 'text-xs font-medium text-[#F3F4F6] truncate';
          t.textContent = node.title;

          const meta = document.createElement('div');
          meta.className = 'font-mono text-[9px] uppercase tracking-wider text-[#5A6472] mt-0.5';
          meta.textContent = IMPORTANCE_META[node.importance]?.label || 'IMPORTANT';

          left.appendChild(t);
          left.appendChild(meta);

          const st = STATUS_META[node.status] || STATUS_META.none;
          const badge = document.createElement('span');
          badge.className = st.badgeClass;
          badge.textContent = st.label;

          itemBtn.appendChild(left);
          itemBtn.appendChild(badge);
          itemBtn.addEventListener('click', () => openNodeModal(node));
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
    masteryCountsEl.textContent = `OVLÁDÁM ${mastered} // UČÍM SE ${learning} // CELKEM ${total}`;
    masteryBarEl.dataset.progress = String(pct);
    masteryBarEl.setAttribute('aria-valuenow', String(pct));
    masteryBarEl.classList.toggle('is-complete', pct >= 100);
    masteryFillEl.style.setProperty('--progress', `${pct}%`);

    const hasData = tree.branches.length > 0 && tree.nodes.length > 0;
    emptyStateEl.classList.toggle('hidden', hasData);
    svgContainer.classList.toggle('hidden', !hasData);
    dashboardEl.classList.toggle('hidden', tree.branches.length === 0);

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
  }

  /* ======================================================================
     CRUD HANDLERS & AI SKILL TREE GENERATOR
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
    const importance = nodeImportanceSelect.value || 'important';
    const notes = nodeNotesInput.value.trim();
    const status = activeNodeStatus;

    let nodes;
    let msg;

    if (editingNodeId) {
      nodes = tree.nodes.map((n) =>
        n.id === editingNodeId ? { ...n, title, branchId, importance, status, notes } : n
      );
      msg = 'Dovednost uložena.';
    } else {
      nodes = [
        ...tree.nodes,
        { id: makeId('sk'), title, branchId, importance, status, notes, parentId: null }
      ];
      msg = 'Dovednost přidána do Skill Tree.';
    }

    btnSubmitNode.disabled = true;
    try {
      await persistTree({ branches, nodes }, msg);
      closeNodeModal();
    } finally {
      btnSubmitNode.disabled = false;
    }
  });

  btnDeleteNode.addEventListener('click', async () => {
    const project = getProject();
    if (!project || !editingNodeId) return;
    const tree = getTree(project);
    const nodes = tree.nodes.filter((n) => n.id !== editingNodeId);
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

  btnAiGenerate.addEventListener('click', async () => {
    const project = getProject();
    if (!project) return;

    const labelSpan = btnAiGenerate.querySelector('span');
    const origLabel = labelSpan ? labelSpan.textContent : 'Vygenerovat Skill Tree přes AI';
    btnAiGenerate.disabled = true;
    if (labelSpan) labelSpan.textContent = 'GENERUJI SKILL TREE...';

    try {
      const bomNames = (project.bom || []).map((b) => `${b.name}${b.spec ? ' ' + b.spec : ''}`).slice(0, 15);
      const cpNames = (project.checkpoints || []).map((c) => c.title).slice(0, 15);

      const prompt = [
        `Projekt: ${project.name}`,
        `Popis: ${project.description || 'Obecný technický projekt'}`,
        project.tags?.length ? `Štítky: ${project.tags.join(', ')}` : '',
        cpNames.length ? `Checkpointy: ${cpNames.join(' | ')}` : '',
        bomNames.length ? `Součástky z BOM: ${bomNames.join(', ')}` : ''
      ]
        .filter(Boolean)
        .join('\n');

      const systemInstruction =
        'Jsi technický mentor (elektronika, CAD, firmware, software). Navrhni strukturovaný Skill Tree dovedností potřebných k úspěšnému dokončení tohoto projektu v češtině. ' +
        'Vytvoř 3 až 4 oborové větve (např. Elektronika=#00E5FF, Mechanika / CAD=#00FFA3, Firmware=#F59E0B, Software=#A78BFA) a celkem 9 až 14 konkrétních dovedností. ' +
        'Každý uzel má: "id", "title" (stručně, max 35 znaků), "branchId" (shodné s id větve), "importance" ("core" | "important" | "optional"), "notes" (1 věta, co se konkrétně naučit). ' +
        'Žádné emoji. Vrať výhradně JSON: {"branches":[{"id":"br_1","name":"...","color":"#00E5FF"}],"nodes":[{"id":"sk_1","title":"...","branchId":"br_1","importance":"core","notes":"..."}]}.';

      const { data } = await generateGeminiJson({
        systemInstruction,
        prompt,
        temperature: 0.35
      });

      const rawBranches = Array.isArray(data?.branches) ? data.branches : [];
      const rawNodes = Array.isArray(data?.nodes) ? data.nodes : [];

      if (rawBranches.length === 0 || rawNodes.length === 0) {
        throw new Error('AI nevrátilo platný Skill Tree. Zkus upřesnit popis projektu.');
      }

      // Preserve status of existing skills with matching titles if user re-generates
      const prevNodes = getTree(project).nodes;
      const prevByTitle = new Map(prevNodes.map((n) => [n.title.toLowerCase(), n]));

      const mergedNodes = rawNodes.map((n, idx) => {
        const title = String(n?.title || '').trim();
        const prev = prevByTitle.get(title.toLowerCase());
        return {
          id: String(n?.id || `sk_${idx + 1}`),
          title,
          branchId: String(n?.branchId || rawBranches[0].id),
          importance: n?.importance || 'important',
          status: prev ? prev.status : 'none',
          notes: prev && prev.notes ? prev.notes : String(n?.notes || ''),
          parentId: null
        };
      });

      activeBranchFilter = 'all';
      await persistTree(
        { branches: rawBranches, nodes: mergedNodes },
        `Skill Tree vygenerován (${rawBranches.length} větví, ${mergedNodes.length} dovedností).`
      );
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'Generování Skill Tree selhalo.', 'danger', 4500);
    } finally {
      btnAiGenerate.disabled = false;
      if (labelSpan) labelSpan.textContent = origLabel;
    }
  });

  btnAddNode.addEventListener('click', () => openNodeModal(null));
  btnAddBranch.addEventListener('click', openBranchModal);
  btnCloseNodeModal.addEventListener('click', closeNodeModal);
  btnCancelNodeModal.addEventListener('click', closeNodeModal);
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
