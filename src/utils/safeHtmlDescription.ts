/**
 * Parser sicuro a allowlist per interpretare i tag HTML essenziali nel file descrizione.txt
 * senza usare dangerouslySetInnerHTML e prevenendo qualsiasi iniezione XSS.
 */

export type AllowedTag = 'b' | 'strong' | 'i' | 'em' | 'u' | 'small' | 'code' | 'p' | 'a';

export type SafeHtmlNode =
  | { type: 'text'; text: string }
  | { type: 'br' }
  | {
      type: 'element';
      tag: AllowedTag;
      href?: string;
      children: SafeHtmlNode[];
    };

const ALLOWED_TAGS = new Set<AllowedTag>([
  'b',
  'strong',
  'i',
  'em',
  'u',
  'small',
  'code',
  'p',
  'a',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  agrave: 'à',
  egrave: 'è',
  eacute: 'é',
  igrave: 'ì',
  ograve: 'ò',
  ugrave: 'ù',
  Agrave: 'À',
  Egrave: 'È',
  Eacute: 'É',
  Igrave: 'Ì',
  Ograve: 'Ò',
  Ugrave: 'Ù',
  euro: '€',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    return NAMED_ENTITIES[entity] ?? full;
  });
}

function extractSafeHref(attrsRaw: string): string | undefined {
  const match = attrsRaw.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
  if (!match) return undefined;
  const raw = decodeHtmlEntities((match[1] ?? match[2] ?? match[3] ?? '').trim());
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }
  return undefined;
}

export function parseSafeHtmlDescription(html: string): SafeHtmlNode[] {
  // Rimuove preventivamente eventuali blocchi <script> o <style> con il loro contenuto
  const sanitized = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

  const root: SafeHtmlNode[] = [];
  const stack: Array<{ tag: AllowedTag; href?: string; children: SafeHtmlNode[] }> = [];

  const currentChildren = (): SafeHtmlNode[] =>
    stack.length > 0 ? stack[stack.length - 1].children : root;

  const pushText = (rawText: string) => {
    if (!rawText) return;
    const decoded = decodeHtmlEntities(rawText);
    if (!decoded) return;
    currentChildren().push({ type: 'text', text: decoded });
  };

  const tagRegex = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(sanitized)) !== null) {
    if (match.index > lastIndex) {
      pushText(sanitized.slice(lastIndex, match.index));
    }
    lastIndex = tagRegex.lastIndex;

    const fullMatch = match[0];
    const rawTag = match[1].toLowerCase();
    const attrsRaw = match[2] || '';
    const isClosing = fullMatch.startsWith('</');
    const isSelfClosing = /\/\s*>$/.test(fullMatch);

    if (rawTag === 'br') {
      if (!isClosing) {
        currentChildren().push({ type: 'br' });
      }
      continue;
    }

    if (!ALLOWED_TAGS.has(rawTag as AllowedTag)) {
      continue;
    }

    const tag = rawTag as AllowedTag;

    if (isClosing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].tag === tag) {
          while (stack.length > i) {
            const popped = stack.pop()!;
            currentChildren().push({
              type: 'element',
              tag: popped.tag,
              href: popped.href,
              children: popped.children,
            });
          }
          break;
        }
      }
      continue;
    }

    if (isSelfClosing) {
      continue;
    }

    const href = tag === 'a' ? extractSafeHref(attrsRaw) : undefined;
    stack.push({ tag, href, children: [] });
  }

  if (lastIndex < sanitized.length) {
    pushText(sanitized.slice(lastIndex));
  }

  while (stack.length > 0) {
    const popped = stack.pop()!;
    currentChildren().push({
      type: 'element',
      tag: popped.tag,
      href: popped.href,
      children: popped.children,
    });
  }

  return root;
}
