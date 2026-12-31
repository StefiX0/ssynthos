/**
 * SYNTH OS v2.0 — Global Navigation Shell & Telemetry Controller
 * Renders the fixed desktop left dock, mobile bottom nav, 28px telemetry bar,
 * toast notifications, and cursor-reactive radial card border spotlights.
 */

const SVG_BASE = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

export const ICONS = {
  brand: `<svg ${SVG_BASE}>
    <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
    <path d="M7.5 12h2l1.5-3.5L13 15.5l1.5-3.5h2" />
  </svg>`,
  home: `<svg ${SVG_BASE}>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
  </svg>`,
  projects: `<svg ${SVG_BASE}>
    <path d="M3 6a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z" />
    <path d="M8 13h8" />
    <path d="M8 16.5h5" />
  </svg>`,
  tools: `<svg ${SVG_BASE}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <rect x="9" y="9" width="6" height="6" />
    <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" />
  </svg>`,
  account: `<svg ${SVG_BASE}>
    <circle cx="12" cy="8" r="4" />
    <path d="M5 20a7 7 0 0 1 14 0" />
  </svg>`,
  arrowUpRight: `<svg ${SVG_BASE}>
    <path d="M7 17 17 7" />
    <path d="M8 7h9v9" />
  </svg>`,
  arrowLeft: `<svg ${SVG_BASE}>
    <path d="M19 12H5" />
    <path d="m12 19-7-7 7-7" />
  </svg>`,
  check: `<svg ${SVG_BASE}>
    <polyline points="20 6 9 17 4 12" />
  </svg>`,
  alert: `<svg ${SVG_BASE}>
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>`,
  key: `<svg ${SVG_BASE}>
    <circle cx="7.5" cy="15.5" r="4.5" />
    <path d="m21 2-9.6 9.6" />
    <path d="m15.5 7.5 3 3L22 7l-3-3" />
  </svg>`
};

export function icon(name, className = '') {
  const raw = ICONS[name] || '';
  if (!className || !raw) return raw;
  return raw.replace('<svg ', `<svg class="${className}" `);
}

function getStoredUsername() {
  return (localStorage.getItem('SYNTH_USERNAME') || '').trim();
}

function getStoredApiKey() {
  return (
    localStorage.getItem('SYNTH_API_KEY') ||
    localStorage.getItem('GEMINI_API_KEY') ||
    ''
  ).trim();
}

function hasStoredApiKey() {
  return getStoredApiKey().length > 0;
}

