/**
 * SYNTH OS v2.0 — Tab 4: Chronological Devlog, Contextual AI Mentor,
 * Full Chat Log Mode, AI README.md Generator & Complete Backup Export (.json / .md)
 * Strictly XSS-safe (DOM API + DOMPurify RETURN_DOM_FRAGMENT via safe-markdown.js,
 * zero raw innerHTML, zero emojis).
 */

import {
  subscribeDevlogs,
  addDevlogEntry,
  updateDevlogEntry,
  deleteDevlogEntry,
  subscribeMentorChat,
  addMentorMessage,
  clearMentorChat
} from './firebase-client.js';
import { generateGeminiChat, generateGeminiText } from './gemini-client.js';
import { renderSafeMarkdown } from './safe-markdown.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const CATEGORY_LABELS = {
  update: { label: 'LOG', badgeClass: 'synth-badge synth-badge--cyan' },
  milestone: { label: 'MILESTONE', badgeClass: 'synth-badge synth-badge--mint' },
  issue: { label: 'DEBUG', badgeClass: 'synth-badge synth-badge--warn' },
  decision: { label: 'ARCH', badgeClass: 'synth-badge' }
};

function createSvg(size, children, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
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

function formatTimestamp(ts) {
  if (!ts) return 'Právě teď';
  let date = null;
  if (typeof ts === 'object' && typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else if (typeof ts === 'object' && typeof ts.seconds === 'number') {
    date = new Date(ts.seconds * 1000);
  } else {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date) return '';
  return date.toLocaleString('cs-CZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function slugifyFilename(name) {
  return (
    String(name || 'synth-project')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'synth-project'
  );
}

function triggerFileDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function buildProjectContextSummary(project, devlogs) {
  if (!project) return 'Žádná data projektu.';

  const checkpoints = Array.isArray(project.checkpoints) ? project.checkpoints : [];
  const bom = Array.isArray(project.bom) ? project.bom : [];
  const tree = project.skillTree || { branches: [], nodes: [] };
  const branches = Array.isArray(tree.branches) ? tree.branches : [];
  const nodes = Array.isArray(tree.nodes) ? tree.nodes : [];

  const cpLines = checkpoints.map((c) => `- [${c.done ? 'x' : ' '}] ${c.title}`).join('\n');
  const bomLines = bom
    .map(
      (b) =>
        `- [${b.owned ? 'Mám' : 'Chybí'}] ${b.name}${b.spec ? ' (' + b.spec + ')' : ''} x${b.qty} @ ${b.unitPrice} Kč`
    )
    .join('\n');

  const branchNameById = new Map(branches.map((b) => [b.id, b.name]));
  const skillLines = nodes
    .map((n) => {
      const br = branchNameById.get(n.branchId) || 'Obecné';
      const st = n.status === 'mastered' ? 'Ovládám' : n.status === 'learning' ? 'Učím se' : 'Neumím';
      return `- [${st}] ${n.title} (${br}, ${n.importance})`;
    })
    .join('\n');

  const recentDevlogs = (devlogs || [])
    .slice(0, 8)
    .map((d) => `- ${formatTimestamp(d.createdAt)} | ${d.title || 'Záznam'}: ${d.content.slice(0, 320)}`)
    .join('\n');

  return [
    `NÁZEV PROJEKTU: ${project.name}`,
    `POSTUP: ${project.progress || 0}%`,
    `ŠTÍTKY: ${(project.tags || []).join(', ') || 'žádné'}`,
    `KONTEXT A CÍL: ${project.description || 'neuveden'}`,
    '',
    `CHECKPOINTY (${checkpoints.length}):`,
    cpLines || '(zatím prázdné)',
    '',
    `KUSOVNÍK / BOM (${bom.length}):`,
    bomLines || '(zatím prázdný)',
    '',
    `SKILL TREE (${nodes.length} dovedností):`,
    skillLines || '(zatím prázdný)',
    '',
    `POSLEDNÍ DEVLOGY (${Math.min((devlogs || []).length, 8)}):`,
    recentDevlogs || '(zatím bez záznamů)'
  ].join('\n');
}

function buildMarkdownBackup(project, devlogs, mentorMessages, blueprintsSnapshot) {
  const checkpoints = Array.isArray(project?.checkpoints) ? project.checkpoints : [];
  const bom = Array.isArray(project?.bom) ? project.bom : [];
  const tree = project?.skillTree || { branches: [], nodes: [] };
  const branches = Array.isArray(tree.branches) ? tree.branches : [];
  const nodes = Array.isArray(tree.nodes) ? tree.nodes : [];
  const branchMap = new Map(branches.map((b) => [b.id, b.name]));

  const lines = [
    `# ${project?.name || 'SYNTH OS Projekt'}`,
    '',
    `- **Exportováno:** ${new Date().toLocaleString('cs-CZ')}`,
    `- **Postup:** ${project?.progress || 0}%`,
    `- **Štítky:** ${(project?.tags || []).join(', ') || 'žádné'}`,
    '',
    '## Kontext a cíl',
    project?.description || '_Bez popisu._',
    '',
    '## Roadmapa (Checkpointy)'
  ];

  if (checkpoints.length === 0) {
    lines.push('_Žádné checkpointy._');
  } else {
    checkpoints.forEach((c) => lines.push(`- [${c.done ? 'x' : ' '}] ${c.title}`));
  }

  lines.push('', '## Kusovník (BOM)');
  if (bom.length === 0) {
    lines.push('_Kusovník je prázdný._');
  } else {
    lines.push('| Stav | Název | Specifikace | Kusy | Jedn. cena | Celkem | Odkaz |');
    lines.push('| --- | --- | --- | ---: | ---: | ---: | --- |');
    let grandTotal = 0;
    bom.forEach((b) => {
      const rowTotal = (Number(b.qty) || 1) * (Number(b.unitPrice) || 0);
      grandTotal += rowTotal;
      const safeCell = (s) => String(s || '').replace(/\|/g, '/').replace(/\n/g, ' ');
      lines.push(
        `| ${b.owned ? 'Mám' : 'Nemám'} | ${safeCell(b.name)} | ${safeCell(b.spec)} | ${b.qty} | ${b.unitPrice} Kč | ${rowTotal} Kč | ${b.url || '-'} |`
      );
    });
    lines.push('', `**Celková cena BOM:** ${grandTotal} Kč`);
  }

  lines.push('', '## Skill Tree');
  if (nodes.length === 0) {
    lines.push('_Skill Tree je prázdný._');
  } else {
    nodes.forEach((n) => {
      const st = n.status === 'mastered' ? 'Ovládám' : n.status === 'learning' ? 'Učím se' : 'Neumím';
      const br = branchMap.get(n.branchId) || 'Obecné';
      lines.push(`- **[${st}] ${n.title}** (${br}, ${n.importance})${n.notes ? ' — ' + n.notes : ''}`);
    });
  }

  lines.push('', '## Blueprints & Soubory');
  const cloudBp = blueprintsSnapshot?.cloud || [];
  const localBp = blueprintsSnapshot?.local || [];
  if (cloudBp.length === 0 && localBp.length === 0) {
    lines.push('_Žádné soubory._');
  } else {
    cloudBp.forEach((bp) => {
      lines.push(`- [CLOUD] ${bp.name}${bp.url ? ` (${bp.url})` : ' (obrázek ve Firestore)'}`);
    });
    localBp.forEach((lf) => {
      lines.push(`- [LOCAL ONLY] ${lf.name} (${lf.fileName})`);
    });
  }

  lines.push('', '## Devlog');
  if (devlogs.length === 0) {
    lines.push('_Zatím žádné devlog záznamy._');
  } else {
    devlogs.forEach((d) => {
      lines.push(`### ${d.title || 'Záznam'} (${formatTimestamp(d.createdAt)})`, '', d.content, '');
    });
  }

  lines.push('', '## Historie AI Mentora');
  if (mentorMessages.length === 0) {
    lines.push('_Zatím žádné zprávy._');
  } else {
    mentorMessages.forEach((m) => {
      const who = m.role === 'model' ? 'AI Mentor' : 'Operátor';
      lines.push(`### ${who} (${formatTimestamp(m.createdAt)})`, '', m.text, '');
    });
  }

  return lines.join('\n');
}

export function initProjectDevlogAndMentor({ getUid, getProjectId, getProject, getBlueprintsSnapshot }) {
  const splitContainer = document.getElementById('devlog-split-view');

  // Devlog elements
  const devlogForm = document.getElementById('devlog-add-form');
  const devlogTitleInput = document.getElementById('devlog-input-title');
  const devlogCategorySelect = document.getElementById('devlog-input-category');
  const devlogContentInput = document.getElementById('devlog-input-content');
  const devlogSubmitBtn = document.getElementById('btn-devlog-submit');
  const devlogCancelEditBtn = document.getElementById('btn-devlog-cancel-edit');
  const devlogListEl = document.getElementById('devlog-entries-list');
  const devlogEmptyEl = document.getElementById('devlog-empty-state');

  // README & Backup buttons
  const btnGenReadme = document.getElementById('btn-generate-readme');
  const btnExportJson = document.getElementById('btn-export-json');
  const btnExportMd = document.getElementById('btn-export-md');

  // README modal elements
  const readmeModal = document.getElementById('readme-preview-modal');
  const readmeRenderedEl = document.getElementById('readme-rendered-view');
  const readmeRawEl = document.getElementById('readme-raw-view');
  const btnReadmeTabPreview = document.getElementById('btn-readme-tab-preview');
  const btnReadmeTabRaw = document.getElementById('btn-readme-tab-raw');
  const btnReadmeCopy = document.getElementById('btn-readme-copy');
  const btnReadmeDownload = document.getElementById('btn-readme-download');
  const btnReadmeClose = document.getElementById('btn-close-readme-modal');

  // AI Mentor elements
  const mentorMessagesEl = document.getElementById('mentor-messages-list');
  const mentorEmptyEl = document.getElementById('mentor-empty-state');
  const mentorForm = document.getElementById('mentor-chat-form');
  const mentorInput = document.getElementById('mentor-input');
  const mentorSendBtn = document.getElementById('btn-mentor-send');
  const btnToggleFullChat = document.getElementById('btn-mentor-fullchat');
  const btnClearChat = document.getElementById('btn-mentor-clear');

  let devlogs = [];
  let mentorMessages = [];
  let unsubDevlogs = null;
  let unsubMentor = null;
  let editingDevlogId = null;
  let isFullChat = false;
  let isMentorSending = false;
  let lastGeneratedReadme = '';
  let clearChatArmed = false;
  let clearChatTimer = null;

  /* ======================================================================
     DEVLOG RENDER & CRUD
     ====================================================================== */

  function resetDevlogForm() {
    editingDevlogId = null;
    devlogForm.reset();
    devlogSubmitBtn.textContent = 'Přidat záznam';
    devlogCancelEditBtn.classList.add('hidden');
  }

  function renderDevlogs() {
    devlogListEl.textContent = '';
    devlogEmptyEl.classList.toggle('hidden', devlogs.length > 0);

    devlogs.forEach((entry) => {
      const card = document.createElement('article');
      card.className = entry.pinned
        ? 'rounded-xl bg-[#090C11] border border-[#00E5FF]/35 p-4 flex flex-col gap-3'
        : 'rounded-xl bg-[#090C11] border border-[#1E242E] p-4 flex flex-col gap-3';

      const header = document.createElement('div');
      header.className = 'flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[#1E242E]';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'min-w-0 flex-1';

      const metaLine = document.createElement('div');
      metaLine.className = 'flex flex-wrap items-center gap-2 mb-1';

      const cat = CATEGORY_LABELS[entry.category] || CATEGORY_LABELS.update;
      const catBadge = document.createElement('span');
      catBadge.className = cat.badgeClass;
      catBadge.textContent = cat.label;
      metaLine.appendChild(catBadge);

      if (entry.pinned) {
        const pinBadge = document.createElement('span');
        pinBadge.className = 'synth-badge synth-badge--cyan';
        pinBadge.textContent = 'PINNED';
        metaLine.appendChild(pinBadge);
      }

      const dateEl = document.createElement('span');
      dateEl.className = 'font-mono text-[10px] text-[#5A6472] tabular-nums';
      dateEl.textContent = formatTimestamp(entry.createdAt);
      metaLine.appendChild(dateEl);

      titleWrap.appendChild(metaLine);

      if (entry.title) {
        const h3 = document.createElement('h3');
        h3.className = 'text-base font-bold text-[#F3F4F6] m-0 break-words';
        h3.textContent = entry.title;
        titleWrap.appendChild(h3);
      }

      const actions = document.createElement('div');
      actions.className = 'flex items-center gap-1.5 shrink-0';

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'synth-icon-btn';
      pinBtn.title = entry.pinned ? 'Odepnout záznam' : 'Připnout nahoru';
      pinBtn.setAttribute('aria-label', entry.pinned ? 'Odepnout záznam' : 'Připnout záznam');
      pinBtn.appendChild(
        createSvg(13, [
          ['line', { x1: 12, y1: 17, x2: 12, y2: 22 }],
          ['path', { d: 'M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z' }]
        ])
      );
      pinBtn.addEventListener('click', async () => {
        try {
          await updateDevlogEntry(getUid(), getProjectId(), entry.id, { pinned: !entry.pinned });
        } catch (err) {
          window.SynthShell?.showToast(err.message || 'Úprava záznamu selhala.', 'danger');
        }
      });

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'synth-icon-btn';
      editBtn.setAttribute('aria-label', 'Upravit záznam');
      editBtn.appendChild(
        createSvg(13, [
          ['path', { d: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7' }],
          ['path', { d: 'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z' }]
        ])
      );
      editBtn.addEventListener('click', () => {
        editingDevlogId = entry.id;
        devlogTitleInput.value = entry.title || '';
        devlogCategorySelect.value = entry.category || 'update';
        devlogContentInput.value = entry.content || '';
        devlogSubmitBtn.textContent = 'Uložit úpravu';
        devlogCancelEditBtn.classList.remove('hidden');
        devlogContentInput.focus();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'synth-icon-btn synth-icon-btn--danger';
      delBtn.setAttribute('aria-label', 'Smazat záznam');
      delBtn.appendChild(
        createSvg(13, [
          ['polyline', { points: '3 6 5 6 21 6' }],
          ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
        ])
      );
      delBtn.addEventListener('click', async () => {
        try {
          if (editingDevlogId === entry.id) resetDevlogForm();
          await deleteDevlogEntry(getUid(), getProjectId(), entry.id);
          window.SynthShell?.showToast('Devlog záznam smazán.', 'cyan');
        } catch (err) {
          window.SynthShell?.showToast(err.message || 'Smazání záznamu selhalo.', 'danger');
        }
      });

      actions.appendChild(pinBtn);
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);

      header.appendChild(titleWrap);
      header.appendChild(actions);

      const body = document.createElement('div');
      body.className = 'synth-prose text-sm';
      renderSafeMarkdown(body, entry.content);

      card.appendChild(header);
      card.appendChild(body);
      devlogListEl.appendChild(card);
    });
  }

  devlogForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const uid = getUid();
    const pid = getProjectId();
    if (!uid || !pid) return;

    const title = devlogTitleInput.value.trim();
    const category = devlogCategorySelect.value || 'update';
    const content = devlogContentInput.value.trim();

    if (!title && !content) {
      window.SynthShell?.showToast('Napiš nadpis nebo text devlog záznamu.', 'warn');
      return;
    }

    devlogSubmitBtn.disabled = true;
    try {
      if (editingDevlogId) {
        await updateDevlogEntry(uid, pid, editingDevlogId, { title, category, content });
        window.SynthShell?.showToast('Devlog záznam aktualizován.', 'mint');
      } else {
        await addDevlogEntry(uid, pid, { title, category, content, pinned: false });
        window.SynthShell?.showToast('Nový záznam přidán do devlogu.', 'mint');
      }
      resetDevlogForm();
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'Uložení devlogu selhalo.', 'danger', 4000);
    } finally {
      devlogSubmitBtn.disabled = false;
    }
  });

  devlogCancelEditBtn.addEventListener('click', resetDevlogForm);

  /* ======================================================================
     AI MENTOR CHAT & FULL CHAT LOG TOGGLE
     ====================================================================== */

  function setFullChatMode(enabled) {
    isFullChat = Boolean(enabled);
    splitContainer.classList.toggle('is-full-chat', isFullChat);
    const labelSpan = btnToggleFullChat.querySelector('span');
    if (labelSpan) {
      labelSpan.textContent = isFullChat ? 'Split View' : 'Full Chat Log';
    }
    btnToggleFullChat.setAttribute('aria-pressed', String(isFullChat));
  }

  btnToggleFullChat.addEventListener('click', () => setFullChatMode(!isFullChat));

  function renderMentorMessages() {
    mentorMessagesEl.textContent = '';
    mentorEmptyEl.classList.toggle('hidden', mentorMessages.length > 0);

    mentorMessages.forEach((msg) => {
      const isModel = msg.role === 'model';
      const bubble = document.createElement('div');
      bubble.className = isModel ? 'synth-chat-msg synth-chat-msg--mentor' : 'synth-chat-msg synth-chat-msg--user';

      const head = document.createElement('div');
      head.className = 'flex items-center justify-between gap-2 mb-1.5 font-mono text-[10px] uppercase tracking-[0.12em]';

      const who = document.createElement('span');
      who.className = isModel ? 'text-[#00FFA3] font-semibold' : 'text-[#00E5FF] font-semibold';
      who.textContent = isModel ? 'AI MENTOR' : 'OPERÁTOR';

      const ts = document.createElement('span');
      ts.className = 'text-[#5A6472] tabular-nums';
      ts.textContent = formatTimestamp(msg.createdAt);

      head.appendChild(who);
      head.appendChild(ts);

      const content = document.createElement('div');
      content.className = 'synth-prose text-sm';
      if (isModel) {
        renderSafeMarkdown(content, msg.text);
      } else {
        const p = document.createElement('p');
        p.className = 'm-0 whitespace-pre-wrap break-words text-[#F3F4F6]';
        p.textContent = msg.text;
        content.appendChild(p);
      }

      bubble.appendChild(head);
      bubble.appendChild(content);
      mentorMessagesEl.appendChild(bubble);
    });

    mentorMessagesEl.scrollTop = mentorMessagesEl.scrollHeight;
  }

  mentorForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isMentorSending) return;
    const uid = getUid();
    const pid = getProjectId();
    const project = getProject();
    if (!uid || !pid || !project) return;

    const userText = mentorInput.value.trim();
    if (!userText) return;

    isMentorSending = true;
    mentorSendBtn.disabled = true;
    mentorInput.value = '';

    const historyForGemini = [
      ...mentorMessages.slice(-14).map((m) => ({ role: m.role, text: m.text })),
      { role: 'user', text: userText }
    ];

    try {
      await addMentorMessage(uid, pid, { role: 'user', text: userText });

      const systemInstruction =
        'Jsi technický AI Mentor v systému SYNTH OS. Komunikuj česky, věcně, prakticky a bez jakýchkoliv emoji znaků. ' +
        'Vycházej z aktuálního stavu projektu níže (cíl, checkpointy, kusovník BOM, Skill Tree, poslední devlogy). ' +
        'Pokud navrhuješ zapojení, kód nebo nákup součástek, upozorni i na praktická rizika a bezpečnost.\n\n' +
        buildProjectContextSummary(project, devlogs);

      const { text: replyText, model } = await generateGeminiChat({
        systemInstruction,
        messages: historyForGemini,
        temperature: 0.4
      });

      await addMentorMessage(uid, pid, { role: 'model', text: replyText, model });
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'AI Mentor neodpověděl.', 'danger', 4500);
    } finally {
      isMentorSending = false;
      mentorSendBtn.disabled = false;
      mentorInput.focus();
    }
  });

  mentorInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      mentorForm.requestSubmit();
    }
  });

  btnClearChat.addEventListener('click', async () => {
    if (mentorMessages.length === 0) return;

    if (!clearChatArmed) {
      clearChatArmed = true;
      btnClearChat.title = 'Klikni znovu pro smazání historie chatu';
      window.SynthShell?.showToast('Klikni na koš ještě jednou pro potvrzení smazání historie chatu.', 'warn', 3500);
      if (clearChatTimer) clearTimeout(clearChatTimer);
      clearChatTimer = setTimeout(() => {
        clearChatArmed = false;
      }, 3600);
      return;
    }

    clearChatArmed = false;
    if (clearChatTimer) clearTimeout(clearChatTimer);
    try {
      await clearMentorChat(getUid(), getProjectId());
      window.SynthShell?.showToast('Historie AI Mentora vymazána.', 'cyan');
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'Vymazání historie selhalo.', 'danger');
    }
  });

  /* ======================================================================
     AI README.md GENERATOR & BACKUP EXPORT (.json / .md)
     ====================================================================== */

  function setReadmeTab(tab) {
    const isRaw = tab === 'raw';
    btnReadmeTabPreview.classList.toggle('is-active', !isRaw);
    btnReadmeTabRaw.classList.toggle('is-active', isRaw);
    readmeRenderedEl.classList.toggle('hidden', isRaw);
    readmeRawEl.classList.toggle('hidden', !isRaw);
  }

  btnReadmeTabPreview.addEventListener('click', () => setReadmeTab('preview'));
  btnReadmeTabRaw.addEventListener('click', () => setReadmeTab('raw'));

  function closeReadmeModal() {
    readmeModal.classList.add('hidden');
  }

  btnReadmeClose.addEventListener('click', closeReadmeModal);
  readmeModal.addEventListener('click', (e) => {
    if (e.target === readmeModal) closeReadmeModal();
  });

  btnReadmeCopy.addEventListener('click', async () => {
    if (!lastGeneratedReadme) return;
    await navigator.clipboard.writeText(lastGeneratedReadme);
    window.SynthShell?.showToast('README.md zkopírováno do schránky.', 'mint');
  });

  btnReadmeDownload.addEventListener('click', () => {
    if (!lastGeneratedReadme) return;
    triggerFileDownload('README.md', lastGeneratedReadme, 'text/markdown;charset=utf-8');
    window.SynthShell?.showToast('Stahování README.md spuštěno.', 'mint');
  });

  btnGenReadme.addEventListener('click', async () => {
    const project = getProject();
    if (!project) return;

    const labelSpan = btnGenReadme.querySelector('span');
    const origLabel = labelSpan ? labelSpan.textContent : 'Vygenerovat README.md';
    btnGenReadme.disabled = true;
    if (labelSpan) labelSpan.textContent = 'GENERUJI README...';

    try {
      const systemInstruction =
        'Jsi technický dokumentarista. Na základě přiloženého kontextu projektu vygeneruj čistý, profesionální soubor README.md v češtině pro GitHub repozitář. ' +
        'Použij přehledné sekce: Přehled projektu, Klíčové cíle & Stav (checkpointy), Kusovník (BOM jako Markdown tabulka), Potřebné dovednosti / Architektura a Poznámky z vývoje. ' +
        'Striktně NEPOUŽÍVEJ žádné emoji znaky. Vrať pouze čistý Markdown obsah souboru README.md.';

      const { text } = await generateGeminiText({
        systemInstruction,
        prompt: buildProjectContextSummary(project, devlogs),
        temperature: 0.35
      });

      lastGeneratedReadme = text.replace(/^```(?:markdown|md)?\s*/i, '').replace(/\s*```$/i, '').trim();
      renderSafeMarkdown(readmeRenderedEl, lastGeneratedReadme);
      readmeRawEl.textContent = lastGeneratedReadme;
      setReadmeTab('preview');
      readmeModal.classList.remove('hidden');
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'Generování README.md selhalo.', 'danger', 4500);
    } finally {
      btnGenReadme.disabled = false;
      if (labelSpan) labelSpan.textContent = origLabel;
    }
  });

  btnExportJson.addEventListener('click', () => {
    const project = getProject();
    if (!project) return;

    const payload = {
      exportedAt: new Date().toISOString(),
      source: 'SYNTH OS v2.0',
      project: {
        id: project.id,
        name: project.name,
        description: project.description,
        tags: project.tags,
        progress: project.progress,
        checkpoints: project.checkpoints,
        bom: project.bom,
        skillTree: project.skillTree
      },
      blueprints: typeof getBlueprintsSnapshot === 'function' ? getBlueprintsSnapshot() : { cloud: [], local: [] },
      devlogs: devlogs.map((d) => ({
        id: d.id,
        title: d.title,
        category: d.category,
        pinned: d.pinned,
        content: d.content,
        createdAt: formatTimestamp(d.createdAt)
      })),
      mentorChat: mentorMessages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        model: m.model,
        createdAt: formatTimestamp(m.createdAt)
      }))
    };

    const filename = `${slugifyFilename(project.name)}-backup.json`;
    triggerFileDownload(filename, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    window.SynthShell?.showToast(`Záloha ${filename} stažena.`, 'mint');
  });

  btnExportMd.addEventListener('click', () => {
    const project = getProject();
    if (!project) return;
    const bpSnap = typeof getBlueprintsSnapshot === 'function' ? getBlueprintsSnapshot() : { cloud: [], local: [] };
    const mdContent = buildMarkdownBackup(project, devlogs, mentorMessages, bpSnap);
    const filename = `${slugifyFilename(project.name)}-backup.md`;
    triggerFileDownload(filename, mdContent, 'text/markdown;charset=utf-8');
    window.SynthShell?.showToast(`Záloha ${filename} stažena.`, 'mint');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !readmeModal.classList.contains('hidden')) {
      closeReadmeModal();
    }
  });

  return {
    start(uid, projectId) {
      if (unsubDevlogs) unsubDevlogs();
      if (unsubMentor) unsubMentor();

      unsubDevlogs = subscribeDevlogs(uid, projectId, (items) => {
        devlogs = items;
        renderDevlogs();
      });

      unsubMentor = subscribeMentorChat(uid, projectId, (msgs) => {
        mentorMessages = msgs;
        renderMentorMessages();
      });
    }
  };
}
