/**
 * SYNTH OS v2.0 — XSS-Safe Markdown Renderer
 * Renders Markdown for Devlog entries, AI Mentor responses, and README previews.
 * Uses markdown-it + DOMPurify (returning a sanitized DocumentFragment via
 * RETURN_DOM_FRAGMENT, never raw innerHTML) with a 100% DOM-API fallback
 * renderer if external CDN libraries are unavailable.
 */

let mdInstance = null;

function getMarkdownIt() {
  if (mdInstance) return mdInstance;
  if (typeof window !== 'undefined' && typeof window.markdownit === 'function') {
    mdInstance = window.markdownit({
      html: false,
      linkify: true,
      breaks: true,
      typographer: false
    });
  }
  return mdInstance;
}

function isSafeLinkHref(href) {
  if (typeof href !== 'string') return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed, window.location.origin);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
  } catch {
    return false;
  }
}

/**
 * Pure DOM-API fallback Markdown renderer (zero innerHTML, zero dependencies).
 * Supports headings, fenced code blocks, bullet/numbered lists, inline code,
 * bold text, and validated https:// links.
 */
function renderInlineFallback(text, parentEl) {
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  let lastIndex = 0;
  let match;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parentEl.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }

    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = token.slice(1, -1);
      parentEl.appendChild(code);
    } else if (token.startsWith('**') && token.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = token.slice(2, -2);
      parentEl.appendChild(strong);
    } else if (token.startsWith('[')) {
      const splitIdx = token.indexOf('](');
      const label = token.slice(1, splitIdx);
      const href = token.slice(splitIdx + 2, -1);
      if (isSafeLinkHref(href)) {
        const a = document.createElement('a');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.className = 'text-[#00E5FF] underline underline-offset-4 hover:text-[#00FFA3]';
        a.textContent = label;
        parentEl.appendChild(a);
      } else {
        parentEl.appendChild(document.createTextNode(label));
      }
    }

    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    parentEl.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

function buildFallbackFragment(markdownText) {
  const frag = document.createDocumentFragment();
  const lines = String(markdownText || '').replace(/\r\n/g, '\n').split('\n');

  let inCodeBlock = false;
  let codeLines = [];
  let currentList = null;

  const flushList = () => {
    if (currentList) {
      frag.appendChild(currentList);
      currentList = null;
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      flushList();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLines = [];
      } else {
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = codeLines.join('\n');
        pre.appendChild(code);
        frag.appendChild(pre);
        inCodeBlock = false;
        codeLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      flushList();
      const level = hMatch[1].length;
      const h = document.createElement(`h${level}`);
      renderInlineFallback(hMatch[2], h);
      frag.appendChild(h);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (ulMatch) {
      if (!currentList || currentList.tagName !== 'UL') {
        flushList();
        currentList = document.createElement('ul');
      }
      const li = document.createElement('li');
      renderInlineFallback(ulMatch[1], li);
      currentList.appendChild(li);
      continue;
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (!currentList || currentList.tagName !== 'OL') {
        flushList();
        currentList = document.createElement('ol');
      }
      const li = document.createElement('li');
      renderInlineFallback(olMatch[1], li);
      currentList.appendChild(li);
      continue;
    }

    flushList();
    const p = document.createElement('p');
    renderInlineFallback(trimmed, p);
    frag.appendChild(p);
  }

  if (inCodeBlock && codeLines.length > 0) {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = codeLines.join('\n');
    pre.appendChild(code);
    frag.appendChild(pre);
  }

  flushList();
  return frag;
}

/**
 * Safely renders Markdown into targetContainer using DOMPurify (RETURN_DOM_FRAGMENT)
 * or the zero-dependency DOM-API fallback. Never assigns raw innerHTML.
 */
export function renderSafeMarkdown(targetContainer, markdownText) {
  if (!targetContainer) return;
  targetContainer.textContent = '';

  const text = String(markdownText || '');
  if (!text.trim()) return;

  const md = getMarkdownIt();
  const purifier = typeof window !== 'undefined' ? window.DOMPurify : null;

  if (md && purifier && typeof purifier.sanitize === 'function') {
    const renderedHtml = md.render(text);
    const fragment = purifier.sanitize(renderedHtml, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: [
        'h1', 'h2', 'h3', 'h4', 'p', 'br', 'hr',
        'ul', 'ol', 'li', 'strong', 'em', 'code', 'pre',
        'blockquote', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td'
      ],
      ALLOWED_ATTR: ['href', 'title'],
      ALLOW_DATA_ATTR: false
    });

    fragment.querySelectorAll('a').forEach((link) => {
      const href = link.getAttribute('href') || '';
      if (!isSafeLinkHref(href)) {
        const span = document.createElement('span');
        span.textContent = link.textContent || '';
        link.replaceWith(span);
        return;
      }
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
      link.classList.add('text-[#00E5FF]', 'underline', 'underline-offset-4', 'hover:text-[#00FFA3]');
    });

    targetContainer.appendChild(fragment);
    return;
  }

  targetContainer.appendChild(buildFallbackFragment(text));
}
