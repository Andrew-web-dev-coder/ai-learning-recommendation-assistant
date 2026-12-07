import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyProductionApproval } from '../scripts/verify-production-approval.mjs';

function approved() {
  const sha = 'a'.repeat(40);
  return {
    branch: { protected: true, commit: { sha } },
    environment: {
      id: 12,
      can_admins_bypass: false,
      deployment_branch_policy: { custom_branch_policies: true, protected_branches: false },
      protection_rules: [{
        type: 'required_reviewers',
        prevent_self_review: false,
        reviewers: [{ type: 'User', reviewer: { login: 'Owner' } }],
      }],
    },
    policies: { total_count: 1, branch_policies: [{ name: 'main', type: 'branch' }] },
    approvals: [{ state: 'approved', user: { login: 'owner' }, environments: [{ id: 12, name: 'production' }] }],
    ci: { workflow_runs: [{ event: 'push', head_branch: 'main', head_sha: sha, run_number: 1, conclusion: 'success' }] },
    context: {
      mode: 'owner-self-approval', enabled: 'true', authorized: 'true', event: 'workflow_dispatch',
      ref: 'refs/heads/main', attempt: '1', actor: 'owner', owner: 'Owner', sha,
    },
  };
}

test('accepts a fresh owner dispatch with recorded owner approval and successful main CI', () => {
  assert.doesNotThrow(() => verifyProductionApproval(approved()));
});

const rejected = [
  ['missing solo-mode opt-in', x => { delete x.context.mode; }],
  ['release disabled', x => { x.context.enabled = 'false'; }],
  ['default dispatch without production authorization', x => { x.context.authorized = 'false'; }],
  ['rerun', x => { x.context.attempt = '2'; }],
  ['push trigger', x => { x.context.event = 'push'; }],
  ['non-owner dispatcher', x => { x.context.actor = 'other'; }],
  ['non-main dispatch', x => { x.context.ref = 'refs/heads/topic'; }],
  ['unprotected main', x => { x.branch.protected = false; }],
  ['stale commit', x => { x.branch.commit.sha = 'b'.repeat(40); }],
  ['administrator bypass enabled', x => { x.environment.can_admins_bypass = true; }],
  ['administrator bypass configuration missing', x => { delete x.environment.can_admins_bypass; }],
  ['self-review prevented', x => { x.environment.protection_rules[0].prevent_self_review = true; }],
  ['no required reviewer', x => { x.environment.protection_rules = []; }],
  ['different required reviewer', x => { x.environment.protection_rules[0].reviewers[0].reviewer.login = 'other'; }],
  ['additional branch policy', x => { x.policies.total_count = 2; }],
  ['main tag instead of main branch', x => { x.policies.branch_policies[0].type = 'tag'; }],
  ['manual approval absent', x => { x.approvals = []; }],
  ['manual approval from another account', x => { x.approvals[0].user.login = 'other'; }],
  ['approval for a different environment', x => { x.approvals[0].environments[0].id = 13; }],
  ['older passing CI superseded by failed CI', x => {
    x.ci.workflow_runs.push({ ...x.ci.workflow_runs[0], run_number: 2, conclusion: 'failure' });
  }],
  ['unsuccessful CI', x => { x.ci.workflow_runs[0].conclusion = 'failure'; }],
  ['successful CI for an unrelated commit', x => { x.ci.workflow_runs[0].head_sha = 'b'.repeat(40); }],
  ['PR CI instead of post-merge CI', x => { x.ci.workflow_runs[0].event = 'pull_request'; }],
];

for (const [name, change] of rejected) {
  test('rejects ' + name, () => {
    const input = approved();
    change(input);
    assert.throws(() => verifyProductionApproval(input));
  });
}
