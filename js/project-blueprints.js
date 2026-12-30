/**
 * SYNTH OS v2.0 — Tab 2: Blueprints & Files (Hybrid Storage)
 * 1) Small images/schematics: HTML5 Canvas compression (max 1400px, quality ~0.75, < 250 KB)
 *    saved as Base64 into Firestore subcollection `blueprints` with Lightbox preview.
 * 2) Large files: either (A) external cloud link (Google Drive / OneDrive / GitHub) in
 *    Firestore `blueprints`, or (B) browser-local IndexedDB storage (`js/local-files.js`)
 *    labeled with a prominent `LOCAL ONLY` badge.
 * Strictly XSS-safe (DOM API / textContent only, zero raw innerHTML, zero emojis).
 */

import {
  subscribeBlueprints,
  addBlueprintItem,
  deleteBlueprintItem,
  isSafeHttpUrl
} from './firebase-client.js';
import { compressImageFile, formatBytes } from './image-utils.js';
import {
  listLocalFiles,
  saveLocalFile,
  downloadLocalFile,
  deleteLocalFile
} from './local-files.js';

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

function detectLinkProvider(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host.includes('drive.google.com') || host.includes('docs.google.com')) return 'Google Drive';
    if (host.includes('onedrive.live.com') || host.includes('1drv.ms') || host.includes('sharepoint.com')) return 'OneDrive';
    if (host.includes('github.com') || host.includes('gist.github.com')) return 'GitHub';
    if (host.includes('printables.com') || host.includes('thingiverse.com') || host.includes('grabcad.com')) return 'CAD Hub';
    if (host.includes('oshwlab.com') || host.includes('easyeda.com')) return 'EasyEDA';
    return host.replace(/^www\./, '');
  } catch {
    return 'Externí odkaz';
  }
}

