/**
 * SYNTH OS v2.0 — Tab 1: Bill of Materials (BOM) & AI URL Scraper
 * Columns: Stav (checkbox) | Název & Specifikace (clickable URL) | Kusy | Cena | Akce.
 * Integrates Cloudflare Pages Function POST /api/scrape + Gemini 2.5 Flash extraction,
 * manual CRUD, and live Celkem / Zaplaceno / Zbývá summary.
 * Strictly XSS-safe (DOM API / textContent only, zero raw innerHTML, zero emojis).
 */

import { isSafeHttpUrl } from './firebase-client.js';
import { generateGeminiJson } from './gemini-client.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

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

function makeBomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return 'bom_' + crypto.randomUUID().slice(0, 12);
  }
  return 'bom_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

const czkFormatter = new Intl.NumberFormat('cs-CZ', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});

function formatCzk(amount) {
  const val = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `${czkFormatter.format(val)} Kč`;
}

function parseNumericPrice(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw * 100) / 100;
  }
  const str = String(raw || '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^0-9.]/g, '');
  const n = Number(str);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

export function initProjectBom({ getProject, saveProject }) {
  const scraperForm = document.getElementById('bom-scraper-form');
  const scraperUrlInput = document.getElementById('bom-scraper-url');
  const btnScrape = document.getElementById('btn-bom-scrape');
  const btnAddManual = document.getElementById('btn-bom-add-manual');
  const tbodyEl = document.getElementById('bom-table-body');
  const emptyEl = document.getElementById('bom-empty-state');
  const tableWrapEl = document.getElementById('bom-table-wrap');

  // Summary strip elements
  const totalEl = document.getElementById('bom-summary-total');
  const paidEl = document.getElementById('bom-summary-paid');
  const remainingEl = document.getElementById('bom-summary-remaining');
  const countEl = document.getElementById('bom-summary-count');

  // Add / Edit BOM Modal
  const modal = document.getElementById('bom-item-modal');
  const modalCodeEl = document.getElementById('bom-modal-code');
  const modalTitleEl = document.getElementById('bom-modal-title');
  const modalForm = document.getElementById('bom-item-form');
  const inputName = document.getElementById('bom-input-name');
  const inputSpec = document.getElementById('bom-input-spec');
  const inputQty = document.getElementById('bom-input-qty');
  const inputPrice = document.getElementById('bom-input-price');
  const inputUrl = document.getElementById('bom-input-url');
  const inputOwned = document.getElementById('bom-input-owned');
  const formErrorEl = document.getElementById('bom-form-error');
  const btnSubmit = document.getElementById('btn-bom-submit');
  const btnCloseModal = document.getElementById('btn-close-bom-modal');
  const btnCancelModal = document.getElementById('btn-cancel-bom-modal');

  let editingItemId = null;
  let isSaving = false;

  async function persistBom(nextBom, toastMsg = '') {
    if (isSaving) return;
    isSaving = true;
    try {
      await saveProject({ bom: nextBom });
      if (toastMsg) {
        window.SynthShell?.showToast(toastMsg, 'mint');
      }
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'Uložení kusovníku selhalo.', 'danger', 4000);
    } finally {
      isSaving = false;
    }
  }

  function showFormError(msg) {
    if (!msg) {
      formErrorEl.classList.add('hidden');
      formErrorEl.textContent = '';
    } else {
      formErrorEl.textContent = msg;
      formErrorEl.classList.remove('hidden');
    }
  }

  function openBomModal(prefill = null, mode = 'create') {
    editingItemId = mode === 'edit' && prefill?.id ? prefill.id : null;
    showFormError('');

    if (mode === 'edit') {
      modalCodeEl.textContent = 'BOM // EDIT_COMPONENT';
      modalTitleEl.textContent = 'Upravit položku kusovníku';
      btnSubmit.textContent = 'Uložit změny';
    } else if (mode === 'scrape') {
      modalCodeEl.textContent = 'BOM // AI_EXTRACTED';
      modalTitleEl.textContent = 'Zkontroluj data a zadej počet kusů';
      btnSubmit.textContent = 'Přidat do kusovníku';
    } else {
      modalCodeEl.textContent = 'BOM // ADD_COMPONENT';
      modalTitleEl.textContent = 'Nová položka kusovníku';
      btnSubmit.textContent = 'Přidat do kusovníku';
    }

    inputName.value = prefill?.name || '';
    inputSpec.value = prefill?.spec || '';
    inputQty.value = String(prefill?.qty ?? 1);
    inputPrice.value = prefill?.unitPrice !== undefined && prefill?.unitPrice !== null ? String(prefill.unitPrice) : '0';
    inputUrl.value = prefill?.url || '';
    inputOwned.checked = Boolean(prefill?.owned);

    modal.classList.remove('hidden');
    setTimeout(() => {
      if (mode === 'scrape') {
        inputQty.focus();
        inputQty.select();
      } else {
        inputName.focus();
      }
    }, 40);
  }

  function closeBomModal() {
    modal.classList.add('hidden');
    editingItemId = null;
    modalForm.reset();
    showFormError('');
  }

  function renderBom(project) {
    const items = Array.isArray(project?.bom) ? project.bom : [];
    tbodyEl.textContent = '';

    let totalCost = 0;
    let paidCost = 0;
    let ownedCount = 0;

    items.forEach((item) => {
      const qty = Math.max(1, Number(item.qty) || 1);
      const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
      const lineTotal = qty * unitPrice;
      totalCost += lineTotal;
      if (item.owned) {
        paidCost += lineTotal;
        ownedCount += 1;
      }

      const tr = document.createElement('tr');
      if (item.owned) tr.className = 'is-owned';

      // 1. Stav (checklist vlevo: Mám / Nemám)
      const tdStatus = document.createElement('td');
      tdStatus.className = 'w-[96px]';

      const statusWrap = document.createElement('div');
      statusWrap.className = 'flex items-center gap-2';

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = item.owned ? 'synth-check-btn is-checked' : 'synth-check-btn';
      checkBtn.setAttribute('role', 'checkbox');
      checkBtn.setAttribute('aria-checked', String(Boolean(item.owned)));
      checkBtn.setAttribute('aria-label', `${item.owned ? 'Mám' : 'Nemám'}: ${item.name}`);
      checkBtn.appendChild(createSvg(13, [['polyline', { points: '20 6 9 17 4 12' }]]));
      checkBtn.addEventListener('click', () => {
        const next = items.map((entry) =>
          entry.id === item.id ? { ...entry, owned: !entry.owned } : entry
        );
        persistBom(next);
      });

      const statusTag = document.createElement('span');
      statusTag.className = `font-mono text-[10px] uppercase tracking-wider ${
        item.owned ? 'text-[#00FFA3]' : 'text-[#5A6472]'
      }`;
      statusTag.textContent = item.owned ? 'MÁM' : 'NEMÁM';

      statusWrap.appendChild(checkBtn);
      statusWrap.appendChild(statusTag);
      tdStatus.appendChild(statusWrap);

      // 2. Název & Specifikace (kliknutí na název otevře URL v nové kartě)
      const tdName = document.createElement('td');
      const nameWrap = document.createElement('div');
      nameWrap.className = 'flex flex-wrap items-center gap-2';

      if (item.url && isSafeHttpUrl(item.url)) {
        const link = document.createElement('a');
        link.href = item.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'synth-bom-link text-sm';

        const linkText = document.createElement('span');
        linkText.textContent = item.name;
        link.appendChild(linkText);
        link.appendChild(
          createSvg(
            13,
            [
              ['path', { d: 'M7 17 17 7' }],
              ['path', { d: 'M8 7h9v9' }]
            ],
            'text-[#00E5FF] opacity-80'
          )
        );
        nameWrap.appendChild(link);
      } else {
        const plainName = document.createElement('span');
        plainName.className = 'text-sm font-semibold text-[#F3F4F6]';
        plainName.textContent = item.name;
        nameWrap.appendChild(plainName);
      }

      if (item.spec) {
        const sep = document.createElement('span');
        sep.className = 'font-mono text-xs text-[#2A3444]';
        sep.textContent = '|';

        const specBadge = document.createElement('span');
        specBadge.className = 'synth-bom-spec';
        specBadge.textContent = item.spec;

        nameWrap.appendChild(sep);
        nameWrap.appendChild(specBadge);
      }

      tdName.appendChild(nameWrap);

      // 3. Kusy
      const tdQty = document.createElement('td');
      tdQty.className = 'w-[116px]';

      const stepper = document.createElement('div');
      stepper.className = 'synth-qty-stepper';

      const decBtn = document.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'synth-qty-btn';
      decBtn.setAttribute('aria-label', `Snížit počet kusů pro ${item.name}`);
      decBtn.appendChild(createSvg(12, [['line', { x1: 5, y1: 12, x2: 19, y2: 12 }]]));
      decBtn.disabled = qty <= 1;
      decBtn.addEventListener('click', () => {
        if (qty <= 1) return;
        const next = items.map((entry) =>
          entry.id === item.id ? { ...entry, qty: qty - 1 } : entry
        );
        persistBom(next);
      });

      const qtyVal = document.createElement('span');
      qtyVal.className = 'font-mono text-xs font-semibold text-[#F3F4F6] tabular-nums min-w-[28px] text-center';
      qtyVal.textContent = String(qty);

      const incBtn = document.createElement('button');
      incBtn.type = 'button';
      incBtn.className = 'synth-qty-btn';
      incBtn.setAttribute('aria-label', `Zvýšit počet kusů pro ${item.name}`);
      incBtn.appendChild(
        createSvg(12, [
          ['line', { x1: 12, y1: 5, x2: 12, y2: 19 }],
          ['line', { x1: 5, y1: 12, x2: 19, y2: 12 }]
        ])
      );
      incBtn.addEventListener('click', () => {
        const next = items.map((entry) =>
          entry.id === item.id ? { ...entry, qty: qty + 1 } : entry
        );
        persistBom(next);
      });

      stepper.appendChild(decBtn);
      stepper.appendChild(qtyVal);
      stepper.appendChild(incBtn);
      tdQty.appendChild(stepper);

      // 4. Cena (jednotková + celková řádková)
      const tdPrice = document.createElement('td');
      tdPrice.className = 'w-[170px]';

      const priceWrap = document.createElement('div');
      priceWrap.className = 'flex flex-col';

      const lineEl = document.createElement('span');
      lineEl.className = 'font-mono text-xs font-semibold text-[#F3F4F6] tabular-nums';
      lineEl.textContent = formatCzk(lineTotal);

      const unitEl = document.createElement('span');
      unitEl.className = 'font-mono text-[10px] text-[#8B949E] tabular-nums';
      unitEl.textContent = `${formatCzk(unitPrice)} / ks`;

      priceWrap.appendChild(lineEl);
      priceWrap.appendChild(unitEl);
      tdPrice.appendChild(priceWrap);

      // 5. Akce (Editace + Smazání)
      const tdActions = document.createElement('td');
      tdActions.className = 'w-[96px] text-right';

      const actionsWrap = document.createElement('div');
      actionsWrap.className = 'inline-flex items-center gap-1.5';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'synth-icon-btn';
      editBtn.setAttribute('aria-label', `Upravit položku ${item.name}`);
      editBtn.appendChild(
        createSvg(13, [
          ['path', { d: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7' }],
          ['path', { d: 'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z' }]
        ])
      );
      editBtn.addEventListener('click', () => openBomModal(item, 'edit'));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'synth-icon-btn synth-icon-btn--danger';
      delBtn.setAttribute('aria-label', `Smazat položku ${item.name}`);
      delBtn.appendChild(
        createSvg(13, [
          ['polyline', { points: '3 6 5 6 21 6' }],
          ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
        ])
      );
      delBtn.addEventListener('click', () => {
        const next = items.filter((entry) => entry.id !== item.id);
        persistBom(next, `Položka "${item.name}" odstraněna z kusovníku.`);
      });

      actionsWrap.appendChild(editBtn);
      actionsWrap.appendChild(delBtn);
      tdActions.appendChild(actionsWrap);

      tr.appendChild(tdStatus);
      tr.appendChild(tdName);
      tr.appendChild(tdQty);
      tr.appendChild(tdPrice);
      tr.appendChild(tdActions);
      tbodyEl.appendChild(tr);
    });

    const remainingCost = Math.max(0, totalCost - paidCost);
    totalEl.textContent = formatCzk(totalCost);
    paidEl.textContent = formatCzk(paidCost);
    remainingEl.textContent = formatCzk(remainingCost);
    countEl.textContent = `MÁM ${ownedCount} / ${items.length} POLOŽEK`;

    const hasItems = items.length > 0;
    tableWrapEl.classList.toggle('hidden', !hasItems);
    emptyEl.classList.toggle('hidden', hasItems);
  }

  // Manual Add / Edit Submit
  modalForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const project = getProject();
    if (!project) return;

    const name = inputName.value.trim();
    const spec = inputSpec.value.trim();
    const qty = Math.max(1, Math.round(Number(inputQty.value) || 1));
    const unitPrice = parseNumericPrice(inputPrice.value);
    const rawUrl = inputUrl.value.trim();
    const owned = Boolean(inputOwned.checked);

    if (!name) {
      showFormError('Zadej název součástky.');
      inputName.focus();
      return;
    }

    if (rawUrl && !isSafeHttpUrl(rawUrl)) {
      showFormError('URL odkazu musí začínat na https:// nebo http://.');
      inputUrl.focus();
      return;
    }

    const current = Array.isArray(project.bom) ? project.bom : [];
    let next;
    let msg;

    if (editingItemId) {
      next = current.map((item) =>
        item.id === editingItemId
          ? { ...item, name, spec, qty, unitPrice, url: rawUrl, owned }
          : item
      );
      msg = 'Položka kusovníku uložena.';
    } else {
      if (current.length >= 500) {
        showFormError('Dosažen maximální limit 500 položek v kusovníku.');
        return;
      }
      next = [
        ...current,
        { id: makeBomId(), owned, name, spec, qty, unitPrice, url: rawUrl }
      ];
      msg = 'Položka přidána do kusovníku.';
    }

    btnSubmit.disabled = true;
    try {
      await persistBom(next, msg);
      closeBomModal();
    } finally {
      btnSubmit.disabled = false;
    }
  });

  // AI URL Scraper -> Cloudflare Pages Function /api/scrape -> Gemini extraction
  scraperForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawUrl = scraperUrlInput.value.trim();

    if (!rawUrl) {
      window.SynthShell?.showToast('Vlož HTTPS odkaz na produkt z e-shopu.', 'warn');
      scraperUrlInput.focus();
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      window.SynthShell?.showToast('Neplatný formát URL adresy.', 'warn');
      return;
    }

    if (parsedUrl.protocol !== 'https:') {
      window.SynthShell?.showToast('AI scraper podporuje pouze zabezpečené https:// odkazy.', 'warn');
      return;
    }

    const btnLabel = btnScrape.querySelector('span');
    const originalLabel = btnLabel ? btnLabel.textContent : 'Načíst přes AI';
    btnScrape.disabled = true;
    if (btnLabel) btnLabel.textContent = 'STAHUJI STRÁNKU...';

    try {
      const scrapeRes = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: parsedUrl.toString() })
      });

      let scrapeData = null;
      try {
        scrapeData = await scrapeRes.json();
      } catch {
        throw new Error('Serverový scraper (/api/scrape) není v tomto prostředí dostupný. Položku můžeš přidat ručně.');
      }

      if (!scrapeRes.ok || !scrapeData?.ok) {
        throw new Error(scrapeData?.error || `Scraper vrátil chybu HTTP ${scrapeRes.status}.`);
      }

      if (btnLabel) btnLabel.textContent = 'AI EXTRAHUJE DATA...';

      const systemInstruction =
        'Jsi technický asistent pro kusovníky (BOM). Z očištěného textu stránky e-shopu vytěž přesně tyto údaje: ' +
        '1) "name": stručný zjednodušený technický název součástky bez marketingové omáčky (max 50 znaků, např. "ESP32-S3 DevKit", "Ventilátor 120mm", "Ložisko 608-2RS"). ' +
        '2) "spec": velmi krátká 1-2 slovná klíčová technická specifikace (max 24 znaků, např. "16MB", "12V PWM", "M3x10", "5V 3A"). Pokud není jasná, vrať "". ' +
        '3) "unitPrice": jednotková cena v Kč jako čisté číslo (bez měny; pokud je cena v EUR/USD, přibližně ji převeď na CZK, jinak 0). ' +
        'Žádné emoji. Vrať výhradně JSON objekt {"name": "...", "spec": "...", "unitPrice": 0}.';

      const prompt = [
        `URL: ${scrapeData.url || parsedUrl.toString()}`,
        `TITULEK STRÁNKY: ${scrapeData.title || ''}`,
        `TEXT STRÁNKY:\n${scrapeData.text || ''}`
      ].join('\n\n');

      const { data } = await generateGeminiJson({
        systemInstruction,
        prompt,
        temperature: 0.1
      });

      const extracted = {
        name: String(data?.name || scrapeData.title || '').trim().slice(0, 140),
        spec: String(data?.spec || '').trim().slice(0, 60),
        unitPrice: parseNumericPrice(data?.unitPrice),
        qty: 1,
        url: scrapeData.url || parsedUrl.toString(),
        owned: false
      };

      scraperUrlInput.value = '';
      openBomModal(extracted, 'scrape');
      window.SynthShell?.showToast('Data vytažena přes AI. Zkontroluj počet kusů a ulož.', 'mint');
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'Extrakce z URL selhala.', 'warn', 4800);
      // Offer immediate manual entry with URL already filled in
      openBomModal({ name: '', spec: '', qty: 1, unitPrice: 0, url: parsedUrl.toString(), owned: false }, 'create');
    } finally {
      btnScrape.disabled = false;
      if (btnLabel) btnLabel.textContent = originalLabel;
    }
  });

  btnAddManual.addEventListener('click', () => openBomModal(null, 'create'));
  btnCloseModal.addEventListener('click', closeBomModal);
  btnCancelModal.addEventListener('click', closeBomModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeBomModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      closeBomModal();
    }
  });

  return {
    render: renderBom
  };
}
