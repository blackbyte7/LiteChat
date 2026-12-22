import { memo, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { remarkImagesToLinks } from '../remarkImages';
import { Icon } from './Icon';

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return textOf((node.props as { children?: ReactNode }).children);
  }
  return '';
}

export function CopyButton({ text, label = 'Copy', className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className ?? 'icon-btn'}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1_500);
        } catch {
          // Clipboard access can be denied; nothing useful to show.
        }
      }}
    >
      <Icon name={copied ? 'check' : 'copy'} size={14} />
    </button>
  );
}

function CodeBlock({ children, ...rest }: ComponentPropsWithoutRef<'pre'>) {
  const child = Array.isArray(children) ? children[0] : children;
  const className =
    child && typeof child === 'object' && 'props' in child ? ((child.props as { className?: string }).className ?? '') : '';
  const language = /language-([\w+#-]+)/.exec(className)?.[1] ?? 'text';
  return (
    <div className="code-block">
      <div className="code-block-header">
        <span>{language}</span>
        <CopyButton text={textOf(children).replace(/\n$/, '')} label="Copy code" />
      </div>
      <pre {...rest}>{children}</pre>
    </div>
  );
}

const components: Components = {
  pre: ({ node: _node, ...props }) => <CodeBlock {...props} />,
  a: ({ node: _node, href, ...props }) => <a href={href} target="_blank" rel="noopener noreferrer" {...props} />,
  table: ({ node: _node, ...props }) => (
    <div className="table-wrap">
      <table {...props} />
    </div>
  ),
};

const remarkPlugins: Options['remarkPlugins'] = [remarkGfm, remarkImagesToLinks];
// Only highlight blocks that name a language; unknown languages stay plain text.
const rehypePlugins: Options['rehypePlugins'] = [[rehypeHighlight, { detect: false }]];

/** Model output is rendered as Markdown without raw HTML (`skipHtml`) or remote images. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  );
});
