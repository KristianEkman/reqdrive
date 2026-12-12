import path from 'node:path';

export const CI_WORKFLOW_RELATIVE_PATH = path.posix.join(
  '.github',
  'workflows',
  'reqdrive-validate.yml'
);

export function buildCiWorkflowContent(requirementsDir = 'requirements'): string {
  const normalizedDir = requirementsDir.replace(/^\/+|\/+$/g, '') || 'requirements';
  return `name: ReqDrive Validation

on:
  pull_request:
    paths:
      - '${normalizedDir}/**'
  workflow_dispatch:

permissions:
  contents: read

jobs:
  validate:
    name: Validate requirements
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 22

      - name: Validate requirement files
        run: |
          if [ -x "./node_modules/.bin/reqdrive" ]; then
            ./node_modules/.bin/reqdrive validate
          elif [ -f "./package.json" ] && grep -q '"name": "reqdrive"' package.json; then
            npm ci && npm run build:server && node dist/cli/index.js validate
          else
            npx --yes reqdrive validate
          fi
`;
}
