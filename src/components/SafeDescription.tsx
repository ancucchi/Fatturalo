import React, { useMemo } from 'react';
import { parseSafeHtmlDescription, type SafeHtmlNode } from '../utils/safeHtmlDescription';

interface SafeDescriptionProps {
  html: string;
}

function renderNode(node: SafeHtmlNode, key: string): React.ReactNode {
  if (node.type === 'text') {
    return node.text;
  }

  if (node.type === 'br') {
    return <br key={key} />;
  }

  const children = node.children.map((child, idx) => renderNode(child, `${key}-${idx}`));

  switch (node.tag) {
    case 'b':
    case 'strong':
      return (
        <strong key={key} className="font-bold">
          {children}
        </strong>
      );
    case 'i':
    case 'em':
      return (
        <em key={key} className="italic">
          {children}
        </em>
      );
    case 'u':
      return (
        <u key={key} className="underline">
          {children}
        </u>
      );
    case 'small':
      return (
        <small key={key} className="text-sm">
          {children}
        </small>
      );
    case 'code':
      return (
        <code key={key} className="bg-neutral-100 px-1 py-0.5 font-mono text-sm">
          {children}
        </code>
      );
    case 'p':
      return (
        <span key={key} className="mt-2 block first:mt-0">
          {children}
        </span>
      );
    case 'a':
      if (!node.href) {
        return <React.Fragment key={key}>{children}</React.Fragment>;
      }
      return (
        <a
          key={key}
          href={node.href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#004d00] underline hover:opacity-80"
        >
          {children}
        </a>
      );
    default:
      return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

/**
 * Renderizza in sicurezza i tag HTML consentiti presenti in descrizione.txt
 * tramite elementi React nativi (senza iniezione HTML grezza).
 */
export const SafeDescription: React.FC<SafeDescriptionProps> = ({ html }) => {
  const nodes = useMemo(() => parseSafeHtmlDescription(html), [html]);
  return <>{nodes.map((node, idx) => renderNode(node, `desc-${idx}`))}</>;
};
