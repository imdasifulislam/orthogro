import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  CheckSquare,
  ChevronUp,
  List,
  ListOrdered,
  Redo2,
  TextSelect,
  Undo2,
} from 'lucide-react';
import { ContainerBottomScrollGlow } from './BottomScrollGlow';

export type NoteBlockType = 'text' | 'bullet' | 'number' | 'checkbox';

export interface NoteBlock {
  id: string;
  type: NoteBlockType;
  text: string;
  checked?: boolean;
}

export interface NoteBlockEditorHandle {
  focusStart: () => void;
}

interface EditorSelection {
  startBlock: number;
  startOffset: number;
  endBlock: number;
  endOffset: number;
}

interface HistoryEntry {
  blocks: NoteBlock[];
  selection: EditorSelection;
}

const MAX_HISTORY = 60;
const TYPING_COALESCE_MS = 600;
const SVG_NS = 'http://www.w3.org/2000/svg';

let blockIdCounter = 0;
function nextBlockId(): string {
  blockIdCounter += 1;
  return `nb_${blockIdCounter}`;
}

export function createNoteBlock(
  type: NoteBlockType = 'text',
  text = '',
  checked = false
): NoteBlock {
  return {
    id: nextBlockId(),
    type,
    text,
    ...(type === 'checkbox' ? { checked } : {}),
  };
}

function cloneBlocks(blocks: NoteBlock[]): NoteBlock[] {
  return blocks.map((b) => ({ ...b }));
}

export function parseLineToNoteBlock(rawLine: string): NoteBlock {
  // Checkbox formats: [ ] item, [x] item, - [ ] item, - [x] item, ☐ item, ☑ item
  const checkboxMatch = rawLine.match(/^\s*(?:[-*•]\s+)?\[([ xX✓✔])\]\s?(.*)$/);
  if (checkboxMatch) {
    const isChecked = checkboxMatch[1] !== ' ';
    return createNoteBlock('checkbox', checkboxMatch[2] ?? '', isChecked);
  }
  const unicodeBoxMatch = rawLine.match(/^\s*([☐☑✅])\s?(.*)$/);
  if (unicodeBoxMatch) {
    const isChecked = unicodeBoxMatch[1] !== '☐';
    return createNoteBlock('checkbox', unicodeBoxMatch[2] ?? '', isChecked);
  }

  // Bullet formats: - item, * item, • item
  const bulletMatch = rawLine.match(/^\s*[-*•]\s+(.*)$/);
  if (bulletMatch) {
    return createNoteBlock('bullet', bulletMatch[1] ?? '');
  }
  if (/^\s*[-*•]$/.test(rawLine)) {
    return createNoteBlock('bullet', '');
  }

  // Numbered formats: 1. item, 2) item
  const numberMatch = rawLine.match(/^\s*\d+[.)]\s+(.*)$/);
  if (numberMatch) {
    return createNoteBlock('number', numberMatch[1] ?? '');
  }

  return createNoteBlock('text', rawLine);
}

export function parseNoteContent(content: string): NoteBlock[] {
  if (!content) return [createNoteBlock('text', '')];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  if (lines.length === 0) return [createNoteBlock('text', '')];
  return lines.map(parseLineToNoteBlock);
}

export function computeBlockNumbers(blocks: NoteBlock[]): Array<number | null> {
  let run = 0;
  return blocks.map((b) => {
    if (b.type === 'number') {
      run += 1;
      return run;
    }
    run = 0;
    return null;
  });
}

export function serializeNoteBlocks(blocks: NoteBlock[]): string {
  const nums = computeBlockNumbers(blocks);
  return blocks
    .map((b, i) => {
      if (b.type === 'checkbox') {
        return `[${b.checked ? 'x' : ' '}] ${b.text}`;
      }
      if (b.type === 'bullet') {
        return `- ${b.text}`;
      }
      if (b.type === 'number') {
        return `${nums[i] ?? 1}. ${b.text}`;
      }
      return b.text;
    })
    .join('\n');
}

export function formatNoteBlocksForShare(content: string): string {
  const blocks = parseNoteContent(content);
  const nums = computeBlockNumbers(blocks);
  return blocks
    .map((b, i) => {
      if (b.type === 'checkbox') {
        return `${b.checked ? '☑' : '☐'} ${b.text}`;
      }
      if (b.type === 'bullet') {
        return `• ${b.text}`;
      }
      if (b.type === 'number') {
        return `${nums[i] ?? 1}. ${b.text}`;
      }
      return b.text;
    })
    .join('\n')
    .trim();
}

export function hasVisibleNoteText(content: string): boolean {
  const blocks = parseNoteContent(content);
  return blocks.some((b) => b.text.trim() !== '');
}