export function initProjectBlueprints({ getUid, getProjectId }) {
  const cloudGridEl = document.getElementById('bp-cloud-images-grid');
  const cloudEmptyEl = document.getElementById('bp-cloud-images-empty');
  const filesListEl = document.getElementById('bp-files-list');
  const filesEmptyEl = document.getElementById('bp-files-empty');
  const countsBadgeEl = document.getElementById('bp-counts-badge');

  // Upload controls
  const imageInput = document.getElementById('bp-image-input');
  const btnUploadImage = document.getElementById('btn-bp-upload-image');
  const btnAddLink = document.getElementById('btn-bp-add-link');
  const localFileInput = document.getElementById('bp-local-file-input');
  const btnUploadLocal = document.getElementById('btn-bp-upload-local');

  // Add external link modal
  const linkModal = document.getElementById('bp-link-modal');
  const linkForm = document.getElementById('bp-link-form');
  const linkNameInput = document.getElementById('bp-link-name');
  const linkUrlInput = document.getElementById('bp-link-url');
  const linkDescInput = document.getElementById('bp-link-desc');
  const linkErrorEl = document.getElementById('bp-link-error');
  const btnCloseLinkModal = document.getElementById('btn-close-bp-link');
  const btnCancelLinkModal = document.getElementById('btn-cancel-bp-link');
  const btnSubmitLink = document.getElementById('btn-submit-bp-link');

  // Lightbox modal
  const lightboxModal = document.getElementById('bp-lightbox-modal');
  const lightboxImg = document.getElementById('bp-lightbox-img');
  const lightboxTitle = document.getElementById('bp-lightbox-title');
  const lightboxMeta = document.getElementById('bp-lightbox-meta');
  const lightboxDesc = document.getElementById('bp-lightbox-desc');
  const btnLightboxDownload = document.getElementById('btn-bp-lightbox-download');
  const btnLightboxClose = document.getElementById('btn-close-bp-lightbox');

  let cloudBlueprints = [];
  let localFiles = [];
  let unsubscribe = null;
  let activeLightboxItem = null;

  function updateCounts() {
    const imgCount = cloudBlueprints.filter((b) => b.type === 'image' && b.dataUrl).length;
    const linkCount = cloudBlueprints.filter((b) => b.type !== 'image').length;
    const localCount = localFiles.length;
    countsBadgeEl.textContent = `${imgCount} SCHÉMAT // ${linkCount} CLOUD // ${localCount} LOCAL`;
  }

  function openLightbox(item) {
    activeLightboxItem = item;
    lightboxImg.src = item.dataUrl;
    lightboxImg.alt = item.name;
    lightboxTitle.textContent = item.name;
    const parts = [];
    if (item.width && item.height) parts.push(`${item.width}x${item.height}px`);
    if (item.byteSize) parts.push(formatBytes(item.byteSize));
    parts.push('CLOUD: FIRESTORE');
    lightboxMeta.textContent = parts.join(' // ');
    lightboxDesc.textContent = item.description || '';
    lightboxDesc.classList.toggle('hidden', !item.description);
    lightboxModal.classList.remove('hidden');
  }

  function closeLightbox() {
    lightboxModal.classList.add('hidden');
    lightboxImg.removeAttribute('src');
    activeLightboxItem = null;
  }

  function renderAll() {
    updateCounts();

    const cloudImages = cloudBlueprints.filter((b) => b.type === 'image' && b.dataUrl);
    const cloudLinks = cloudBlueprints.filter((b) => b.type !== 'image');

    // 1. Render Cloud Images / Schematics Grid
    cloudGridEl.textContent = '';
    cloudEmptyEl.classList.toggle('hidden', cloudImages.length > 0);

    cloudImages.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'synth-bp-card';

      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'synth-bp-thumb';
      thumbBtn.setAttribute('aria-label', `Zobrazit schéma ${item.name} v lightboxu`);

      const img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = item.name;
      img.loading = 'lazy';
      thumbBtn.appendChild(img);

      const zoomHint = document.createElement('span');
      zoomHint.className = 'synth-bp-zoom';
      zoomHint.appendChild(
        createSvg(14, [
          ['polyline', { points: '15 3 21 3 21 9' }],
          ['polyline', { points: '9 21 3 21 3 15' }],
          ['line', { x1: 21, y1: 3, x2: 14, y2: 10 }],
          ['line', { x1: 3, y1: 21, x2: 10, y2: 14 }]
        ])
      );
      thumbBtn.appendChild(zoomHint);
      thumbBtn.addEventListener('click', () => openLightbox(item));

      const footer = document.createElement('div');
      footer.className = 'p-3.5 flex items-center justify-between gap-2 border-t border-[#1E242E]';

      const meta = document.createElement('div');
      meta.className = 'min-w-0 flex-1';

      const title = document.createElement('div');
      title.className = 'text-sm font-semibold text-[#F3F4F6] truncate';
      title.textContent = item.name;

      const sub = document.createElement('div');
      sub.className = 'font-mono text-[10px] text-[#8B949E] mt-0.5 tabular-nums';
      sub.textContent = [
        item.byteSize ? formatBytes(item.byteSize) : '',
        item.width && item.height ? `${item.width}x${item.height}` : '',
        'SYNCED'
      ]
        .filter(Boolean)
        .join(' // ');

      meta.appendChild(title);
      meta.appendChild(sub);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'synth-icon-btn synth-icon-btn--danger shrink-0';
      delBtn.setAttribute('aria-label', `Smazat schéma ${item.name}`);
      delBtn.appendChild(
        createSvg(13, [
          ['polyline', { points: '3 6 5 6 21 6' }],
          ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
        ])
      );
      delBtn.addEventListener('click', async () => {
        try {
          await deleteBlueprintItem(getUid(), getProjectId(), item.id);
          window.SynthShell?.showToast(`Schéma "${item.name}" smazáno.`, 'cyan');
        } catch (err) {
          window.SynthShell?.showToast(err.message || 'Smazání selhalo.', 'danger', 4000);
        }
      });

      footer.appendChild(meta);
      footer.appendChild(delBtn);

      card.appendChild(thumbBtn);
      card.appendChild(footer);
      cloudGridEl.appendChild(card);
    });

    // 2. Render Large Files List (External Cloud Links + IndexedDB LOCAL ONLY)
    filesListEl.textContent = '';
    const totalFiles = cloudLinks.length + localFiles.length;
    filesEmptyEl.classList.toggle('hidden', totalFiles > 0);

    // External Cloud Links
    cloudLinks.forEach((linkItem) => {
      const row = document.createElement('div');
      row.className = 'synth-bp-file-row';

      const left = document.createElement('div');
      left.className = 'flex items-center gap-3 min-w-0 flex-1';

      const iconBox = document.createElement('div');
      iconBox.className = 'w-9 h-9 rounded-lg bg-[#05070A] border border-[#1E242E] flex items-center justify-center text-[#00E5FF] shrink-0';
      iconBox.appendChild(
        createSvg(16, [
          ['path', { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' }],
          ['path', { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' }]
        ])
      );

      const textCol = document.createElement('div');
      textCol.className = 'min-w-0 flex-1';

      const nameLine = document.createElement('div');
      nameLine.className = 'flex flex-wrap items-center gap-2';

      if (linkItem.url && isSafeHttpUrl(linkItem.url)) {
        const anchor = document.createElement('a');
        anchor.href = linkItem.url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.className = 'synth-bom-link text-sm';
        const span = document.createElement('span');
        span.textContent = linkItem.name;
        anchor.appendChild(span);
        anchor.appendChild(
          createSvg(13, [
            ['path', { d: 'M7 17 17 7' }],
            ['path', { d: 'M8 7h9v9' }]
          ], 'text-[#00E5FF]')
        );
        nameLine.appendChild(anchor);
      } else {
        const span = document.createElement('span');
        span.className = 'text-sm font-semibold text-[#F3F4F6]';
        span.textContent = linkItem.name;
        nameLine.appendChild(span);
      }

      const providerBadge = document.createElement('span');
      providerBadge.className = 'synth-badge synth-badge--cyan';
      providerBadge.textContent = linkItem.provider || 'CLOUD LINK';
      nameLine.appendChild(providerBadge);

      textCol.appendChild(nameLine);

      if (linkItem.description) {
        const desc = document.createElement('p');
        desc.className = 'text-xs text-[#8B949E] mt-1 mb-0 truncate';
        desc.textContent = linkItem.description;
        textCol.appendChild(desc);
      }

      left.appendChild(iconBox);
      left.appendChild(textCol);

      const actions = document.createElement('div');
      actions.className = 'flex items-center gap-2 shrink-0';

      if (linkItem.url && isSafeHttpUrl(linkItem.url)) {
        const openBtn = document.createElement('a');
        openBtn.href = linkItem.url;
        openBtn.target = '_blank';
        openBtn.rel = 'noopener noreferrer';
        openBtn.className = 'synth-btn synth-btn--sm';
        openBtn.textContent = 'Otevřít';
        actions.appendChild(openBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'synth-icon-btn synth-icon-btn--danger';
      delBtn.setAttribute('aria-label', `Smazat odkaz ${linkItem.name}`);
      delBtn.appendChild(
        createSvg(13, [
          ['polyline', { points: '3 6 5 6 21 6' }],
          ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
        ])
      );
      delBtn.addEventListener('click', async () => {
        try {
          await deleteBlueprintItem(getUid(), getProjectId(), linkItem.id);
          window.SynthShell?.showToast(`Odkaz "${linkItem.name}" smazán.`, 'cyan');
        } catch (err) {
          window.SynthShell?.showToast(err.message || 'Smazání selhalo.', 'danger', 4000);
        }
      });

      actions.appendChild(delBtn);
      row.appendChild(left);
      row.appendChild(actions);
      filesListEl.appendChild(row);
    });

    // IndexedDB LOCAL ONLY files
    localFiles.forEach((lf) => {
      const row = document.createElement('div');
      row.className = 'synth-bp-file-row';

      const left = document.createElement('div');
      left.className = 'flex items-center gap-3 min-w-0 flex-1';

      const iconBox = document.createElement('div');
      iconBox.className = 'w-9 h-9 rounded-lg bg-[#05070A] border border-[#F59E0B]/35 flex items-center justify-center text-[#F59E0B] shrink-0';
      iconBox.appendChild(
        createSvg(16, [
          ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
          ['polyline', { points: '14 2 14 8 20 8' }]
        ])
      );

      const textCol = document.createElement('div');
      textCol.className = 'min-w-0 flex-1';

      const nameLine = document.createElement('div');
      nameLine.className = 'flex flex-wrap items-center gap-2';

      const nameEl = document.createElement('span');
      nameEl.className = 'text-sm font-semibold text-[#F3F4F6] truncate';
      nameEl.textContent = lf.name;

      const localBadge = document.createElement('span');
      localBadge.className = 'synth-badge synth-badge--warn';
      localBadge.textContent = 'LOCAL ONLY';

      const sizeBadge = document.createElement('span');
      sizeBadge.className = 'font-mono text-[10px] text-[#8B949E] tabular-nums';
      sizeBadge.textContent = formatBytes(lf.byteSize);

      nameLine.appendChild(nameEl);
      nameLine.appendChild(localBadge);
      nameLine.appendChild(sizeBadge);
      textCol.appendChild(nameLine);

      const subLine = document.createElement('div');
      subLine.className = 'font-mono text-[10px] text-[#5A6472] mt-1 truncate';
      subLine.textContent = `${lf.fileName} // Uloženo v IndexedDB tohoto prohlížeče`;
      textCol.appendChild(subLine);

      left.appendChild(iconBox);
      left.appendChild(textCol);

      const actions = document.createElement('div');
      actions.className = 'flex items-center gap-2 shrink-0';

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'synth-btn synth-btn--sm';
      dlBtn.textContent = 'Stáhnout';
      dlBtn.addEventListener('click', async () => {
        try {
          await downloadLocalFile(lf.id);
        } catch (err) {
          window.SynthShell?.showToast(err.message || 'Stažení selhalo.', 'danger', 4000);
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'synth-icon-btn synth-icon-btn--danger';
      delBtn.setAttribute('aria-label', `Smazat lokální soubor ${lf.name}`);
      delBtn.appendChild(
        createSvg(13, [
          ['polyline', { points: '3 6 5 6 21 6' }],
          ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
        ])
      );
      delBtn.addEventListener('click', async () => {
        try {
          await deleteLocalFile(lf.id);
          await refreshLocalFiles();
          window.SynthShell?.showToast(`Lokální soubor "${lf.name}" odstraněn.`, 'cyan');
        } catch (err) {
          window.SynthShell?.showToast(err.message || 'Smazání selhalo.', 'danger', 4000);
        }
      });

      actions.appendChild(dlBtn);
      actions.appendChild(delBtn);
      row.appendChild(left);
      row.appendChild(actions);
      filesListEl.appendChild(row);
    });
  }

  async function refreshLocalFiles() {
    const pid = getProjectId();
    if (!pid) return;
    try {
      localFiles = await listLocalFiles(pid);
    } catch {
      localFiles = [];
    }
    renderAll();
  }

  /* Upload compressed schematic/image to Firestore */
  btnUploadImage.addEventListener('click', () => imageInput.click());

  imageInput.addEventListener('change', async () => {
    const file = imageInput.files?.[0];
    if (!file) return;

    const uid = getUid();
    const pid = getProjectId();
    if (!uid || !pid) return;

    const btnLabel = btnUploadImage.querySelector('span');
    const origText = btnLabel ? btnLabel.textContent : 'Nahrát schéma (Cloud)';
    btnUploadImage.disabled = true;
    if (btnLabel) btnLabel.textContent = 'KOMPRIMUJI...';

    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 1400,
        maxHeight: 1400,
        quality: 0.75,
        maxBytes: 245 * 1024
      });

      const baseName = file.name.replace(/\.[^.]+$/, '') || file.name;
      await addBlueprintItem(uid, pid, {
        name: baseName,
        type: 'image',
        dataUrl: compressed.dataUrl,
        mimeType: compressed.mimeType,
        fileName: file.name,
        byteSize: compressed.byteSize,
        width: compressed.width,
        height: compressed.height
      });

      window.SynthShell?.showToast(
        `Schéma uloženo do cloudu (${formatBytes(compressed.byteSize)}).`,
        'mint'
      );
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'Nahrání obrázku selhalo.', 'danger', 4500);
    } finally {
      imageInput.value = '';
      btnUploadImage.disabled = false;
      if (btnLabel) btnLabel.textContent = origText;
    }
  });

  /* Upload large file to IndexedDB (LOCAL ONLY) */
  btnUploadLocal.addEventListener('click', () => localFileInput.click());

  localFileInput.addEventListener('change', async () => {
    const file = localFileInput.files?.[0];
    if (!file) return;
    const pid = getProjectId();
    if (!pid) return;

    btnUploadLocal.disabled = true;
    try {
      await saveLocalFile(pid, file, { name: file.name });
      await refreshLocalFiles();
      window.SynthShell?.showToast(`Soubor uložen lokálně do IndexedDB (${formatBytes(file.size)}).`, 'mint');
    } catch (err) {
      window.SynthShell?.showToast(err.message || 'Lokální uložení selhalo.', 'danger', 4500);
    } finally {
      localFileInput.value = '';
      btnUploadLocal.disabled = false;
    }
  });

  /* External cloud link modal */
  function showLinkError(msg) {
    if (!msg) {
      linkErrorEl.classList.add('hidden');
      linkErrorEl.textContent = '';
    } else {
      linkErrorEl.textContent = msg;
      linkErrorEl.classList.remove('hidden');
    }
  }

  function openLinkModal() {
    linkForm.reset();
    showLinkError('');
    linkModal.classList.remove('hidden');
    setTimeout(() => linkNameInput.focus(), 40);
  }

  function closeLinkModal() {
    linkModal.classList.add('hidden');
    linkForm.reset();
    showLinkError('');
  }

  btnAddLink.addEventListener('click', openLinkModal);
  btnCloseLinkModal.addEventListener('click', closeLinkModal);
  btnCancelLinkModal.addEventListener('click', closeLinkModal);
  linkModal.addEventListener('click', (e) => {
    if (e.target === linkModal) closeLinkModal();
  });

  linkForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const uid = getUid();
    const pid = getProjectId();
    if (!uid || !pid) return;

    const name = linkNameInput.value.trim();
    const url = linkUrlInput.value.trim();
    const description = linkDescInput.value.trim();

    if (!name) {
      showLinkError('Zadej název souboru nebo odkazu.');
      linkNameInput.focus();
      return;
    }
    if (!isSafeHttpUrl(url)) {
      showLinkError('Odkaz musí začínat na https:// nebo http://.');
      linkUrlInput.focus();
      return;
    }

    btnSubmitLink.disabled = true;
    try {
      await addBlueprintItem(uid, pid, {
        name,
        type: 'link',
        url,
        provider: detectLinkProvider(url),
        description
      });
      closeLinkModal();
      window.SynthShell?.showToast('Externí odkaz uložen do cloudu.', 'mint');
    } catch (err) {
      showLinkError(err.message || 'Uložení odkazu selhalo.');
    } finally {
      btnSubmitLink.disabled = false;
    }
  });

  /* Lightbox actions */
  btnLightboxClose.addEventListener('click', closeLightbox);
  lightboxModal.addEventListener('click', (e) => {
    if (e.target === lightboxModal) closeLightbox();
  });

  btnLightboxDownload.addEventListener('click', () => {
    if (!activeLightboxItem?.dataUrl) return;
    const a = document.createElement('a');
    a.href = activeLightboxItem.dataUrl;
    a.download = activeLightboxItem.fileName || `${activeLightboxItem.name}.webp`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!lightboxModal.classList.contains('hidden')) closeLightbox();
      if (!linkModal.classList.contains('hidden')) closeLinkModal();
    }
  });

  return {
    start(uid, projectId) {
      if (unsubscribe) unsubscribe();
      unsubscribe = subscribeBlueprints(uid, projectId, (items) => {
        cloudBlueprints = items;
        renderAll();
      });
      refreshLocalFiles();
    },
    getSnapshot() {
      return {
        cloud: cloudBlueprints.map(({ dataUrl, ...meta }) => ({
          ...meta,
          hasEmbeddedImage: Boolean(dataUrl)
        })),
        local: localFiles
      };
    }
  };
}
