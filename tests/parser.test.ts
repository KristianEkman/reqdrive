import { describe, it, expect } from 'vitest';
import { parseMarkdownItem, serializeMarkdownItem } from '../src/core/parser.js';
import { ReqItem } from '../src/core/types.js';

describe('Markdown + YAML frontmatter parser', () => {
  it('round-trips a full subtask with criteria, PRs, blockers, and verification log', () => {
    const item: Omit<ReqItem, 'filePath'> = {
      id: 'SUB-001',
      type: 'subtask',
      title: 'Handle Google OAuth callback',
      parent: 'FEAT-001',
      state: 'Developing',
      order: 10,
      blocked_by: ['SUB-000'],
      prs: ['https://github.com/owner/repo/pull/42'],
      created_at: '2026-12-11T22:00:00.000Z',
      updated_at: '2026-12-11T23:10:00.000Z',
      description: 'Exchange the OAuth code and set an HttpOnly cookie.',
      acceptance_criteria: [
        { text: 'Valid OAuth code creates session', checked: true },
        { text: 'Invalid code returns 401', checked: false },
      ],
      verification_log: [
        {
          timestamp: '2026-12-11 23:10 UTC',
          author: 'ai-agent',
          pr: 'PR #42',
          body: '- Ran unit tests: 2/2 passing\n- Checked cookie flags',
        },
      ],
    };

    const md = serializeMarkdownItem(item);
    const parsed = parseMarkdownItem(md, '/tmp/SUB-001.md');

    expect(parsed.id).toBe('SUB-001');
    expect(parsed.type).toBe('subtask');
    expect(parsed.parent).toBe('FEAT-001');
    expect(parsed.state).toBe('Developing');
    expect(parsed.blocked_by).toEqual(['SUB-000']);
    expect(parsed.prs).toEqual(['https://github.com/owner/repo/pull/42']);
    expect(parsed.description).toBe(item.description);
    expect(parsed.acceptance_criteria).toEqual(item.acceptance_criteria);
    expect(parsed.verification_log).toEqual(item.verification_log);
  });

  it('round-trips optional assignee and branch fields in YAML frontmatter', () => {
    const item: Omit<ReqItem, 'filePath'> = {
      id: 'SUB-1-2-2',
      type: 'subtask',
      title: 'Assignee ownership',
      parent: 'FEAT-1-2',
      state: 'Developing',
      order: 20,
      assignee: 'alice',
      branch: 'feat/assignee-ownership',
      blocked_by: [],
      prs: [],
      created_at: '2026-12-12T04:00:00.000Z',
      updated_at: '2026-12-12T04:10:00.000Z',
      description: 'Track owner and branch.',
      acceptance_criteria: [],
      verification_log: [],
    };

    const md = serializeMarkdownItem(item);
    expect(md).toContain('assignee: alice');
    expect(md).toContain('branch: feat/assignee-ownership');

    const parsed = parseMarkdownItem(md, '/tmp/SUB-1-2-2.md');
    expect(parsed.assignee).toBe('alice');
    expect(parsed.branch).toBe('feat/assignee-ownership');

    // Omitted when undefined
    const unassignedMd = serializeMarkdownItem({
      ...item,
      assignee: undefined,
      branch: undefined,
    });
    expect(unassignedMd).not.toContain('assignee:');
    expect(unassignedMd).not.toContain('branch:');
    const parsedUnassigned = parseMarkdownItem(unassignedMd, '/tmp/SUB-1-2-2.md');
    expect(parsedUnassigned.assignee).toBeUndefined();
    expect(parsedUnassigned.branch).toBeUndefined();
  });

  it('throws on missing frontmatter', () => {
    expect(() => parseMarkdownItem('# Just markdown', '/tmp/bad.md')).toThrow(
      /Missing or invalid YAML frontmatter/
    );
  });
});