function formatClock(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function createDockHTML(activeNav) {
  const homeActive = activeNav === 'home' ? 'is-active' : '';
  const projectsActive = activeNav === 'projects' ? 'is-active' : '';
  const toolsActive = activeNav === 'tools' ? 'is-active' : '';
  const accountActive = activeNav === 'account' ? 'is-active' : '';

  return `
    <aside class="synth-dock" aria-label="SYNTH OS navigace">
      <div>
        <a href="index.html" class="synth-dock-brand ${homeActive}" ${homeActive ? 'aria-current="page"' : ''}>
          <div class="synth-brand-mark">${ICONS.brand}</div>
          <div class="min-w-0">
            <div class="synth-brand-title">SYNTH OS</div>
            <div class="synth-brand-sub">TERMINAL v2.0</div>
          </div>
        </a>

        <div class="synth-dock-section-label">
          <span>MODULES</span>
          <span>02</span>
        </div>

        <nav class="synth-dock-nav" aria-label="Hlavní moduly">
          <a href="projects.html" class="synth-dock-link ${projectsActive}" ${projectsActive ? 'aria-current="page"' : ''}>
            ${ICONS.projects}
            <span><span class="synth-dock-code">01 //</span> PROJECTS</span>
          </a>
          <a href="tools.html" class="synth-dock-link ${toolsActive}" ${toolsActive ? 'aria-current="page"' : ''}>
            ${ICONS.tools}
            <span><span class="synth-dock-code">02 //</span> TOOLS</span>
          </a>
        </nav>
      </div>

      <div class="synth-dock-footer">
        <a href="account.html" class="synth-dock-engine-pill" id="synth-dock-api-pill" title="Konfigurace Gemini API klíče">
          <span>GEMINI API</span>
          <span id="synth-dock-api-state" class="synth-api-state synth-api-state--offline">OFFLINE</span>
        </a>

        <a href="account.html" class="synth-dock-link ${accountActive}" ${accountActive ? 'aria-current="page"' : ''}>
          ${ICONS.account}
          <span class="truncate"><span class="synth-dock-code">SYS //</span> ACCOUNT</span>
        </a>
      </div>
    </aside>

    <nav class="synth-mobile-nav" aria-label="Mobilní navigace">
      <a href="index.html" class="synth-mobile-link ${homeActive}" ${homeActive ? 'aria-current="page"' : ''}>
        ${ICONS.home}
        <span>HOME</span>
      </a>
      <a href="projects.html" class="synth-mobile-link ${projectsActive}" ${projectsActive ? 'aria-current="page"' : ''}>
        ${ICONS.projects}
        <span>PROJECTS</span>
      </a>
      <a href="tools.html" class="synth-mobile-link ${toolsActive}" ${toolsActive ? 'aria-current="page"' : ''}>
        ${ICONS.tools}
        <span>TOOLS</span>
      </a>
      <a href="account.html" class="synth-mobile-link ${accountActive}" ${accountActive ? 'aria-current="page"' : ''}>
        ${ICONS.account}
        <span>ACCOUNT</span>
      </a>
    </nav>

    <footer class="synth-telemetry" role="status" aria-live="polite">
      <div class="synth-telemetry-group">
        <span class="synth-telemetry-brand">SYNTH_OS v2.0</span>
        <span class="synth-telemetry-sep">|</span>
        <a href="legal.html" class="synth-telemetry-link" title="Zásady ochrany soukromí a podmínky použití">LEGAL</a>
      </div>

      <div class="synth-telemetry-group">
        <span class="synth-telemetry-sync" id="synth-telemetry-sync" data-state="synced">
          <span class="synth-led-dot synth-led-dot--mint" id="synth-sync-dot"></span>
          <span id="synth-sync-label">CLOUD: SYNCED</span>
        </span>
      </div>

      <div class="synth-telemetry-group">
        <span class="synth-telemetry-hide-sm text-[#8B949E] uppercase truncate max-w-[140px]" id="synth-telemetry-user">OPERATOR</span>
        <span class="synth-telemetry-sep synth-telemetry-hide-sm">|</span>
        <span class="tabular-nums text-[#F3F4F6]" id="synth-telemetry-clock">${formatClock()}</span>
      </div>
    </footer>

    <div class="synth-toast" id="synth-toast" role="alert" aria-live="assertive"></div>
  `;
}

let toastTimer = null;

function showToast(message, tone = 'cyan', durationMs = 2800) {
  let el = document.getElementById('synth-toast');
  if (!el && document.body) {
    el = document.createElement('div');
    el.id = 'synth-toast';
    el.className = 'synth-toast';
    el.setAttribute('role', 'alert');
    el.setAttribute('aria-live', 'assertive');
    document.body.appendChild(el);
  }
  if (!el) return;

  const dotClass =
    tone === 'mint'
      ? 'synth-led-dot--mint'
      : tone === 'warn'
        ? 'synth-led-dot--warn'
        : tone === 'danger'
          ? 'synth-led-dot--danger'
          : 'synth-led-dot--cyan';

  el.dataset.tone = tone;
  el.textContent = '';

  const dot = document.createElement('span');
  dot.className = `synth-led-dot ${dotClass}`;
  const text = document.createElement('span');
  text.textContent = String(message ?? '');
  el.appendChild(dot);
  el.appendChild(text);

  el.classList.add('is-visible');

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-visible');
  }, durationMs);
}

function setSyncStatus(state = 'synced', customLabel = '') {
  const wrapper = document.getElementById('synth-telemetry-sync');
  const dot = document.getElementById('synth-sync-dot');
  const label = document.getElementById('synth-sync-label');
  if (!wrapper || !dot || !label) return;

  const defaults = {
    synced: { text: 'CLOUD: SYNCED', dotClass: 'synth-led-dot--mint' },
    syncing: { text: 'SYNCING...', dotClass: 'synth-led-dot--warn' },
    local: { text: 'LOCAL: READY', dotClass: 'synth-led-dot--muted' },
    error: { text: 'CLOUD: ERROR', dotClass: 'synth-led-dot--danger' }
  };

  const cfg = defaults[state] || defaults.synced;
  wrapper.dataset.state = state;
  dot.className = `synth-led-dot ${cfg.dotClass}`;
  label.textContent = customLabel || cfg.text;
}

