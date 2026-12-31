import {isValidElement, type ReactNode} from 'react';
import {parseCard} from './MarkdownContent';

// A shared Card is a snapshot of the standalone editor's Markdown source.
// Keep links inert on the flip target. Elsewhere use the Card reader’s safe links.
export function CommunityCardText({source, as: Tag}: {
  source: string;
  as: 'strong' | 'p' | 'h1' | 'h2';
}) {
  const blocks = parseCard(source, Tag !== 'h1');
  const first = blocks[0];
  if (blocks.length === 1 && isValidElement<{children: ReactNode}>(first) && first.type === 'p') {
    return <Tag>{first.props.children}</Tag>;
  }
  return <div>{blocks}</div>;
}