/** Compact formatted preview for saved note cards in the Notepad grid */
export const NotePreviewBlocks: React.FC<{
  content: string;
  emptyLabel: string;
}> = ({ content, emptyLabel }) => {
  const blocks = useMemo(() => parseNoteContent(content), [content]);
  const nums = useMemo(() => computeBlockNumbers(blocks), [blocks]);

  const nonEmptyExists = blocks.some(
    (b) => b.text.trim() !== '' || b.type !== 'text'
  );

  if (!content.trim() || !nonEmptyExists) {
    return (
      <p className="mt-1.5 text-xs leading-relaxed text-slate-400 dark:text-slate-500">
        {emptyLabel}
      </p>
    );
  }

  const visibleEntries = blocks
    .map((block, idx) => ({ block, num: nums[idx] }))
    .filter(({ block }) => block.text.trim() !== '' || block.type !== 'text');

  const previewSlice = visibleEntries.slice(0, 5);
  const extraCount = visibleEntries.length - previewSlice.length;

  return (
    <div className="mt-2 space-y-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
      {previewSlice.map(({ block, num }) => {
        if (block.type === 'checkbox') {
          return (
            <div key={block.id} className="flex items-start gap-1.5">
              <span
                aria-hidden="true"
                className={`mt-[3px] flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border ${
                  block.checked
                    ? 'border-[#16845B] bg-[#16845B] text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950'
                    : 'border-slate-300 bg-transparent dark:border-slate-600'
                }`}
              >
                {block.checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </span>
              <span
                className={`min-w-0 flex-1 truncate ${
                  block.checked
                    ? 'text-slate-400 line-through dark:text-slate-500'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {block.text || '—'}
              </span>
            </div>
          );
        }

        if (block.type === 'bullet') {
          return (
            <div key={block.id} className="flex items-start gap-1.5">
              <span
                aria-hidden="true"
                className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#16845B] dark:bg-emerald-400"
              />
              <span className="min-w-0 flex-1 truncate">{block.text || '—'}</span>
            </div>
          );
        }

        if (block.type === 'number') {
          return (
            <div key={block.id} className="flex items-start gap-1.5">
              <span className="shrink-0 font-mono-num text-[11px] font-bold tabular-nums text-[#16845B] dark:text-emerald-400">
                {num}.
              </span>
              <span className="min-w-0 flex-1 truncate">{block.text || '—'}</span>
            </div>
          );
        }

        return (
          <p
            key={block.id}
            className="line-clamp-2 text-slate-500 dark:text-slate-400"
          >
            {block.text}
          </p>
        );
      })}
      {extraCount > 0 && (
        <p className="pt-0.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
          +{extraCount} ...
        </p>
      )}
    </div>
  );
};

/* ---------- Unified contentEditable DOM helpers (XSS-safe, zero innerHTML) ---------- */

const ROW_BASE_CLS = 'flex items-start gap-2 py-0.5';
const ROW_FORMATTED_CLS = 'flex items-start gap-2 py-0.5 pl-0.5';
const TEXT_NORMAL_CLS =
  'block min-h-[24px] min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#102A43] dark:text-slate-100';
const TEXT_CHECKED_CLS =
  'block min-h-[24px] min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-400 line-through dark:text-slate-500';
const BULLET_PREFIX_CLS =
  'mt-[9px] ml-1.5 flex h-1.5 w-1.5 shrink-0 select-none rounded-full bg-[#16845B] dark:bg-emerald-400';
const NUMBER_PREFIX_CLS =
  'mt-[1px] min-w-[20px] shrink-0 select-none text-right font-mono-num text-xs font-bold leading-relaxed tabular-nums text-[#16845B] dark:text-emerald-400';
const CHECKBOX_WRAP_CLS =
  '-ml-1 mt-[1px] flex h-6 w-6 shrink-0 select-none cursor-pointer items-center justify-center rounded-md';
const CHECKBOX_WRAP_READONLY_CLS =
  '-ml-1 mt-[1px] flex h-6 w-6 shrink-0 select-none items-center justify-center rounded-md opacity-80';
const CHECKBOX_BOX_ON_CLS =
  'flex h-[18px] w-[18px] items-center justify-center rounded-md border border-[#16845B] bg-[#16845B] text-white transition-colors dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950';
const CHECKBOX_BOX_OFF_CLS =
  'flex h-[18px] w-[18px] items-center justify-center rounded-md border border-slate-300 bg-transparent transition-colors hover:border-[#16845B] dark:border-slate-600 dark:hover:border-emerald-400';

function createCheckSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '3');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'h-3 w-3 pointer-events-none');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M20 6 9 17l-5-5');
  svg.appendChild(path);
  return svg;
}

function buildRowElement(
  block: NoteBlock,
  numLabel: number | null,
  readOnly: boolean,
  toggleCheckAria: string
): HTMLDivElement {
  const row = document.createElement('div');
  row.dataset.blockRow = '1';
  row.dataset.blockId = block.id;
  row.dataset.blockType = block.type;
  row.dataset.checked = block.type === 'checkbox' && block.checked ? '1' : '0';
  row.className = block.type === 'text' ? ROW_BASE_CLS : ROW_FORMATTED_CLS;

  if (block.type === 'bullet') {
    const prefix = document.createElement('span');
    prefix.dataset.role = 'prefix';
    prefix.contentEditable = 'false';
    prefix.setAttribute('aria-hidden', 'true');
    prefix.className = BULLET_PREFIX_CLS;
    row.appendChild(prefix);
  } else if (block.type === 'number') {
    const prefix = document.createElement('span');
    prefix.dataset.role = 'prefix';
    prefix.contentEditable = 'false';
    prefix.className = NUMBER_PREFIX_CLS;
    prefix.textContent = `${numLabel ?? 1}.`;
    row.appendChild(prefix);
  } else if (block.type === 'checkbox') {
    const isChecked = Boolean(block.checked);
    const prefix = document.createElement('span');
    prefix.dataset.role = 'prefix';
    prefix.dataset.checkboxToggle = '1';
    prefix.contentEditable = 'false';
    prefix.setAttribute('role', 'checkbox');
    prefix.setAttribute('aria-checked', isChecked ? 'true' : 'false');
    prefix.setAttribute('aria-label', toggleCheckAria);
    prefix.className = readOnly ? CHECKBOX_WRAP_READONLY_CLS : CHECKBOX_WRAP_CLS;

    const box = document.createElement('span');
    box.className = isChecked ? CHECKBOX_BOX_ON_CLS : CHECKBOX_BOX_OFF_CLS;
    if (isChecked) {
      box.appendChild(createCheckSvg());
    }
    prefix.appendChild(box);
    row.appendChild(prefix);
  }

  const textSpan = document.createElement('span');
  textSpan.dataset.role = 'text';
  textSpan.className =
    block.type === 'checkbox' && block.checked ? TEXT_CHECKED_CLS : TEXT_NORMAL_CLS;

  if (block.text.length > 0) {
    textSpan.appendChild(document.createTextNode(block.text));
  } else {
    const br = document.createElement('br');
    br.dataset.emptyBr = '1';
    textSpan.appendChild(br);
  }
  row.appendChild(textSpan);
  return row;
}

function renderBlocksToDOM(
  editorEl: HTMLDivElement,
  blocks: NoteBlock[],
  readOnly: boolean,
  toggleCheckAria: string
): void {
  const safeBlocks = blocks.length > 0 ? blocks : [createNoteBlock('text', '')];
  const nums = computeBlockNumbers(safeBlocks);
  const frag = document.createDocumentFragment();
  safeBlocks.forEach((block, i) => {
    frag.appendChild(buildRowElement(block, nums[i], readOnly, toggleCheckAria));
  });
  editorEl.replaceChildren(frag);
}

function getRowElements(editorEl: HTMLDivElement): HTMLDivElement[] {
  return Array.from(editorEl.children).filter(
    (el): el is HTMLDivElement =>
      el instanceof HTMLDivElement && el.dataset.blockRow === '1'
  );
}

function readNodePlainText(root: Node): string {
  // Collect text while preserving intentional internal newlines if browser inserted <br> between text
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push((node.textContent ?? '').replace(/\u00A0/g, ' '));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.dataset.role === 'prefix') return;
    if (el.tagName === 'BR') {
      if (el.dataset.emptyBr === '1') return;
      parts.push('\n');
      return;
    }
    const isBlockTag = el.tagName === 'DIV' || el.tagName === 'P';
    if (isBlockTag && parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
      parts.push('\n');
    }
    el.childNodes.forEach(walk);
  };
  root.childNodes.forEach(walk);
  return parts.join('').replace(/\n+$/, '');
}

function extractBlocksFromDOM(editorEl: HTMLDivElement): {
  blocks: NoteBlock[];
  needsNormalize: boolean;
} {
  const blocks: NoteBlock[] = [];
  let needsNormalize = false;

  const children = Array.from(editorEl.childNodes);
  if (children.length === 0) {
    return { blocks: [createNoteBlock('text', '')], needsNormalize: true };
  }

  for (const child of children) {
    if (child instanceof HTMLDivElement && child.dataset.blockRow === '1') {
      const rawType = child.dataset.blockType;
      const type: NoteBlockType =
        rawType === 'bullet' || rawType === 'number' || rawType === 'checkbox'
          ? rawType
          : 'text';
      const checked = type === 'checkbox' ? child.dataset.checked === '1' : undefined;
      const id = child.dataset.blockId || nextBlockId();
      const textSpan = child.querySelector(':scope > [data-role="text"]');

      if (!textSpan) {
        needsNormalize = true;
      }

      const rawText = readNodePlainText(textSpan ?? child);
      if (rawText.includes('\n')) {
        needsNormalize = true;
        const lines = rawText.split('\n');
        lines.forEach((line, idx) => {
          blocks.push({
            id: idx === 0 ? id : nextBlockId(),
            type,
            text: line,
            ...(type === 'checkbox' ? { checked: idx === 0 ? checked : false } : {}),
          });
        });
      } else {
        // Also detect if textSpan lost its <br> when empty or kept stale emptyBr with text
        if (textSpan) {
          const hasEmptyBr = Boolean(textSpan.querySelector('[data-empty-br="1"]'));
          if (rawText.length > 0 && hasEmptyBr) {
            textSpan.querySelectorAll('[data-empty-br="1"]').forEach((br) => br.remove());
          } else if (rawText.length === 0 && !hasEmptyBr && textSpan.childNodes.length === 0) {
            const br = document.createElement('br');
            br.dataset.emptyBr = '1';
            textSpan.appendChild(br);
          }
        }
        blocks.push({
          id,
          type,
          text: rawText,
          ...(type === 'checkbox' ? { checked } : {}),
        });
      }
    } else {
      needsNormalize = true;
      const fallbackText =
        child.nodeType === Node.TEXT_NODE
          ? (child.textContent ?? '').replace(/\u00A0/g, ' ')
          : readNodePlainText(child);
      if (fallbackText.includes('\n')) {
        fallbackText.split('\n').forEach((line) => {
          blocks.push(createNoteBlock('text', line));
        });
      } else if (
        fallbackText.length > 0 ||
        (child instanceof HTMLElement && (child.tagName === 'DIV' || child.tagName === 'P'))
      ) {
        blocks.push(createNoteBlock('text', fallbackText));
      }
    }
  }

  if (blocks.length === 0) {
    return { blocks: [createNoteBlock('text', '')], needsNormalize: true };
  }

  return { blocks, needsNormalize };
}

function getEditorSelection(editorEl: HTMLDivElement): EditorSelection | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (
    !editorEl.contains(range.startContainer) ||
    !editorEl.contains(range.endContainer)
  ) {
    return null;
  }

  const rows = getRowElements(editorEl);
  if (rows.length === 0) {
    return { startBlock: 0, startOffset: 0, endBlock: 0, endOffset: 0 };
  }

  const resolvePoint = (
    container: Node,
    offset: number
  ): { blockIdx: number; offset: number } => {
    if (container === editorEl) {
      if (offset <= 0) return { blockIdx: 0, offset: 0 };
      if (offset >= rows.length) {
        const lastRow = rows[rows.length - 1];
        const lastTextEl = lastRow.querySelector(':scope > [data-role="text"]');
        return {
          blockIdx: rows.length - 1,
          offset: readNodePlainText(lastTextEl ?? lastRow).length,
        };
      }
      return { blockIdx: offset, offset: 0 };
    }

    let node: Node | null = container;
    let row: HTMLDivElement | null = null;
    while (node && node !== editorEl) {
      if (node instanceof HTMLDivElement && node.dataset.blockRow === '1') {
        row = node;
        break;
      }
      node = node.parentNode;
    }

    if (!row) return { blockIdx: 0, offset: 0 };
    const blockIdx = rows.indexOf(row);
    if (blockIdx === -1) return { blockIdx: 0, offset: 0 };

    const textEl = row.querySelector(':scope > [data-role="text"]');
    if (!textEl) return { blockIdx, offset: 0 };

    if (!textEl.contains(container)) {
      if (container === row) {
        const textChildIdx = Array.from(row.childNodes).indexOf(textEl);
        if (offset <= textChildIdx) return { blockIdx, offset: 0 };
        return { blockIdx, offset: readNodePlainText(textEl).length };
      }
      // Inside prefix span
      return { blockIdx, offset: 0 };
    }

    try {
      const pre = document.createRange();
      pre.selectNodeContents(textEl);
      pre.setEnd(container, offset);
      return {
        blockIdx,
        offset: pre.toString().replace(/\u00A0/g, ' ').length,
      };
    } catch {
      return { blockIdx, offset: 0 };
    }
  };

  const start = resolvePoint(range.startContainer, range.startOffset);
  const end = resolvePoint(range.endContainer, range.endOffset);

  if (
    start.blockIdx > end.blockIdx ||
    (start.blockIdx === end.blockIdx && start.offset > end.offset)
  ) {
    return {
      startBlock: end.blockIdx,
      startOffset: end.offset,
      endBlock: start.blockIdx,
      endOffset: start.offset,
    };
  }

  return {
    startBlock: start.blockIdx,
    startOffset: start.offset,
    endBlock: end.blockIdx,
    endOffset: end.offset,
  };
}

function findDomPoint(
  textEl: Element,
  charOffset: number
): { node: Node; offset: number } {
  let remaining = Math.max(0, charOffset);
  const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
  let lastTextNode: Text | null = null;

  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    lastTextNode = textNode;
    const len = textNode.length;
    if (remaining <= len) {
      return { node: textNode, offset: remaining };
    }
    remaining -= len;
    current = walker.nextNode();
  }

  if (lastTextNode) {
    return { node: lastTextNode, offset: lastTextNode.length };
  }
  return { node: textEl, offset: 0 };
}

function restoreEditorSelection(
  editorEl: HTMLDivElement,
  selState: EditorSelection
): void {
  const rows = getRowElements(editorEl);
  if (rows.length === 0) return;

  const sBlock = Math.max(0, Math.min(selState.startBlock, rows.length - 1));
  const eBlock = Math.max(sBlock, Math.min(selState.endBlock, rows.length - 1));

  const startTextEl = rows[sBlock].querySelector(':scope > [data-role="text"]') ?? rows[sBlock];
  const endTextEl = rows[eBlock].querySelector(':scope > [data-role="text"]') ?? rows[eBlock];

  const startPt = findDomPoint(startTextEl, selState.startOffset);
  const endPt = findDomPoint(endTextEl, selState.endOffset);

  const selection = window.getSelection();
  if (!selection) return;
  try {
    const range = document.createRange();
    range.setStart(startPt.node, startPt.offset);
    range.setEnd(endPt.node, endPt.offset);
    selection.removeAllRanges();
    selection.addRange(range);
  } catch {
    // ignore DOM range edge errors
  }
}

/* ---------- Main Editor Component ---------- */

interface NoteBlockEditorProps {
  value: string;
  onChange: (serialized: string) => void;
  placeholder: string;
  readOnly?: boolean;
  maxLength?: number;
  labels: {
    bullet: string;
    numbered: string;
    checkbox: string;
    listOptions: string;
    selectAll: string;
    linesSelected: string;
    undo: string;
    redo: string;
    toggleCheckAria: string;
  };
}

export const NoteBlockEditor = forwardRef<NoteBlockEditorHandle, NoteBlockEditorProps>(
  ({ value, onChange, placeholder, readOnly = false, maxLength = 20000, labels }, ref) => {
    const initialBlocks = useMemo(() => parseNoteContent(value), []); // eslint-disable-line react-hooks/exhaustive-deps
    const blocksRef = useRef<NoteBlock[]>(initialBlocks);
    const editorRef = useRef<HTMLDivElement | null>(null);
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);
    const listMenuContainerRef = useRef<HTMLDivElement | null>(null);
    const isComposingRef = useRef(false);
    const lastEmittedRef = useRef<string>(value);

    const lastSelectionRef = useRef<EditorSelection>({
      startBlock: 0,
      startOffset: 0,
      endBlock: 0,
      endOffset: 0,
    });
    const menuOpenSelectionRef = useRef<EditorSelection | null>(null);

    const [selectionRange, setSelectionRange] = useState<EditorSelection>({
      startBlock: 0,
      startOffset: 0,
      endBlock: 0,
      endOffset: 0,
    });
    const [isEmptyCanvas, setIsEmptyCanvas] = useState<boolean>(
      () => initialBlocks.length === 1 && initialBlocks[0].type === 'text' && initialBlocks[0].text === ''
    );
    const [checkboxStats, setCheckboxStats] = useState<{ total: number; done: number }>(() => {
      let total = 0;
      let done = 0;
      for (const b of initialBlocks) {
        if (b.type === 'checkbox') {
          total += 1;
          if (b.checked) done += 1;
        }
      }
      return { total, done };
    });
    const [activeTypesSummary, setActiveTypesSummary] = useState<{
      allBullet: boolean;
      allNumber: boolean;
      allCheckbox: boolean;
      primaryType: NoteBlockType;
      selectedLineCount: number;
    }>({
      allBullet: false,
      allNumber: false,
      allCheckbox: false,
      primaryType: 'text',
      selectedLineCount: 1,
    });
    const [isListMenuOpen, setIsListMenuOpen] = useState(false);

    // Undo / Redo history stack
    const historyRef = useRef<HistoryEntry[]>([
      {
        blocks: cloneBlocks(initialBlocks),
        selection: { startBlock: 0, startOffset: 0, endBlock: 0, endOffset: 0 },
      },
    ]);
    const historyIdxRef = useRef<number>(0);
    const lastTypingRef = useRef<{ time: number; blockIdx: number } | null>(null);
    const [historyMeta, setHistoryMeta] = useState<{ canUndo: boolean; canRedo: boolean }>({
      canUndo: false,
      canRedo: false,
    });

    const syncHistoryMeta = useCallback(() => {
      setHistoryMeta({
        canUndo: historyIdxRef.current > 0,
        canRedo: historyIdxRef.current < historyRef.current.length - 1,
      });
    }, []);

    const syncDerivedUi = useCallback((blocks: NoteBlock[], sel: EditorSelection) => {
      const onlyEmpty =
        blocks.length === 1 && blocks[0].type === 'text' && blocks[0].text === '';
      setIsEmptyCanvas(onlyEmpty);

      let total = 0;
      let done = 0;
      for (const b of blocks) {
        if (b.type === 'checkbox') {
          total += 1;
          if (b.checked) done += 1;
        }
      }
      setCheckboxStats({ total, done });

      const sIdx = Math.max(0, Math.min(sel.startBlock, blocks.length - 1));
      const eIdx = Math.max(sIdx, Math.min(sel.endBlock, blocks.length - 1));
      const slice = blocks.slice(sIdx, eIdx + 1);
      const allBullet = slice.length > 0 && slice.every((b) => b.type === 'bullet');
      const allNumber = slice.length > 0 && slice.every((b) => b.type === 'number');
      const allCheckbox = slice.length > 0 && slice.every((b) => b.type === 'checkbox');
      const primaryType: NoteBlockType = allCheckbox
        ? 'checkbox'
        : allNumber
        ? 'number'
        : allBullet
        ? 'bullet'
        : slice[0]?.type ?? 'text';

      setActiveTypesSummary({
        allBullet,
        allNumber,
        allCheckbox,
        primaryType,
        selectedLineCount: slice.length,
      });
    }, []);

    // Initial DOM render on mount
    useEffect(() => {
      const el = editorRef.current;
      if (!el) return;
      renderBlocksToDOM(el, blocksRef.current, readOnly, labels.toggleCheckAria);
      syncDerivedUi(blocksRef.current, lastSelectionRef.current);
    }, [readOnly, labels.toggleCheckAria, syncDerivedUi]);

    // Sync when parent swaps note (opening a different saved note or new note)
    useEffect(() => {
      if (value !== lastEmittedRef.current) {
        const parsed = parseNoteContent(value);
        lastEmittedRef.current = value;
        blocksRef.current = parsed;
        const resetSel: EditorSelection = {
          startBlock: 0,
          startOffset: 0,
          endBlock: 0,
          endOffset: 0,
        };
        lastSelectionRef.current = resetSel;
        setSelectionRange(resetSel);
        setIsListMenuOpen(false);
        historyRef.current = [{ blocks: cloneBlocks(parsed), selection: resetSel }];
        historyIdxRef.current = 0;
        lastTypingRef.current = null;
        syncHistoryMeta();
        if (editorRef.current) {
          renderBlocksToDOM(editorRef.current, parsed, readOnly, labels.toggleCheckAria);
        }
        syncDerivedUi(parsed, resetSel);
      }
    }, [value, readOnly, labels.toggleCheckAria, syncHistoryMeta, syncDerivedUi]);

    // Track live selection inside editor (crucial for mobile multi-line formatting)
    useEffect(() => {
      const handleSelectionChange = () => {
        const el = editorRef.current;
        if (!el) return;
        const sel = getEditorSelection(el);
        if (!sel) return;
        lastSelectionRef.current = sel;
        setSelectionRange(sel);
        syncDerivedUi(blocksRef.current, sel);
      };
      document.addEventListener('selectionchange', handleSelectionChange);
      return () => document.removeEventListener('selectionchange', handleSelectionChange);
    }, [syncDerivedUi]);

    // Close list format menu on outside click/tap
    useEffect(() => {
      if (!isListMenuOpen) return;
      const handlePointerDown = (e: PointerEvent) => {
        if (
          listMenuContainerRef.current &&
          !listMenuContainerRef.current.contains(e.target as Node)
        ) {
          setIsListMenuOpen(false);
        }
      };
      document.addEventListener('pointerdown', handlePointerDown);
      return () => document.removeEventListener('pointerdown', handlePointerDown);
    }, [isListMenuOpen]);

    useImperativeHandle(ref, () => ({
      focusStart: () => {
        const el = editorRef.current;
        if (!el) return;
        el.focus();
        const firstLen = blocksRef.current[0]?.text.length ?? 0;
        const targetSel: EditorSelection = {
          startBlock: 0,
          startOffset: firstLen,
          endBlock: 0,
          endOffset: firstLen,
        };
        lastSelectionRef.current = targetSel;
        setSelectionRange(targetSel);
        restoreEditorSelection(el, targetSel);
        syncDerivedUi(blocksRef.current, targetSel);
      },
    }));

    const commitBlocks = useCallback(
      (
        next: NoteBlock[],
        nextSel: EditorSelection,
        options?: {
          rerenderDOM?: boolean;
          restoreFocus?: boolean;
          coalesceTypingBlock?: number;
        }
      ) => {
        const safeNext = next.length > 0 ? next : [createNoteBlock('text', '')];
        const serialized = serializeNoteBlocks(safeNext);
        if (serialized.length > maxLength) {
          // Revert DOM to last valid state if maxLength exceeded
          if (editorRef.current) {
            renderBlocksToDOM(
              editorRef.current,
              blocksRef.current,
              readOnly,
              labels.toggleCheckAria
            );
            restoreEditorSelection(editorRef.current, lastSelectionRef.current);
          }
          return;
        }

        const clampedStartBlock = Math.max(0, Math.min(nextSel.startBlock, safeNext.length - 1));
        const clampedEndBlock = Math.max(
          clampedStartBlock,
          Math.min(nextSel.endBlock, safeNext.length - 1)
        );
        const safeSel: EditorSelection = {
          startBlock: clampedStartBlock,
          startOffset: Math.max(
            0,
            Math.min(nextSel.startOffset, safeNext[clampedStartBlock].text.length)
          ),
          endBlock: clampedEndBlock,
          endOffset: Math.max(
            0,
            Math.min(nextSel.endOffset, safeNext[clampedEndBlock].text.length)
          ),
        };

        const now = Date.now();
        const canCoalesce =
          options?.coalesceTypingBlock !== undefined &&
          lastTypingRef.current !== null &&
          lastTypingRef.current.blockIdx === options.coalesceTypingBlock &&
          now - lastTypingRef.current.time < TYPING_COALESCE_MS &&
          historyIdxRef.current > 0 &&
          historyIdxRef.current === historyRef.current.length - 1;

        if (canCoalesce) {
          historyRef.current[historyIdxRef.current] = {
            blocks: cloneBlocks(safeNext),
            selection: safeSel,
          };
          lastTypingRef.current = { time: now, blockIdx: options.coalesceTypingBlock! };
        } else {
          const trimmed = historyRef.current.slice(0, historyIdxRef.current + 1);
          trimmed.push({
            blocks: cloneBlocks(safeNext),
            selection: safeSel,
          });
          if (trimmed.length > MAX_HISTORY) {
            trimmed.shift();
          }
          historyRef.current = trimmed;
          historyIdxRef.current = trimmed.length - 1;
          lastTypingRef.current =
            options?.coalesceTypingBlock !== undefined
              ? { time: now, blockIdx: options.coalesceTypingBlock }
              : null;
        }

        blocksRef.current = safeNext;
        lastSelectionRef.current = safeSel;
        lastEmittedRef.current = serialized;
        setSelectionRange(safeSel);
        syncHistoryMeta();
        syncDerivedUi(safeNext, safeSel);

        if (options?.rerenderDOM && editorRef.current) {
          renderBlocksToDOM(editorRef.current, safeNext, readOnly, labels.toggleCheckAria);
          if (options.restoreFocus !== false) {
            editorRef.current.focus();
            restoreEditorSelection(editorRef.current, safeSel);
          }
        }

        onChange(serialized);
      },
      [maxLength, readOnly, labels.toggleCheckAria, onChange, syncHistoryMeta, syncDerivedUi]
    );

    const handleUndo = useCallback(() => {
      if (readOnly || historyIdxRef.current <= 0) return;
      historyIdxRef.current -= 1;
      lastTypingRef.current = null;
      const entry = historyRef.current[historyIdxRef.current];
      const restored = cloneBlocks(entry.blocks);
      const serialized = serializeNoteBlocks(restored);
      blocksRef.current = restored;
      lastSelectionRef.current = entry.selection;
      lastEmittedRef.current = serialized;
      setSelectionRange(entry.selection);
      setIsListMenuOpen(false);
      syncHistoryMeta();
      syncDerivedUi(restored, entry.selection);
      if (editorRef.current) {
        renderBlocksToDOM(editorRef.current, restored, readOnly, labels.toggleCheckAria);
        editorRef.current.focus();
        restoreEditorSelection(editorRef.current, entry.selection);
      }
      onChange(serialized);
    }, [readOnly, labels.toggleCheckAria, onChange, syncHistoryMeta, syncDerivedUi]);

    const handleRedo = useCallback(() => {
      if (readOnly || historyIdxRef.current >= historyRef.current.length - 1) return;
      historyIdxRef.current += 1;
      lastTypingRef.current = null;
      const entry = historyRef.current[historyIdxRef.current];
      const restored = cloneBlocks(entry.blocks);
      const serialized = serializeNoteBlocks(restored);
      blocksRef.current = restored;
      lastSelectionRef.current = entry.selection;
      lastEmittedRef.current = serialized;
      setSelectionRange(entry.selection);
      setIsListMenuOpen(false);
      syncHistoryMeta();
      syncDerivedUi(restored, entry.selection);
      if (editorRef.current) {
        renderBlocksToDOM(editorRef.current, restored, readOnly, labels.toggleCheckAria);
        editorRef.current.focus();
        restoreEditorSelection(editorRef.current, entry.selection);
      }
      onChange(serialized);
    }, [readOnly, labels.toggleCheckAria, onChange, syncHistoryMeta, syncDerivedUi]);

    const handleSelectAllLines = useCallback(() => {
      const el = editorRef.current;
      if (!el) return;
      const currentBlocks = blocksRef.current;
      const lastIdx = Math.max(0, currentBlocks.length - 1);
      const lastLen = currentBlocks[lastIdx]?.text.length ?? 0;
      const allSel: EditorSelection = {
        startBlock: 0,
        startOffset: 0,
        endBlock: lastIdx,
        endOffset: lastLen,
      };
      lastSelectionRef.current = allSel;
      setSelectionRange(allSel);
      syncDerivedUi(currentBlocks, allSel);
      el.focus();
      restoreEditorSelection(el, allSel);
    }, [syncDerivedUi]);

    const handleToggleBlockType = useCallback(
      (targetType: Exclude<NoteBlockType, 'text'>) => {
        if (readOnly) return;
        const el = editorRef.current;
        const liveSel = el ? getEditorSelection(el) : null;
        const menuSel = menuOpenSelectionRef.current;
        const sel =
          liveSel && liveSel.endBlock > liveSel.startBlock
            ? liveSel
            : menuSel && menuSel.endBlock > menuSel.startBlock
            ? menuSel
            : liveSel ?? menuSel ?? lastSelectionRef.current;
        menuOpenSelectionRef.current = null;
        const curBlocks = blocksRef.current;
        const sIdx = Math.max(0, Math.min(sel.startBlock, curBlocks.length - 1));
        const eIdx = Math.max(sIdx, Math.min(sel.endBlock, curBlocks.length - 1));

        const targetSlice = curBlocks.slice(sIdx, eIdx + 1);
        const allAlreadyTarget =
          targetSlice.length > 0 && targetSlice.every((b) => b.type === targetType);

        const nextBlocks = curBlocks.map((b, i) => {
          if (i < sIdx || i > eIdx) return b;
          const nextType: NoteBlockType = allAlreadyTarget ? 'text' : targetType;
          return {
            ...b,
            type: nextType,
            checked: nextType === 'checkbox' ? Boolean(b.checked) : undefined,
          };
        });

        setIsListMenuOpen(false);
        commitBlocks(nextBlocks, sel, { rerenderDOM: true, restoreFocus: true });
      },
      [readOnly, commitBlocks]
    );

    const handleToggleCheckboxByIndex = useCallback(
      (idx: number) => {
        if (readOnly) return;
        const curBlocks = blocksRef.current;
        if (idx < 0 || idx >= curBlocks.length) return;
        if (curBlocks[idx].type !== 'checkbox') return;
        const nextBlocks = curBlocks.map((b, i) =>
          i === idx ? { ...b, checked: !b.checked } : b
        );
        commitBlocks(nextBlocks, lastSelectionRef.current, {
          rerenderDOM: true,
          restoreFocus: false,
        });
      },
      [readOnly, commitBlocks]
    );

    const handleEditorInput = () => {
      if (readOnly || isComposingRef.current) return;
      const el = editorRef.current;
      if (!el) return;
      if (isListMenuOpen) setIsListMenuOpen(false);

      const { blocks: parsed, needsNormalize } = extractBlocksFromDOM(el);
      const liveSel = getEditorSelection(el) ?? lastSelectionRef.current;

      // Smart markdown shortcuts at start of a plain text line (only for collapsed caret)
      let finalBlocks = parsed;
      let finalSel = liveSel;
      let shouldRerender = needsNormalize;

      if (
        liveSel.startBlock === liveSel.endBlock &&
        liveSel.startOffset === liveSel.endOffset
      ) {
        const idx = Math.max(0, Math.min(liveSel.startBlock, parsed.length - 1));
        const cur = parsed[idx];
        if (cur && cur.type === 'text') {
          if (/^[-*•]\s/.test(cur.text)) {
            const rest = cur.text.slice(2);
            finalBlocks = parsed.map((b, i) =>
              i === idx ? { ...b, type: 'bullet' as const, text: rest } : b
            );
            const newOff = Math.max(0, liveSel.startOffset - 2);
            finalSel = {
              startBlock: idx,
              startOffset: newOff,
              endBlock: idx,
              endOffset: newOff,
            };
            shouldRerender = true;
          } else if (/^1[.)]\s/.test(cur.text)) {
            const rest = cur.text.slice(3);
            finalBlocks = parsed.map((b, i) =>
              i === idx ? { ...b, type: 'number' as const, text: rest } : b
            );
            const newOff = Math.max(0, liveSel.startOffset - 3);
            finalSel = {
              startBlock: idx,
              startOffset: newOff,
              endBlock: idx,
              endOffset: newOff,
            };
            shouldRerender = true;
          } else if (/^\[\s?\]\s/.test(cur.text)) {
            const match = cur.text.match(/^(\[\s?\]\s)(.*)$/);
            const prefixLen = match?.[1].length ?? 3;
            const rest = match?.[2] ?? '';
            finalBlocks = parsed.map((b, i) =>
              i === idx
                ? { ...b, type: 'checkbox' as const, checked: false, text: rest }
                : b
            );
            const newOff = Math.max(0, liveSel.startOffset - prefixLen);
            finalSel = {
              startBlock: idx,
              startOffset: newOff,
              endBlock: idx,
              endOffset: newOff,
            };
            shouldRerender = true;
          }
        }
      }

      commitBlocks(finalBlocks, finalSel, {
        rerenderDOM: shouldRerender,
        restoreFocus: shouldRerender,
        coalesceTypingBlock: shouldRerender ? undefined : finalSel.startBlock,
      });
    };

    const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (readOnly) return;

      // Keyboard Undo / Redo
      if (e.metaKey || e.ctrlKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if ((lower === 'z' && e.shiftKey) || lower === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      if (isComposingRef.current || e.nativeEvent.isComposing) return;
      const el = editorRef.current;
      if (!el) return;

      const sel = getEditorSelection(el);
      if (!sel) return;
      const curBlocks = blocksRef.current;
      const isCollapsed =
        sel.startBlock === sel.endBlock && sel.startOffset === sel.endOffset;

      // Enter: split block cleanly & continue bullet / number / checkbox list
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const startBlock = curBlocks[sel.startBlock];
        const endBlock = curBlocks[sel.endBlock];
        if (!startBlock || !endBlock) return;

        // Double-Enter on an empty list/checkbox line exits list mode cleanly
        if (
          isCollapsed &&
          startBlock.type !== 'text' &&
          startBlock.text.trim() === '' &&
          sel.startOffset === 0
        ) {
          const next = curBlocks.map((b, i) =>
            i === sel.startBlock
              ? { ...b, type: 'text' as const, checked: undefined }
              : b
          );
          commitBlocks(
            next,
            {
              startBlock: sel.startBlock,
              startOffset: 0,
              endBlock: sel.startBlock,
              endOffset: 0,
            },
            { rerenderDOM: true, restoreFocus: true }
          );
          return;
        }

        const before = startBlock.text.slice(0, sel.startOffset);
        const after = endBlock.text.slice(sel.endOffset);
        const nextType: NoteBlockType = startBlock.type;
        const newBlock = createNoteBlock(nextType, after, false);

        const next = [
          ...curBlocks.slice(0, sel.startBlock),
          { ...startBlock, text: before },
          newBlock,
          ...curBlocks.slice(sel.endBlock + 1),
        ];
        commitBlocks(
          next,
          {
            startBlock: sel.startBlock + 1,
            startOffset: 0,
            endBlock: sel.startBlock + 1,
            endOffset: 0,
          },
          { rerenderDOM: true, restoreFocus: true }
        );
        return;
      }

      // Multi-line Backspace / Delete: clean cross-block deletion without leaving orphan prefixes
      if ((e.key === 'Backspace' || e.key === 'Delete') && !isCollapsed && sel.startBlock !== sel.endBlock) {
        e.preventDefault();
        const startBlock = curBlocks[sel.startBlock];
        const endBlock = curBlocks[sel.endBlock];
        if (!startBlock || !endBlock) return;
        const mergedText =
          startBlock.text.slice(0, sel.startOffset) + endBlock.text.slice(sel.endOffset);
        const next = [
          ...curBlocks.slice(0, sel.startBlock),
          { ...startBlock, text: mergedText },
          ...curBlocks.slice(sel.endBlock + 1),
        ];
        commitBlocks(
          next,
          {
            startBlock: sel.startBlock,
            startOffset: sel.startOffset,
            endBlock: sel.startBlock,
            endOffset: sel.startOffset,
          },
          { rerenderDOM: true, restoreFocus: true }
        );
        return;
      }

      // Collapsed Backspace at start of line
      if (e.key === 'Backspace' && isCollapsed && sel.startOffset === 0) {
        const cur = curBlocks[sel.startBlock];
        if (!cur) return;
        if (cur.type !== 'text') {
          e.preventDefault();
          const next = curBlocks.map((b, i) =>
            i === sel.startBlock
              ? { ...b, type: 'text' as const, checked: undefined }
              : b
          );
          commitBlocks(
            next,
            {
              startBlock: sel.startBlock,
              startOffset: 0,
              endBlock: sel.startBlock,
              endOffset: 0,
            },
            { rerenderDOM: true, restoreFocus: true }
          );
          return;
        }
        if (sel.startBlock > 0) {
          e.preventDefault();
          const prev = curBlocks[sel.startBlock - 1];
          const joinOffset = prev.text.length;
          const next = [
            ...curBlocks.slice(0, sel.startBlock - 1),
            { ...prev, text: prev.text + cur.text },
            ...curBlocks.slice(sel.startBlock + 1),
          ];
          commitBlocks(
            next,
            {
              startBlock: sel.startBlock - 1,
              startOffset: joinOffset,
              endBlock: sel.startBlock - 1,
              endOffset: joinOffset,
            },
            { rerenderDOM: true, restoreFocus: true }
          );
          return;
        }
      }

      // Collapsed Delete at end of line merges with next line cleanly
      if (
        e.key === 'Delete' &&
        isCollapsed &&
        sel.startBlock < curBlocks.length - 1 &&
        sel.startOffset === (curBlocks[sel.startBlock]?.text.length ?? 0)
      ) {
        e.preventDefault();
        const cur = curBlocks[sel.startBlock];
        const nextRow = curBlocks[sel.startBlock + 1];
        const next = [
          ...curBlocks.slice(0, sel.startBlock),
          { ...cur, text: cur.text + nextRow.text },
          ...curBlocks.slice(sel.startBlock + 2),
        ];
        commitBlocks(
          next,
          {
            startBlock: sel.startBlock,
            startOffset: sel.startOffset,
            endBlock: sel.startBlock,
            endOffset: sel.startOffset,
          },
          { rerenderDOM: true, restoreFocus: true }
        );
      }
    };

    const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      if (readOnly) return;
      const pasted = e.clipboardData.getData('text/plain');
      if (!pasted) return;

      e.preventDefault();
      const el = editorRef.current;
      if (!el) return;
      const sel = getEditorSelection(el) ?? lastSelectionRef.current;
      const curBlocks = blocksRef.current;
      const startBlock = curBlocks[sel.startBlock];
      const endBlock = curBlocks[sel.endBlock];
      if (!startBlock || !endBlock) return;

      const before = startBlock.text.slice(0, sel.startOffset);
      const after = endBlock.text.slice(sel.endOffset);
      const pastedBlocks = parseNoteContent(pasted);

      if (pastedBlocks.length === 1 && !pasted.includes('\n')) {
        const single = pastedBlocks[0];
        const usePastedType = before.trim() === '' && startBlock.type === 'text' && single.type !== 'text';
        const mergedText = before + single.text + after;
        const newOffset = before.length + single.text.length;
        const mergedBlock: NoteBlock = usePastedType
          ? { ...single, id: startBlock.id, text: mergedText }
          : { ...startBlock, text: mergedText };
        const next = [
          ...curBlocks.slice(0, sel.startBlock),
          mergedBlock,
          ...curBlocks.slice(sel.endBlock + 1),
        ];
        commitBlocks(
          next,
          {
            startBlock: sel.startBlock,
            startOffset: newOffset,
            endBlock: sel.startBlock,
            endOffset: newOffset,
          },
          { rerenderDOM: true, restoreFocus: true }
        );
        return;
      }

      const firstPasted = pastedBlocks[0];
      const middlePasted = pastedBlocks.slice(1, -1);
      const lastPasted = pastedBlocks[pastedBlocks.length - 1];

      const mergedFirst: NoteBlock =
        before.trim() === '' && startBlock.type === 'text'
          ? { ...firstPasted, id: startBlock.id, text: before + firstPasted.text }
          : { ...startBlock, text: before + firstPasted.text };

      const lastCaret = lastPasted.text.length;
      const mergedLast: NoteBlock = { ...lastPasted, text: lastPasted.text + after };

      const next = [
        ...curBlocks.slice(0, sel.startBlock),
        mergedFirst,
        ...middlePasted,
        mergedLast,
        ...curBlocks.slice(sel.endBlock + 1),
      ];
      const endBlockIdx = sel.startBlock + pastedBlocks.length - 1;
      commitBlocks(
        next,
        {
          startBlock: endBlockIdx,
          startOffset: lastCaret,
          endBlock: endBlockIdx,
          endOffset: lastCaret,
        },
        { rerenderDOM: true, restoreFocus: true }
      );
    };

    const handleEditorMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      const checkboxEl = target?.closest('[data-checkbox-toggle="1"]');
      if (checkboxEl) {
        e.preventDefault();
        const row = checkboxEl.closest('[data-block-row="1"]');
        if (row && editorRef.current) {
          const rows = getRowElements(editorRef.current);
          const idx = rows.indexOf(row as HTMLDivElement);
          if (idx !== -1) {
            handleToggleCheckboxByIndex(idx);
          }
        }
      }
    };

    const focusEndOfNote = () => {
      if (readOnly) return;
      const el = editorRef.current;
      if (!el) return;
      const lastIdx = Math.max(0, blocksRef.current.length - 1);
      const lastLen = blocksRef.current[lastIdx]?.text.length ?? 0;
      const endSel: EditorSelection = {
        startBlock: lastIdx,
        startOffset: lastLen,
        endBlock: lastIdx,
        endOffset: lastLen,
      };
      lastSelectionRef.current = endSel;
      setSelectionRange(endSel);
      el.focus();
      restoreEditorSelection(el, endSel);
      syncDerivedUi(blocksRef.current, endSel);
    };

    const isFormattedActive = activeTypesSummary.primaryType !== 'text';
    const ActiveListIcon =
      activeTypesSummary.primaryType === 'number'
        ? ListOrdered
        : activeTypesSummary.primaryType === 'checkbox'
        ? CheckSquare
        : List;

    const multiLineCount =
      selectionRange.endBlock > selectionRange.startBlock
        ? selectionRange.endBlock - selectionRange.startBlock + 1
        : 0;

    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Unified Scrollable Note Surface (supports full cross-line selection & Ctrl+A) */}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollContainerRef}
            className="relative min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                focusEndOfNote();
              }
            }}
          >
            {isEmptyCanvas && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-3.5 right-5 left-5 text-sm leading-relaxed text-slate-400 dark:text-slate-500"
              >
                {placeholder}
              </div>
            )}

            <div
              ref={editorRef}
              role="textbox"
              aria-multiline="true"
              aria-label={placeholder}
              contentEditable={!readOnly}
              suppressContentEditableWarning
              spellCheck
              onMouseDown={handleEditorMouseDown}
              onInput={handleEditorInput}
              onKeyDown={handleEditorKeyDown}
              onPaste={handleEditorPaste}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
                handleEditorInput();
              }}
              className="min-h-[120px] space-y-0.5 focus:outline-none"
            />

            {/* Open tap target below the note content */}
            <div className="min-h-[100px] w-full cursor-text" onClick={focusEndOfNote} />
          </div>
          <ContainerBottomScrollGlow scrollRef={scrollContainerRef} />
        </div>

        {/* Clean Compact Bottom Formatting & History Toolbar */}
        {!readOnly && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-1.5">
              {/* Unified List & Checkbox Popover Trigger */}
              <div ref={listMenuContainerRef} className="relative">
                {isListMenuOpen && (
                  <div
                    role="menu"
                    aria-label={labels.listOptions}
                    className="absolute bottom-full left-0 z-20 mb-2 min-w-[172px] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                  >
                    {multiLineCount > 1 && (
                      <div className="mb-1 border-b border-slate-100 px-3 pt-1 pb-1.5 text-[11px] font-bold text-[#16845B] dark:border-slate-800 dark:text-emerald-400">
                        {multiLineCount} {labels.linesSelected}
                      </div>
                    )}
                    {(
                      [
                        {
                          type: 'bullet' as const,
                          label: labels.bullet,
                          Icon: List,
                          isActive: activeTypesSummary.allBullet,
                        },
                        {
                          type: 'number' as const,
                          label: labels.numbered,
                          Icon: ListOrdered,
                          isActive: activeTypesSummary.allNumber,
                        },
                        {
                          type: 'checkbox' as const,
                          label: labels.checkbox,
                          Icon: CheckSquare,
                          isActive: activeTypesSummary.allCheckbox,
                        },
                      ] as const
                    ).map(({ type, label, Icon, isActive }) => (
                      <button
                        key={type}
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={isActive}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleToggleBlockType(type)}
                        className={`flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                          isActive
                            ? 'bg-emerald-50 text-[#16845B] dark:bg-emerald-950/60 dark:text-emerald-400'
                            : 'text-[#102A43] hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{label}</span>
                        </span>
                        {isActive && <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" />}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    const live = editorRef.current ? getEditorSelection(editorRef.current) : null;
                    menuOpenSelectionRef.current = live ?? lastSelectionRef.current;
                  }}
                  onClick={() => {
                    setIsListMenuOpen((prev) => {
                      const nextOpen = !prev;
                      if (nextOpen && !menuOpenSelectionRef.current) {
                        const live = editorRef.current
                          ? getEditorSelection(editorRef.current)
                          : null;
                        menuOpenSelectionRef.current = live ?? lastSelectionRef.current;
                      }
                      if (!nextOpen) {
                        menuOpenSelectionRef.current = null;
                      }
                      return nextOpen;
                    });
                  }}
                  aria-label={labels.listOptions}
                  aria-expanded={isListMenuOpen}
                  aria-haspopup="menu"
                  title={labels.listOptions}
                  className={`inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl px-2.5 transition-colors ${
                    isFormattedActive || isListMenuOpen
                      ? 'bg-[#16845B] text-white shadow-xs dark:bg-emerald-600'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100 hover:text-[#102A43] dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700/80 dark:hover:bg-slate-800'
                  }`}
                >
                  <ActiveListIcon className="h-4 w-4 shrink-0" />
                  <ChevronUp
                    className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                      isListMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>

              {/* 1-Tap Select All Lines Button */}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleSelectAllLines}
                aria-label={labels.selectAll}
                title={labels.selectAll}
                className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl transition-colors active:scale-[0.96] ${
                  multiLineCount > 1
                    ? 'bg-emerald-50 text-[#16845B] ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:ring-emerald-800'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100 hover:text-[#102A43] dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700/80 dark:hover:bg-slate-800'
                }`}
              >
                <TextSelect className="h-4 w-4" />
              </button>

              <div className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-800" />

              {/* Undo & Redo Buttons */}
              <button
                type="button"
                disabled={!historyMeta.canUndo}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleUndo}
                aria-label={labels.undo}
                title={labels.undo}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200/80 transition-colors hover:bg-slate-100 hover:text-[#102A43] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700/80 dark:hover:bg-slate-800 dark:disabled:hover:bg-slate-900"
              >
                <Undo2 className="h-4 w-4" />
              </button>

              <button
                type="button"
                disabled={!historyMeta.canRedo}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleRedo}
                aria-label={labels.redo}
                title={labels.redo}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200/80 transition-colors hover:bg-slate-100 hover:text-[#102A43] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700/80 dark:hover:bg-slate-800 dark:disabled:hover:bg-slate-900"
              >
                <Redo2 className="h-4 w-4" />
              </button>
            </div>

            {checkboxStats.total > 0 && (
              <span className="shrink-0 font-mono-num text-xs font-bold tabular-nums text-[#16845B] dark:text-emerald-400">
                {checkboxStats.done}/{checkboxStats.total}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }
);

NoteBlockEditor.displayName = 'NoteBlockEditor';
