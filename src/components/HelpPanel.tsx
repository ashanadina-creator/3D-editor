import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  Hash,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Square,
  X,
} from 'lucide-react';

const CHECKLIST_STORAGE_KEY = 'zeliya_help_checklist_v1';

// Temporary: expose /docs/audit/ as a separate tree directly below Manual Pengguna.
const SHOW_AUDIT_TREE_TEMP = true;

const RAW_MANUAL_DOCS = import.meta.glob('/docs/manual/**/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const RAW_AUDIT_DOCS = SHOW_AUDIT_TREE_TEMP
  ? (import.meta.glob('/docs/audit/**/*.md', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>)
  : {};

type DocSection = 'manual' | 'audit';

interface DocHeading {
  id: string;
  level: 2 | 3;
  text: string;
}

interface HelpDoc {
  section: DocSection;
  path: string; // e.g. "docs/manual/rigging-dan-animasi/01-pengenalan-dan-dua-timeline.md"
  relPath: string; // e.g. "rigging-dan-animasi/01-pengenalan-dan-dua-timeline.md"
  fileName: string;
  folderSegments: string[];
  title: string;
  content: string;
  headings: DocHeading[];
  searchText: string;
}

interface FolderTreeNode {
  kind: 'folder';
  id: string;
  name: string;
  badge?: string;
  accent?: 'amber' | 'rose';
  children: TreeNode[];
}

interface DocTreeNode {
  kind: 'doc';
  id: string;
  doc: HelpDoc;
}

type TreeNode = FolderTreeNode | DocTreeNode;

interface HelpPanelProps {
  onClose: () => void;
  initialDocPath?: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[`*_~()[\]{}:.,/?!+'"\\]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function stripInlineMarkdown(value: string): string {
  return value
    .replace(/`\[[A-Z]+(?::\s*[^\]]+)?\]`/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTitleAndHeadings(content: string, fallbackName: string): {
  title: string;
  headings: DocHeading[];
} {
  const lines = content.split(/\r?\n/);
  let title = fallbackName.replace(/\.md$/i, '').replace(/[-_]/g, ' ');
  const headings: DocHeading[] = [];
  const usedIds = new Map<string, number>();
  let inCodeFence = false;
  let foundH1 = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const match = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (!match) continue;

    const level = match[1].length;
    const cleanText = stripInlineMarkdown(match[2]);

    if (level === 1 && !foundH1) {
      title = cleanText;
      foundH1 = true;
      continue;
    }

    if (level === 2 || level === 3) {
      const baseId = slugify(cleanText) || 'section';
      const seen = usedIds.get(baseId) ?? 0;
      usedIds.set(baseId, seen + 1);
      const id = seen === 0 ? baseId : `${baseId}-${seen}`;
      headings.push({ id, level, text: cleanText });
    }
  }

  return { title, headings };
}

function formatFolderName(segment: string): string {
  return segment
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .replace(/\bDan\b/g, 'dan');
}

function buildDocsForSection(
  rawMap: Record<string, string>,
  section: DocSection
): HelpDoc[] {
  const prefix = `docs/${section}/`;
  const docs: HelpDoc[] = Object.entries(rawMap).map(([rawKey, rawContent]) => {
    const normalized = rawKey.replace(/^\/+/, '');
    const relPath = normalized.startsWith(prefix) ? normalized.slice(prefix.length) : normalized;
    const parts = relPath.split('/');
    const fileName = parts[parts.length - 1] ?? relPath;
    const folderSegments = parts.slice(0, -1);
    const content = typeof rawContent === 'string' ? rawContent : '';
    const { title, headings } = extractTitleAndHeadings(content, fileName);

    return {
      section,
      path: normalized,
      relPath,
      fileName,
      folderSegments,
      title,
      content,
      headings,
      searchText: `${title} ${relPath} ${content}`.toLowerCase(),
    };
  });

  // Put README.md first inside each folder, then sort by filename numerically (01-, 02-, ...).
  docs.sort((a, b) => {
    const aDir = a.folderSegments.join('/');
    const bDir = b.folderSegments.join('/');
    if (aDir !== bDir) return aDir.localeCompare(bDir, undefined, { numeric: true });
    const aReadme = a.fileName.toLowerCase() === 'readme.md';
    const bReadme = b.fileName.toLowerCase() === 'readme.md';
    if (aReadme !== bReadme) return aReadme ? -1 : 1;
    return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
  });

  return docs;
}

function buildTree(
  docs: HelpDoc[],
  section: DocSection,
  rootLabel: string,
  options?: { badge?: string; accent?: 'amber' | 'rose' }
): FolderTreeNode {
  const root: FolderTreeNode = {
    kind: 'folder',
    id: `folder:${section}`,
    name: rootLabel,
    badge: options?.badge,
    accent: options?.accent ?? 'amber',
    children: [],
  };

  for (const doc of docs) {
    let cursor = root;
    let accum: string = section;
    for (const seg of doc.folderSegments) {
      accum = `${accum}/${seg}`;
      const folderId = `folder:${accum}`;
      let next = cursor.children.find(
        (c): c is FolderTreeNode => c.kind === 'folder' && c.id === folderId
      );
      if (!next) {
        next = {
          kind: 'folder',
          id: folderId,
          name: formatFolderName(seg),
          accent: options?.accent ?? 'amber',
          children: [],
        };
        cursor.children.push(next);
      }
      cursor = next;
    }
    cursor.children.push({
      kind: 'doc',
      id: doc.path,
      doc,
    });
  }

  return root;
}

function resolveRelativeDocPath(currentRelPath: string, href: string): string | null {
  if (!href || /^https?:\/\//i.test(href) || href.startsWith('#') || href.startsWith('mailto:')) {
    return null;
  }
  const cleanHref = href.split('#')[0].split('?')[0];
  if (!cleanHref.toLowerCase().endsWith('.md')) return null;

  const baseParts = currentRelPath.split('/').slice(0, -1);
  for (const segment of cleanHref.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') baseParts.pop();
    else baseParts.push(segment);
  }
  return baseParts.join('/');
}

interface BadgeMeta {
  label: string;
  className: string;
  defaultTooltip: string;
}

const STATUS_BADGE_META: Record<string, BadgeMeta> = {
  WIP: {
    label: '❗ WIP',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25',
    defaultTooltip: 'Work in progress — bagian ini masih disusun atau dalam pengembangan.',
  },
  BROKEN: {
    label: 'Broken',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/40 hover:bg-rose-500/25',
    defaultTooltip: 'Fitur ini belum bekerja sebagaimana mestinya.',
  },
  EXPERIMENTAL: {
    label: 'Experimental',
    className: 'bg-violet-500/15 text-violet-300 border-violet-500/40 hover:bg-violet-500/25',
    defaultTooltip: 'Fitur eksperimental — perilaku atau tampilan masih dapat berubah.',
  },
  PARTIAL: {
    label: 'Partial',
    className: 'bg-orange-500/15 text-orange-300 border-orange-500/40 hover:bg-orange-500/25',
    defaultTooltip: 'Dukungan sebagian — belum semua opsi tersedia.',
  },
  LEGACY: {
    label: 'Legacy',
    className: 'bg-slate-500/20 text-slate-300 border-slate-400/35 hover:bg-slate-500/30',
    defaultTooltip: 'Fitur lama — tersedia sementara, disarankan memakai alternatif utama.',
  },
  DEPRECATED: {
    label: 'Deprecated',
    className: 'bg-slate-500/20 text-slate-300 border-slate-400/35 hover:bg-slate-500/30',
    defaultTooltip: 'Sudah tidak direkomendasikan dan dapat dihapus pada pembaruan mendatang.',
  },
  OK: {
    label: 'OK',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25',
    defaultTooltip: 'Berfungsi normal.',
  },
  REDUNDAN: {
    label: 'Redundan',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25',
    defaultTooltip: 'Audit: ditemukan lebih dari satu kontrol/fitur dengan fungsi serupa.',
  },
  INKONSISTEN: {
    label: 'Inkonsisten',
    className: 'bg-orange-500/15 text-orange-300 border-orange-500/40 hover:bg-orange-500/25',
    defaultTooltip: 'Audit: perilaku berbeda antar panel atau belum sinkron.',
  },
  BUG: {
    label: 'Bug',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/40 hover:bg-rose-500/25',
    defaultTooltip: 'Audit: perilaku kode saat ini tidak sesuai ekspektasi.',
  },
  CATATAN: {
    label: 'Catatan',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/35 hover:bg-sky-500/25',
    defaultTooltip: 'Audit: perilaku teknis yang perlu dikonfirmasi.',
  },
};

function parseStatusBadge(raw: string): { tag: string; meta: BadgeMeta; tooltip: string } | null {
  const match = raw.match(/^\[([A-Z]+)(?::\s*([^\]]+))?\]$/);
  if (!match) return null;
  const tag = match[1];
  const meta = STATUS_BADGE_META[tag];
  if (!meta) return null;
  const custom = match[2]?.trim();
  return {
    tag,
    meta,
    tooltip: custom || meta.defaultTooltip,
  };
}

const StatusBadge: React.FC<{ label: string; className: string; tooltip: string }> = ({
  label,
  className,
  tooltip,
}) => {
  const [visible, setVisible] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeBelow: boolean }>({
    top: 0,
    left: 0,
    placeBelow: false,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const updateCoords = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const placeBelow = rect.top < 72;
    const rawLeft = rect.left + rect.width / 2;
    const margin = 128;
    const clampedLeft = Math.min(Math.max(rawLeft, margin), window.innerWidth - margin);
    setCoords({
      top: placeBelow ? rect.bottom + 8 : rect.top - 8,
      left: clampedLeft,
      placeBelow,
    });
  };

  useEffect(() => {
    if (!visible && !pinned) return;
    updateCoords();
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) {
        setPinned(false);
        setVisible(false);
      }
    };
    const handleScroll = () => {
      if (pinned) updateCoords();
      else setVisible(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', updateCoords);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', updateCoords);
    };
  }, [visible, pinned]);

  const show = visible || pinned;

  return (
    <span className="inline-flex items-center align-middle mx-0.5">
      <button
        ref={btnRef}
        type="button"
        aria-label={`${label}: ${tooltip}`}
        aria-expanded={show}
        onMouseEnter={() => {
          updateCoords();
          setVisible(true);
        }}
        onMouseLeave={() => setVisible(false)}
        onFocus={() => {
          updateCoords();
          setVisible(true);
        }}
        onBlur={() => {
          setVisible(false);
          setPinned(false);
        }}
        onClick={(e) => {
          e.stopPropagation();
          updateCoords();
          setPinned((prev) => !prev);
        }}
        className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none tracking-wide cursor-help transition-colors ${className}`}
      >
        {label}
      </button>
      {show && (
        <span
          role="tooltip"
          style={{
            top: coords.top,
            left: coords.left,
            transform: coords.placeBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
          }}
          className="fixed z-[100] pointer-events-none w-60 max-w-[80vw] px-2.5 py-1.5 rounded-lg bg-[#1d2331] border border-white/15 shadow-2xl text-[11px] font-normal leading-snug text-slate-100 text-center"
        >
          {tooltip}
        </span>
      )}
    </span>
  );
};

