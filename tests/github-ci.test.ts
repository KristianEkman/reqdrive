import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildCiWorkflowContent, CI_WORKFLOW_RELATIVE_PATH } from '../src/cli/ci-workflow.js';
import { extractPendingPrs, RawGitHubPr } from '../src/github/client.js';

const execFileAsync = promisify(execFile);

describe('GitHub Actions CI workflow template', () => {
  it('generates a pull_request workflow running reqdrive validate on requirements/**', () => {
    const yaml = buildCiWorkflowContent();
    expect(yaml).toContain('pull_request:');
    expect(yaml).toContain("'requirements/**'");
    expect(yaml).toContain('reqdrive validate');
  });

  it('respects a custom requirements directory', () => {
    const yaml = buildCiWorkflowContent('docs/reqs/');
    expect(yaml).toContain("'docs/reqs/**'");
  });

  it('scaffolds .github/workflows/reqdrive-validate.yml via reqdrive init --with-ci', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'reqdrive-ci-init-'));
    try {
      await execFileAsync('git', ['init'], { cwd: tmpDir });
      const cliEntry = path.resolve(process.cwd(), 'src/cli/index.ts');
      const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
      await execFileAsync(tsxBin, [cliEntry, 'init', '--with-ci'], { cwd: tmpDir });

      const workflowPath = path.join(tmpDir, CI_WORKFLOW_RELATIVE_PATH);
      const content = await fs.readFile(workflowPath, 'utf8');
      expect(content).toContain('name: ReqDrive Validation');
      expect(content).toContain('reqdrive validate');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('extractPendingPrs', () => {
  it('extracts ReqDrive claim/mutation PRs with itemId, action, author, and checksStatus', () => {
    const rawPrs: RawGitHubPr[] = [
      {
        number: 42,
        title: 'reqdrive: Assign SUB-1-2-4 to alice',
        url: 'https://github.com/org/repo/pull/42',
        headRefName: 'reqdrive/assign-sub-1-2-4-20261212090000-ab12',
        author: { login: 'alice' },
        body: [
          'Automated requirement mutation created by ReqDrive (`syncMode: pr-auto-merge`).',
          '',
          '- **Action:** assign',
          '- **Item:** SUB-1-2-4',
          '- **Summary:** Assign SUB-1-2-4 to alice',
        ].join('\n'),
        isDraft: false,
        statusCheckRollup: [{ status: 'IN_PROGRESS' }],
        createdAt: '2026-12-12T09:00:00Z',
      },
      {
        number: 43,
        title: 'Unrelated dependency bump',
        url: 'https://github.com/org/repo/pull/43',
        headRefName: 'chore/deps',
        author: { login: 'dependabot' },
        body: 'Bumps vitest',
        isDraft: false,
        statusCheckRollup: [{ conclusion: 'SUCCESS' }],
      },
    ];

    const grouped = extractPendingPrs(rawPrs, new Set(['SUB-1-2-4']));
    expect(Object.keys(grouped)).toEqual(['SUB-1-2-4']);
    expect(grouped['SUB-1-2-4']).toHaveLength(1);
    expect(grouped['SUB-1-2-4'][0]).toMatchObject({
      itemId: 'SUB-1-2-4',
      number: 42,
      author: 'alice',
      action: 'assign',
      checksStatus: 'PENDING',
    });
  });

  it('matches active feature PRs mentioning a known subtask ID in the title', () => {
    const rawPrs: RawGitHubPr[] = [
      {
        number: 55,
        title: 'feat(SUB-1-2-4): add CI workflow and pending PR badges',
        url: 'https://github.com/org/repo/pull/55',
        headRefName: 'feat/ci-badges',
        author: { login: 'bob' },
        body: 'Implements SUB-1-2-4',
        isDraft: true,
        statusCheckRollup: [{ conclusion: 'SUCCESS' }],
      },
    ];

    const grouped = extractPendingPrs(rawPrs, new Set(['SUB-1-2-4']));
    expect(grouped['SUB-1-2-4']).toHaveLength(1);
    expect(grouped['SUB-1-2-4'][0]).toMatchObject({
      itemId: 'SUB-1-2-4',
      number: 55,
      author: 'bob',
      isDraft: true,
      checksStatus: 'PASSING',
    });
  });
});
