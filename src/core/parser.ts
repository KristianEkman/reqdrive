import YAML from 'yaml';
import {
  AcceptanceCriterion,
  FrontmatterSchema,
  ReqItem,
  VerificationEntry,
} from './types.js';

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const CHECKBOX_REGEX = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/;
const LOG_HEADER_REGEX = /^###\s+(.+?)\s+[—–-]\s+(.+?)(?:\s+\(([^)]+)\))?\s*$/;

export function parseMarkdownItem(raw: string, filePath: string): ReqItem {
  const match = raw.match(FRONTMATTER_REGEX);
  if (!match) {
    throw new Error(`Missing or invalid YAML frontmatter in ${filePath}`);
  }

  const [, yamlBlock, body] = match;
  const parsedYaml = YAML.parse(yamlBlock);
  const frontmatter = FrontmatterSchema.parse(parsedYaml);

  const sections = splitSections(body);
  const description = (sections.get('description') ?? '').trim();
  const acceptance_criteria = parseCriteria(sections.get('acceptance criteria') ?? '');
  const verification_log = parseVerificationLog(sections.get('verification log') ?? '');

  return {
    ...frontmatter,
    description,
    acceptance_criteria,
    verification_log,
    filePath,
  };
}

function splitSections(body: string): Map<string, string> {
  const sections = new Map<string, string>();
  const lines = body.split(/\r?\n/);
  let currentKey = 'description';
  let buffer: string[] = [];

  const flush = () => {
    const content = buffer.join('\n').trim();
    if (content || sections.has(currentKey)) {
      const existing = sections.get(currentKey);
      sections.set(currentKey, existing ? `${existing}\n\n${content}` : content);
    }
    buffer = [];
  };

  for (const line of lines) {
    const headingMatch = line.match(/^##\s+(.+?)\s*$/);
    if (headingMatch) {
      flush();
      currentKey = headingMatch[1].trim().toLowerCase();
    } else {
      buffer.push(line);
    }
  }
  flush();

  return sections;
}

function parseCriteria(section: string): AcceptanceCriterion[] {
  const criteria: AcceptanceCriterion[] = [];
  for (const line of section.split(/\r?\n/)) {
    const m = line.match(CHECKBOX_REGEX);
    if (m) {
      criteria.push({
        checked: m[1].toLowerCase() === 'x',
        text: m[2].trim(),
      });
    }
  }
  return criteria;
}

function parseVerificationLog(section: string): VerificationEntry[] {
  if (!section.trim()) return [];
  const entries: VerificationEntry[] = [];
  const lines = section.split(/\r?\n/);

  let current: VerificationEntry | null = null;
  let bodyLines: string[] = [];

  const flush = () => {
    if (current) {
      current.body = bodyLines.join('\n').trim();
      entries.push(current);
    }
    current = null;
    bodyLines = [];
  };

  for (const line of lines) {
    const headerMatch = line.match(LOG_HEADER_REGEX);
    if (headerMatch) {
      flush();
      const [, timestamp, author, pr] = headerMatch;
      current = {
        timestamp: timestamp.trim(),
        author: author.trim(),
        pr: pr ? pr.trim() : undefined,
        body: '',
      };
    } else if (current) {
      bodyLines.push(line);
    }
  }
  flush();

  return entries;
}

export function serializeMarkdownItem(item: Omit<ReqItem, 'filePath'>): string {
  const frontmatterObj: Record<string, unknown> = {
    id: item.id,
    type: item.type,
    title: item.title,
  };

  if (item.parent) {
    frontmatterObj.parent = item.parent;
  }

  frontmatterObj.state = item.state;

  if (item.type !== 'subtask' && item.state_override) {
    frontmatterObj.state_override = true;
  }

  frontmatterObj.order = item.order;

  if (item.assignee) {
    frontmatterObj.assignee = item.assignee;
  }

  if (item.branch) {
    frontmatterObj.branch = item.branch;
  }

  if (item.blocked_by.length > 0) {
    frontmatterObj.blocked_by = item.blocked_by;
  }

  if (item.prs.length > 0) {
    frontmatterObj.prs = item.prs;
  }

  frontmatterObj.created_at = item.created_at;
  frontmatterObj.updated_at = item.updated_at;

  const yamlText = YAML.stringify(frontmatterObj, { lineWidth: 0 }).trimEnd();

  const parts: string[] = [`---\n${yamlText}\n---`];

  parts.push(`## Description\n${item.description.trim()}`);

  if (item.acceptance_criteria.length > 0) {
    const criteriaLines = item.acceptance_criteria
      .map((c) => `- [${c.checked ? 'x' : ' '}] ${c.text}`)
      .join('\n');
    parts.push(`## Acceptance Criteria\n${criteriaLines}`);
  } else {
    parts.push(`## Acceptance Criteria`);
  }

  if (item.verification_log.length > 0) {
    const logBlocks = item.verification_log.map((entry) => {
      const prSuffix = entry.pr ? ` (${entry.pr})` : '';
      return `### ${entry.timestamp} — ${entry.author}${prSuffix}\n${entry.body.trim()}`;
    });
    parts.push(`## Verification Log\n${logBlocks.join('\n\n')}`);
  } else {
    parts.push(`## Verification Log`);
  }

  return parts.join('\n\n') + '\n';
}

export function slugifyTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'item';
}