function renderInline(
  text: string,
  keyPrefix: string,
  onNavigateLink: (href: string) => void
): React.ReactNode[] {
  // Match links, bold, italic, or inline code in one safe pass.
  const tokenRegex = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (!part) return null;

    if (part.startsWith('[') && part.includes('](') && part.endsWith(')')) {
      const m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        const label = m[1];
        const href = m[2];
        const isExternal = /^https?:\/\//i.test(href);
        return (
          <button
            key={key}
            type="button"
            onClick={() => {
              if (!isExternal) onNavigateLink(href);
            }}
            className={`underline underline-offset-2 decoration-sky-400/60 text-sky-300 hover:text-sky-200 transition-colors ${
              isExternal ? 'cursor-default' : 'cursor-pointer'
            }`}
          >
            {renderInline(label, `${key}-l`, onNavigateLink)}
          </button>
        );
      }
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const inner = part.slice(2, -2);
      return (
        <strong key={key} className="font-semibold text-white">
          {renderInline(inner, `${key}-b`, onNavigateLink)}
        </strong>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      const codeText = part.slice(1, -1);
      const parsedBadge = parseStatusBadge(codeText);
      if (parsedBadge) {
        return (
          <StatusBadge
            key={key}
            label={parsedBadge.meta.label}
            className={parsedBadge.meta.className}
            tooltip={parsedBadge.tooltip}
          />
        );
      }
      return (
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-[#202634] border border-white/10 text-cyan-200 font-mono text-[0.85em]"
        >
          {codeText}
        </code>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={key} className="italic text-slate-200">
          {part.slice(1, -1)}
        </em>
      );
    }

    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let current = '';
  let escaped = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  return /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?$/.test(trimmed);
}

interface MarkdownDocViewProps {
  doc: HelpDoc;
  checkedMap: Record<string, boolean>;
  onToggleCheck: (checkKey: string, initialChecked: boolean) => void;
  onNavigateLink: (href: string) => void;
}

const MarkdownDocView: React.FC<MarkdownDocViewProps> = ({
  doc,
  checkedMap,
  onToggleCheck,
  onNavigateLink,
}) => {
  const elements = useMemo(() => {
    const lines = doc.content.split(/\r?\n/);
    const out: React.ReactNode[] = [];
    const usedIds = new Map<string, number>();

    const nextHeadingId = (text: string) => {
      const baseId = slugify(text) || 'section';
      const seen = usedIds.get(baseId) ?? 0;
      usedIds.set(baseId, seen + 1);
      return seen === 0 ? baseId : `${baseId}-${seen}`;
    };

    let i = 0;
    let blockKey = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Fenced code block
      if (trimmed.startsWith('```')) {
        const lang = trimmed.slice(3).trim();
        const codeLines: string[] = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        out.push(
          <div key={`code-${blockKey++}`} className="my-4 rounded-xl border border-white/10 bg-[#0b0d12] overflow-hidden">
            {lang && (
              <div className="px-3 py-1.5 bg-[#161a24] border-b border-white/10 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {lang}
              </div>
            )}
            <pre className="p-3.5 overflow-x-auto text-xs leading-relaxed text-sky-100/90 font-mono">
              <code>{codeLines.join('\n')}</code>
            </pre>
          </div>
        );
        continue;
      }

      // Horizontal rule
      if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
        out.push(<hr key={`hr-${blockKey++}`} className="my-6 border-white/10" />);
        i += 1;
        continue;
      }

      // Headings
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const rawText = headingMatch[2];
        const cleanText = stripInlineMarkdown(rawText);
        if (level === 1) {
          out.push(
            <h1
              key={`h1-${blockKey++}`}
              className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-4 pb-3 border-b border-white/10"
            >
              {renderInline(rawText, `h1i-${blockKey}`, onNavigateLink)}
            </h1>
          );
        } else if (level === 2) {
          const id = nextHeadingId(cleanText);
          out.push(
            <h2
              key={`h2-${blockKey++}`}
              id={`help-sec-${id}`}
              className="text-lg sm:text-xl font-bold text-amber-300 mt-8 mb-3 scroll-mt-4 flex items-center gap-2"
            >
              <span>{renderInline(rawText, `h2i-${blockKey}`, onNavigateLink)}</span>
            </h2>
          );
        } else if (level === 3) {
          const id = nextHeadingId(cleanText);
          out.push(
            <h3
              key={`h3-${blockKey++}`}
              id={`help-sec-${id}`}
              className="text-base font-semibold text-sky-300 mt-6 mb-2.5 scroll-mt-4"
            >
              {renderInline(rawText, `h3i-${blockKey}`, onNavigateLink)}
            </h3>
          );
        } else {
          out.push(
            <h4
              key={`h4-${blockKey++}`}
              className="text-sm font-semibold text-slate-100 mt-4 mb-2"
            >
              {renderInline(rawText, `h4i-${blockKey}`, onNavigateLink)}
            </h4>
          );
        }
        i += 1;
        continue;
      }

      // Table
      if (
        trimmed.includes('|') &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      ) {
        const headerCells = splitTableRow(line);
        const alignCells = splitTableRow(lines[i + 1]).map((c) => {
          const left = c.startsWith(':');
          const right = c.endsWith(':');
          if (left && right) return 'text-center';
          if (right) return 'text-right';
          return 'text-left';
        });
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        const curKey = blockKey++;
        out.push(
          <div key={`tbl-${curKey}`} className="my-4 rounded-xl border border-white/10 overflow-x-auto bg-[#141821]">
            <table className="w-full text-xs sm:text-sm border-collapse min-w-[520px]">
              <thead>
                <tr className="bg-[#1b202c] border-b border-white/10">
                  {headerCells.map((cell, ci) => (
                    <th
                      key={`th-${curKey}-${ci}`}
                      className={`px-3 py-2.5 font-semibold text-slate-200 align-top ${alignCells[ci] || 'text-left'}`}
                    >
                      {renderInline(cell, `thi-${curKey}-${ci}`, onNavigateLink)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, ri) => (
                  <tr
                    key={`tr-${curKey}-${ri}`}
                    className="border-b border-white/5 last:border-b-0 odd:bg-white/[0.015] hover:bg-white/[0.04] transition-colors"
                  >
                    {headerCells.map((_, ci) => (
                      <td
                        key={`td-${curKey}-${ri}-${ci}`}
                        className={`px-3 py-2.5 text-slate-300 align-top leading-relaxed ${alignCells[ci] || 'text-left'}`}
                      >
                        {renderInline(row[ci] ?? '', `tdi-${curKey}-${ri}-${ci}`, onNavigateLink)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        const curKey = blockKey++;
        out.push(
          <blockquote
            key={`bq-${curKey}`}
            className="my-4 pl-4 pr-3 py-3 rounded-r-xl border-l-2 border-sky-400 bg-sky-500/10 text-sm text-slate-200 leading-relaxed space-y-1.5"
          >
            {quoteLines.map((ql, qi) => (
              <p key={`bqp-${curKey}-${qi}`}>
                {renderInline(ql, `bqi-${curKey}-${qi}`, onNavigateLink)}
              </p>
            ))}
          </blockquote>
        );
        continue;
      }

      // Unordered / Checklist / Nested bullets
      if (/^[-*]\s+/.test(trimmed)) {
        const items: { indent: number; text: string; isTask: boolean; checked: boolean; lineIndex: number }[] = [];
        while (i < lines.length) {
          const cur = lines[i];
          const m = cur.match(/^(\s*)[-*]\s+(.+)$/);
          if (!m) break;
          const indent = Math.floor(m[1].length / 2);
          const body = m[2];
          const taskMatch = body.match(/^\[([ xX])\]\s+(.+)$/);
          if (taskMatch) {
            items.push({
              indent,
              text: taskMatch[2],
              isTask: true,
              checked: taskMatch[1].toLowerCase() === 'x',
              lineIndex: i,
            });
          } else {
            items.push({
              indent,
              text: body,
              isTask: false,
              checked: false,
              lineIndex: i,
            });
          }
          i += 1;
        }
        const curKey = blockKey++;
        const hasTasks = items.some((it) => it.isTask);
        out.push(
          <ul key={`ul-${curKey}`} className={`my-3 space-y-1.5 ${hasTasks ? '' : 'pl-1'}`}>
            {items.map((item, li) => {
              const checkKey = `${doc.path}::${item.lineIndex}::${stripInlineMarkdown(item.text).slice(0, 48)}`;
              const isChecked = Object.prototype.hasOwnProperty.call(checkedMap, checkKey)
                ? checkedMap[checkKey]
                : item.checked;

              if (item.isTask) {
                return (
                  <li
                    key={`li-${curKey}-${li}`}
                    style={{ marginLeft: item.indent * 18 }}
                    className="list-none"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleCheck(checkKey, item.checked)}
                      className={`w-full text-left flex items-start gap-2.5 px-3 py-2.5 rounded-xl border transition-colors ${
                        isChecked
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
                          : 'bg-[#171b25] border-white/10 hover:border-white/20 text-slate-200'
                      }`}
                    >
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <span className={`text-sm leading-relaxed ${isChecked ? 'line-through opacity-80' : ''}`}>
                        {renderInline(item.text, `task-${curKey}-${li}`, onNavigateLink)}
                      </span>
                    </button>
                  </li>
                );
              }

              return (
                <li
                  key={`li-${curKey}-${li}`}
                  style={{ marginLeft: item.indent * 18 }}
                  className="flex items-start gap-2.5 text-sm text-slate-300 leading-relaxed"
                >
                  <span className="mt-2 w-1.5 h-1.5 rounded-full bg-slate-500 shrink-0" />
                  <span>{renderInline(item.text, `uli-${curKey}-${li}`, onNavigateLink)}</span>
                </li>
              );
            })}
          </ul>
        );
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items: { num: string; text: string; subItems: string[] }[] = [];
        while (i < lines.length) {
          const cur = lines[i];
          const m = cur.match(/^\s*(\d+)\.\s+(.+)$/);
          if (m) {
            items.push({ num: m[1], text: m[2], subItems: [] });
            i += 1;
            continue;
          }
          const sub = cur.match(/^\s{2,}[-*]\s+(.+)$/);
          if (sub && items.length > 0) {
            items[items.length - 1].subItems.push(sub[1]);
            i += 1;
            continue;
          }
          break;
        }
        const curKey = blockKey++;
        out.push(
          <ol key={`ol-${curKey}`} className="my-3 space-y-2">
            {items.map((item, li) => (
              <li key={`oli-${curKey}-${li}`} className="text-sm text-slate-300 leading-relaxed">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-md bg-white/10 text-amber-200 text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 font-mono">
                    {item.num}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div>{renderInline(item.text, `olti-${curKey}-${li}`, onNavigateLink)}</div>
                    {item.subItems.length > 0 && (
                      <ul className="mt-1.5 space-y-1">
                        {item.subItems.map((s, si) => (
                          <li key={`olsi-${curKey}-${li}-${si}`} className="flex items-start gap-2 text-slate-300">
                            <span className="mt-2 w-1.5 h-1.5 rounded-full bg-slate-500 shrink-0" />
                            <span>{renderInline(s, `olst-${curKey}-${li}-${si}`, onNavigateLink)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        );
        continue;
      }

      // Paragraph (accumulate consecutive plain lines)
      const paraLines: string[] = [trimmed];
      i += 1;
      while (i < lines.length) {
        const next = lines[i].trim();
        if (
          !next ||
          next.startsWith('#') ||
          next.startsWith('```') ||
          next.startsWith('>') ||
          /^[-*]\s+/.test(next) ||
          /^\d+\.\s+/.test(next) ||
          /^---+$/.test(next)
        ) {
          break;
        }
        if (next.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
          break;
        }
        paraLines.push(next);
        i += 1;
      }
      const curKey = blockKey++;
      out.push(
        <p key={`p-${curKey}`} className="my-3 text-sm text-slate-300 leading-relaxed">
          {renderInline(paraLines.join(' '), `pi-${curKey}`, onNavigateLink)}
        </p>
      );
    }

    return out;
  }, [doc, checkedMap, onToggleCheck, onNavigateLink]);

  return <article className="max-w-4xl mx-auto px-5 sm:px-8 py-6 pb-16">{elements}</article>;
};

export const HelpPanel: React.FC<HelpPanelProps> = ({ onClose, initialDocPath }) => {
  const manualDocs = useMemo(() => buildDocsForSection(RAW_MANUAL_DOCS, 'manual'), []);
  const auditDocs = useMemo(() => buildDocsForSection(RAW_AUDIT_DOCS, 'audit'), []);
  const allDocs = useMemo(() => [...manualDocs, ...auditDocs], [manualDocs, auditDocs]);

  const manualTree = useMemo(
    () => buildTree(manualDocs, 'manual', 'Manual Pengguna', { accent: 'amber' }),
    [manualDocs]
  );
  const auditTree = useMemo(
    () =>
      auditDocs.length > 0
        ? buildTree(auditDocs, 'audit', 'Audit Developer', { badge: 'DEV', accent: 'rose' })
        : null,
    [auditDocs]
  );

  const [selectedDocPath, setSelectedDocPath] = useState<string>(() => {
    if (initialDocPath && allDocs.some((d) => d.path === initialDocPath)) return initialDocPath;
    const readmeDoc = manualDocs.find((d) => d.relPath.toLowerCase() === 'readme.md');
    return readmeDoc?.path ?? allDocs[0]?.path ?? '';
  });
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {
      'folder:manual': true,
      'folder:audit': true,
    };
    for (const d of allDocs) {
      // Keep folders expanded, and only expand headings for the initial active doc
      // so the TreeView stays compact and shows clear page boundaries.
      initial[d.path] = d.section === 'manual' && d.relPath.toLowerCase() === 'readme.md';
      let accum: string = d.section;
      for (const seg of d.folderSegments) {
        accum = `${accum}/${seg}`;
        initial[`folder:${accum}`] = true;
      }
    }
    return initial;
  });
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as Record<string, boolean>;
    } catch {
      // Ignore storage errors
    }
    return {};
  });

  const contentRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollIdRef = useRef<string | null>(null);

  const activeDoc = allDocs.find((d) => d.path === selectedDocPath) ?? allDocs[0];
  const sectionDocs = activeDoc?.section === 'audit' ? auditDocs : manualDocs;
  const activeDocIndex = activeDoc ? sectionDocs.findIndex((d) => d.path === activeDoc.path) : -1;
  const prevDoc = activeDocIndex > 0 ? sectionDocs[activeDocIndex - 1] : null;
  const nextDoc =
    activeDocIndex >= 0 && activeDocIndex < sectionDocs.length - 1
      ? sectionDocs[activeDocIndex + 1]
      : null;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    const targetId = pendingScrollIdRef.current;
    if (!targetId) return;
    pendingScrollIdRef.current = null;
    const raf = window.requestAnimationFrame(() => {
      const el = document.getElementById(`help-sec-${targetId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selectedDocPath, activeHeadingId]);

  const handleToggleCheck = (checkKey: string, initialChecked: boolean) => {
    setCheckedMap((prev) => {
      const current = Object.prototype.hasOwnProperty.call(prev, checkKey)
        ? prev[checkKey]
        : initialChecked;
      const next = { ...prev, [checkKey]: !current };
      try {
        localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const toggleExpanded = (id: string) => {
    setExpandedNodes((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  const closeSidebarOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const handleSelectDoc = (docPath: string, headingId?: string) => {
    if (headingId) {
      pendingScrollIdRef.current = headingId;
      setActiveHeadingId(headingId);
      if (docPath === selectedDocPath) {
        const el = document.getElementById(`help-sec-${headingId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      setActiveHeadingId(null);
      if (contentRef.current) {
        contentRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    setSelectedDocPath(docPath);
    setExpandedNodes((prev) => ({ ...prev, [docPath]: true }));
    closeSidebarOnMobile();
  };

  const handleNavigateLink = (href: string) => {
    if (!activeDoc) return;
    if (href.startsWith('#')) {
      const id = slugify(href.slice(1));
      handleSelectDoc(activeDoc.path, id);
      return;
    }
    const targetRel = resolveRelativeDocPath(activeDoc.relPath, href);
    if (!targetRel) return;
    const targetDoc = sectionDocs.find((d) => d.relPath.toLowerCase() === targetRel.toLowerCase());
    if (targetDoc) {
      const hashPart = href.includes('#') ? slugify(href.split('#')[1]) : undefined;
      handleSelectDoc(targetDoc.path, hashPart);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const renderTreeNode = (node: TreeNode, depth: number): React.ReactNode => {
    if (node.kind === 'folder') {
      const filteredChildren = node.children.map((child) => renderTreeNode(child, depth + 1)).filter(Boolean);
      if (normalizedQuery && filteredChildren.length === 0) return null;
      const isExpanded = normalizedQuery ? true : (expandedNodes[node.id] ?? true);
      const isRose = node.accent === 'rose';

      return (
        <div key={node.id} className="select-none">
          <button
            type="button"
            onClick={() => toggleExpanded(node.id)}
            style={{ paddingLeft: depth * 12 + 8 }}
            className={`w-full min-h-[34px] pr-2 py-1.5 rounded-lg flex items-center gap-1.5 text-left text-xs font-semibold uppercase tracking-wide hover:bg-white/5 transition-colors ${
              isRose ? 'text-rose-200' : 'text-slate-300'
            }`}
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
            {isExpanded ? (
              <FolderOpen className={`w-3.5 h-3.5 shrink-0 ${isRose ? 'text-rose-400' : 'text-amber-400'}`} />
            ) : (
              <Folder className={`w-3.5 h-3.5 shrink-0 ${isRose ? 'text-rose-400/80' : 'text-amber-400/80'}`} />
            )}
            <span className="truncate flex-1">{node.name}</span>
            {node.badge && (
              <span className="px-1.5 py-0.5 rounded border border-rose-500/40 bg-rose-500/15 text-[9px] font-bold tracking-wider text-rose-300 shrink-0">
                {node.badge}
              </span>
            )}
          </button>
          {isExpanded && <div className="space-y-0.5 mt-0.5">{filteredChildren}</div>}
        </div>
      );
    }

    const { doc } = node;
    const matchesDoc = !normalizedQuery || doc.searchText.includes(normalizedQuery);
    const matchingHeadings = normalizedQuery
      ? doc.headings.filter((h) => h.text.toLowerCase().includes(normalizedQuery))
      : doc.headings;

    if (!matchesDoc && matchingHeadings.length === 0) return null;

    const isSelected = activeDoc?.path === doc.path;
    const hasHeadings = doc.headings.length > 0;
    const isExpanded = normalizedQuery ? true : (expandedNodes[doc.path] ?? false);

    return (
      <div key={doc.path} className="select-none">
        <div
          style={{ paddingLeft: depth * 12 + 4 }}
          className={`flex items-center gap-0.5 rounded-lg pr-1.5 transition-colors ${
            isSelected
              ? 'bg-sky-500/15 border border-sky-500/35 text-sky-200'
              : 'border border-transparent text-slate-300 hover:bg-white/5'
          }`}
        >
          {hasHeadings ? (
            <button
              type="button"
              onClick={() => toggleExpanded(doc.path)}
              aria-label={isExpanded ? 'Ciutkan bagian dokumen' : 'Bentangkan bagian dokumen'}
              className="w-6 h-8 flex items-center justify-center text-slate-500 hover:text-slate-200 shrink-0"
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <span className="w-6 h-8 shrink-0" />
          )}
          <button
            type="button"
            onClick={() => handleSelectDoc(doc.path)}
            className="flex-1 min-w-0 min-h-[34px] py-1.5 flex items-center gap-1.5 text-left text-xs font-medium"
          >
            <FileText
              className={`w-3.5 h-3.5 shrink-0 ${
                isSelected ? 'text-sky-400' : 'text-slate-400'
              }`}
            />
            <span className="truncate">{doc.title}</span>
          </button>
        </div>

        {hasHeadings && isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {(matchingHeadings.length > 0 ? matchingHeadings : doc.headings).map((h) => {
              const isHeadingActive = isSelected && activeHeadingId === h.id;
              return (
                <button
                  key={`${doc.path}#${h.id}`}
                  type="button"
                  onClick={() => handleSelectDoc(doc.path, h.id)}
                  style={{ paddingLeft: depth * 12 + (h.level === 3 ? 38 : 26) }}
                  className={`w-full pr-2 py-1 rounded-md flex items-center gap-1.5 text-left text-[11px] transition-colors ${
                    isHeadingActive
                      ? 'text-amber-300 bg-amber-500/10 font-medium'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                  }`}
                >
                  <Hash className="w-3 h-3 shrink-0 opacity-60" />
                  <span className="truncate">{h.text}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Help dan Dokumentasi"
      className="fixed inset-0 z-50 bg-[#0f1116] text-slate-100 flex flex-col"
    >
      {/* Top Header */}
      <header className="h-14 shrink-0 px-3 sm:px-4 bg-[#14171f] border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label={sidebarOpen ? 'Sembunyikan sidebar' : 'Tampilkan sidebar'}
            title={sidebarOpen ? 'Sembunyikan sidebar' : 'Tampilkan sidebar'}
            className="min-w-[38px] min-h-[38px] rounded-lg bg-[#1f2430] hover:bg-[#282e3d] border border-white/10 text-slate-200 flex items-center justify-center shrink-0 transition-colors"
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-sm font-semibold text-white shrink-0">Help</span>
            {activeDoc && (
              <>
                <span className="text-slate-600 hidden sm:inline">/</span>
                <span className="text-xs text-slate-400 truncate hidden sm:inline">
                  {activeDoc.title}
                </span>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup Help"
          className="min-h-[38px] px-3 rounded-lg bg-[#1f2430] hover:bg-[#2a3040] border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <X className="w-4 h-4" />
          <span className="hidden sm:inline">Tutup</span>
        </button>
      </header>

      {/* Main Split Area */}
      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        {/* Mobile Backdrop */}
        {sidebarOpen && (
          <button
            type="button"
            aria-label="Tutup daftar isi"
            onClick={() => setSidebarOpen(false)}
            className="md:hidden fixed inset-x-0 top-14 bottom-0 z-10 bg-black/60 backdrop-blur-[1px]"
          />
        )}

        {/* Collapsible TreeView Sidebar */}
        <aside
          aria-label="Navigasi Dokumentasi"
          className={`shrink-0 bg-[#12151d] border-r border-white/10 flex flex-col transition-all duration-200 ease-out overflow-hidden ${
            sidebarOpen
              ? 'w-[280px] sm:w-[300px] md:w-72 translate-x-0 fixed md:static top-14 bottom-0 left-0 z-20 md:z-auto shadow-2xl md:shadow-none'
              : 'w-0 -translate-x-full md:translate-x-0 border-r-0 pointer-events-none'
          }`}
        >
          <div className="p-2.5 border-b border-white/10 shrink-0">
            <label className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari dokumen / tombol..."
                className="w-full h-9 pl-8 pr-7 rounded-lg bg-[#1a1f2b] border border-white/10 focus:border-sky-500/60 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Bersihkan pencarian"
                  className="absolute right-1.5 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </label>
          </div>

          <nav className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
            {(() => {
              const manualNode = renderTreeNode(manualTree, 0);
              const auditNode = auditTree ? renderTreeNode(auditTree, 0) : null;
              if (!manualNode && !auditNode) {
                return (
                  <div className="px-3 py-6 text-center text-xs text-slate-500">
                    Tidak ada dokumen yang cocok.
                  </div>
                );
              }
              return (
                <>
                  {manualNode}
                  {auditNode && (
                    <div className="pt-2 border-t border-white/10">
                      {auditNode}
                    </div>
                  )}
                </>
              );
            })()}
          </nav>

          <div className="px-3 py-2 border-t border-white/5 text-[10px] text-slate-500 shrink-0 flex items-center justify-between">
            <span>
              {manualDocs.length} manual{auditDocs.length > 0 ? ` · ${auditDocs.length} audit` : ''}
            </span>
            <span className="font-mono">/docs</span>
          </div>
        </aside>

        {/* Document Content */}
        <div
          ref={contentRef}
          className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-[#0f1116]"
        >
          {activeDoc ? (
            <>
              <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-4 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <div className="flex items-center gap-2 min-w-0">
                  <Folder className={`w-3 h-3 shrink-0 ${activeDoc.section === 'audit' ? 'text-rose-400/80' : 'text-slate-600'}`} />
                  <span className="font-mono truncate">{activeDoc.path}</span>
                  {activeDoc.section === 'audit' && (
                    <span className="shrink-0 px-1.5 py-0.5 rounded border border-rose-500/40 bg-rose-500/15 text-[9px] font-bold tracking-wider text-rose-300">
                      DEV AUDIT
                    </span>
                  )}
                </div>
                <span className="shrink-0 font-mono text-[10px] px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-400">
                  Halaman {activeDocIndex + 1} / {sectionDocs.length}
                </span>
              </div>

              <MarkdownDocView
                doc={activeDoc}
                checkedMap={checkedMap}
                onToggleCheck={handleToggleCheck}
                onNavigateLink={handleNavigateLink}
              />

              <div className="max-w-4xl mx-auto px-5 sm:px-8 pb-12 pt-4 border-t border-white/10 space-y-3">
                <div className="text-center text-[11px] text-slate-500">
                  Selesai membaca halaman ini ({activeDocIndex + 1} dari {sectionDocs.length})
                </div>
                {(prevDoc || nextDoc) && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                    {prevDoc ? (
                      <button
                        type="button"
                        onClick={() => handleSelectDoc(prevDoc.path)}
                        className="flex-1 px-4 py-3 rounded-xl bg-[#161a23] hover:bg-[#1d222e] border border-white/10 flex items-center gap-3 text-left transition-colors"
                      >
                        <ArrowLeft className="w-4 h-4 text-slate-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Sebelumnya
                          </div>
                          <div className="text-xs font-semibold text-slate-200 truncate">
                            {prevDoc.title}
                          </div>
                        </div>
                      </button>
                    ) : (
                      <div className="flex-1 hidden sm:block" />
                    )}

                    {nextDoc ? (
                      <button
                        type="button"
                        onClick={() => handleSelectDoc(nextDoc.path)}
                        className="flex-1 px-4 py-3 rounded-xl bg-[#161a23] hover:bg-[#1d222e] border border-white/10 flex items-center justify-end gap-3 text-right transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Berikutnya
                          </div>
                          <div className="text-xs font-semibold text-slate-200 truncate">
                            {nextDoc.title}
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    ) : (
                      <div className="flex-1 hidden sm:block" />
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="h-full flex items-center justify-center p-8 text-center text-sm text-slate-400">
              Belum ada file dokumentasi di folder <code className="mx-1 text-cyan-300">/docs</code>.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
