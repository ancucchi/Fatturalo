/**
 * Convertitore sicuro (anti-XSS) da Markdown (README.md) a pagina HTML5 autonoma
 * per la guida Help apribile in una nuova finestra.
 */

import { APP_BUILD_DATE, APP_VERSION } from '../version';
import { escapeHtml } from './sanitize';

export interface HelpHtmlOptions {
  baseHref?: string;
  imageMap?: Record<string, string>;
}

function resolveSafeUrl(rawUrl: string, baseHref?: string): string {
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('blob:')) {
    return trimmed;
  }
  if (baseHref && !/^[a-z]+:/i.test(trimmed)) {
    try {
      return new URL(trimmed, baseHref).href;
    } catch {
      return trimmed;
    }
  }
  return '#';
}

function formatInlineMarkdown(raw: string, options?: HelpHtmlOptions): string {
  // Estraiamo prima i segmenti speciali (`code` e [label](url)) per evitare conflitti con * e **
  const tokens: string[] = [];
  const placeholder = (html: string): string => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000TOK${idx}\u0000`;
  };

  let working = raw.replace(/`([^`]+)`/g, (_m, code: string) =>
    placeholder(`<code>${escapeHtml(code)}</code>`)
  );

  working = working.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) => {
    const safeHref = resolveSafeUrl(url, options?.baseHref);
    return placeholder(
      `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
    );
  });

  working = escapeHtml(working);
  working = working.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  working = working.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  return working.replace(/\u0000TOK(\d+)\u0000/g, (_m, idxStr: string) => tokens[Number(idxStr)] ?? '');
}

/**
 * Converte il testo Markdown di README.md in una guida HTML5 completa e autonoma.
 */
export function generateHelpHtml(markdown: string, options?: HelpHtmlOptions): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const htmlParts: string[] = [];

  type ListState = { type: 'ul' | 'ol'; hasNestedUl: boolean } | null;
  let listState: ListState = null;

  const closeList = () => {
    if (!listState) return;
    if (listState.hasNestedUl) {
      htmlParts.push('</ul></li>');
    } else {
      htmlParts.push('</li>');
    }
    htmlParts.push(listState.type === 'ol' ? '</ol>' : '</ul>');
    listState = null;
  };

  let paragraphBuffer: string[] = [];
  const flushParagraph = () => {
    if (paragraphBuffer.length === 0) return;
    const text = paragraphBuffer.join(' ');
    htmlParts.push(`<p>${formatInlineMarkdown(text, options)}</p>`);
    paragraphBuffer = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushParagraph();
      closeList();
      continue;
    }

    if (trimmed === '---' || trimmed === '***') {
      flushParagraph();
      closeList();
      htmlParts.push('<hr>');
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushParagraph();
      closeList();
      const level = headingMatch[1].length;
      htmlParts.push(`<h${level}>${formatInlineMarkdown(headingMatch[2], options)}</h${level}>`);
      continue;
    }

    const imageMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(trimmed);
    if (imageMatch) {
      flushParagraph();
      closeList();
      const alt = imageMatch[1];
      const rawSrc = imageMatch[2].trim();
      const mapped = options?.imageMap?.[rawSrc] ?? rawSrc;
      const safeSrc = resolveSafeUrl(mapped, options?.baseHref);
      htmlParts.push(
        `<figure class="screenshot-card"><img src="${escapeHtml(safeSrc)}" alt="${escapeHtml(alt)}" loading="lazy" /><figcaption>${escapeHtml(alt)}</figcaption></figure>`
      );
      continue;
    }

    const nestedBulletMatch = /^ {2,}-\s+(.+)$/.exec(rawLine);
    if (nestedBulletMatch && listState) {
      flushParagraph();
      if (!listState.hasNestedUl) {
        htmlParts.push('<ul>');
        listState.hasNestedUl = true;
      }
      htmlParts.push(`<li>${formatInlineMarkdown(nestedBulletMatch[1], options)}</li>`);
      continue;
    }

    const orderedMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (orderedMatch) {
      flushParagraph();
      if (!listState || listState.type !== 'ol') {
        closeList();
        htmlParts.push('<ol>');
        listState = { type: 'ol', hasNestedUl: false };
      } else {
        if (listState.hasNestedUl) {
          htmlParts.push('</ul>');
          listState.hasNestedUl = false;
        }
        htmlParts.push('</li>');
      }
      htmlParts.push(`<li>${formatInlineMarkdown(orderedMatch[1], options)}`);
      continue;
    }

    const bulletMatch = /^-\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      flushParagraph();
      if (!listState || listState.type !== 'ul') {
        closeList();
        htmlParts.push('<ul>');
        listState = { type: 'ul', hasNestedUl: false };
      } else {
        if (listState.hasNestedUl) {
          htmlParts.push('</ul>');
          listState.hasNestedUl = false;
        }
        htmlParts.push('</li>');
      }
      htmlParts.push(`<li>${formatInlineMarkdown(bulletMatch[1], options)}`);
      continue;
    }

    if (listState) {
      closeList();
    }
    paragraphBuffer.push(trimmed);
  }

  flushParagraph();
  closeList();

  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Guida Fatturalo v${escapeHtml(APP_VERSION)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 20px;
      background: #ffffff;
      color: #000000;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 14px;
      line-height: 1.6;
    }
    .guide-shell {
      max-width: 960px;
      margin: 0 auto;
      border: 1px solid #d4d4d4;
      padding: 36px;
      background: #ffffff;
    }
    h1 {
      margin: 0 0 14px;
      font-size: 28px;
      color: #004d00;
      border-bottom: 2px solid #004d00;
      padding-bottom: 10px;
    }
    h2 {
      margin: 28px 0 12px;
      font-size: 20px;
      color: #004d00;
      border-bottom: 1px solid #e5e5e5;
      padding-bottom: 6px;
    }
    h3 {
      margin: 22px 0 10px;
      font-size: 16px;
      color: #004d00;
    }
    p {
      margin: 10px 0;
    }
    ul, ol {
      margin: 10px 0 14px;
      padding-left: 22px;
    }
    li {
      margin: 6px 0;
    }
    li > ul {
      margin: 6px 0;
    }
    hr {
      border: 0;
      border-top: 1px solid #d4d4d4;
      margin: 24px 0;
    }
    code {
      font-family: "Courier New", Courier, monospace;
      font-size: 12.5px;
      background: #f4f8f4;
      border: 1px solid #dce5dc;
      padding: 1px 5px;
    }
    a {
      color: #004d00;
      font-weight: 700;
    }
    .screenshot-card {
      margin: 14px 0 22px;
      border: 1px solid #d4d4d4;
      background: #fafafa;
      padding: 12px;
    }
    .screenshot-card img {
      display: block;
      width: 100%;
      height: auto;
      border: 1px solid #e5e5e5;
      background: #ffffff;
    }
    .screenshot-card figcaption {
      margin-top: 8px;
      font-size: 12px;
      color: #525252;
      text-align: center;
    }
    .guide-footer {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #e5e5e5;
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: #004d00;
      font-style: italic;
    }
    @media (max-width: 680px) {
      .guide-shell { padding: 20px; }
    }
  </style>
</head>
<body>
  <main class="guide-shell">
    ${htmlParts.join('\n    ')}
    <footer class="guide-footer">
      <span>Fatturalo v${escapeHtml(APP_VERSION)} — Generata in data ${escapeHtml(APP_BUILD_DATE)}</span>
      <span>made by Ancucchi</span>
    </footer>
  </main>
</body>
</html>`;
}