function refreshUser() {
  const username = getStoredUsername() || 'GUEST';
  const userEl = document.getElementById('synth-telemetry-user');
  if (userEl) userEl.textContent = username;

  const currentKey = getStoredApiKey();
  if (currentKey !== apiStatus.lastKey) {
    apiStatus.lastKey = currentKey;
    apiStatus.lastFailed = false;
  }
  renderApiState();
}

/* Gemini API badge state machine: ACTIVE / OFFLINE / WORKING / ERROR */
const apiStatus = { inflight: 0, lastFailed: false, lastKey: getStoredApiKey() };

function computeApiState() {
  if (apiStatus.inflight > 0) return 'working';
  if (!hasStoredApiKey()) return 'offline';
  if (apiStatus.lastFailed) return 'error';
  return 'active';
}

function renderApiState() {
  const el = document.getElementById('synth-dock-api-state');
  if (!el) return;
  const state = computeApiState();
  el.textContent = state.toUpperCase();
  el.className = `synth-api-state synth-api-state--${state}`;
  el.dataset.state = state;
  const pill = document.getElementById('synth-dock-api-pill');
  if (pill) pill.setAttribute('aria-label', `Gemini API: ${state.toUpperCase()}`);
}

window.addEventListener('synth:gemini', (event) => {
  const detail = event?.detail || {};
  if (detail.phase === 'start') {
    apiStatus.inflight += 1;
  } else if (detail.phase === 'end') {
    apiStatus.inflight = Math.max(0, apiStatus.inflight - 1);
    apiStatus.lastFailed = detail.ok === false;
  }
  renderApiState();
});

function initSpotlightTracking() {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canHover = window.matchMedia('(hover: hover)').matches;
  if (reducedMotion || !canHover) return;

  let pointerX = -999;
  let pointerY = -999;
  let rafPending = false;

  const updateSpotlights = () => {
    rafPending = false;
    const cards = document.querySelectorAll('[data-spotlight]');
    cards.forEach((card) => {
      const rect = card.getBoundingClientRect();
      const pad = 120;
      const isNear =
        pointerX >= rect.left - pad &&
        pointerX <= rect.right + pad &&
        pointerY >= rect.top - pad &&
        pointerY <= rect.bottom + pad;

      if (isNear) {
        card.style.setProperty('--mx', `${pointerX - rect.left}px`);
        card.style.setProperty('--my', `${pointerY - rect.top}px`);
        card.classList.add('has-spotlight');
      } else {
        card.classList.remove('has-spotlight');
      }
    });
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(updateSpotlights);
      }
    },
    { passive: true }
  );

  document.addEventListener('pointerleave', () => {
    document.querySelectorAll('[data-spotlight].has-spotlight').forEach((card) => {
      card.classList.remove('has-spotlight');
    });
  });
}

function initClock() {
  const clockEl = document.getElementById('synth-telemetry-clock');
  if (!clockEl) return;

  const tick = () => {
    clockEl.textContent = formatClock();
  };
  tick();
  setInterval(tick, 1000);
}

function initShell() {
  const body = document.body;
  const authRequired = body.dataset.authRequired !== 'false';
  const renderChrome = body.dataset.shellChrome !== 'false';

  if (authRequired && !getStoredUsername()) {
    window.location.href = 'login.html';
    return;
  }

  if (renderChrome && !document.querySelector('.synth-dock')) {
    const activeNav = body.dataset.activeNav || 'home';
    const wrapper = document.createElement('div');
    wrapper.id = 'synth-shell-chrome';
    wrapper.innerHTML = createDockHTML(activeNav);
    body.appendChild(wrapper);

    refreshUser();
    initClock();

    const initialSync = body.dataset.syncStatus || 'synced';
    setSyncStatus(initialSync);
  }

  initSpotlightTracking();

  window.addEventListener('storage', () => {
    refreshUser();
  });
}

window.SynthShell = {
  setSyncStatus,
  refreshUser,
  hasApiKey: hasStoredApiKey,
  getUsername: getStoredUsername,
  showToast,
  icon
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initShell);
} else {
  initShell();
}
