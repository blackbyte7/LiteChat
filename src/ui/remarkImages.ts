interface Node {
  type: string;
  children?: Node[];
  url?: string;
  alt?: string | null;
  value?: string;
}

/**
 * Turn images in model output into links. Loading them would send a request to
 * whatever address the model wrote, and a prompt injection in an attached
 * document can use that to leak the conversation through the image URL.
 */
export function remarkImagesToLinks() {
  return (tree: Node) => rewrite(tree, false);
}

function rewrite(node: Node, insideLink: boolean): void {
  if (!node.children) return;
  const inLink = insideLink || node.type === 'link' || node.type === 'linkReference';
  node.children = node.children.map((child) => {
    if (child.type !== 'image' && child.type !== 'imageReference') {
      rewrite(child, inLink);
      return child;
    }
    const text: Node = { type: 'text', value: `Image: ${child.alt || child.url || 'untitled'}` };
    if (inLink) return text;
    return { ...child, type: child.type === 'image' ? 'link' : 'linkReference', children: [text] };
  });
}
