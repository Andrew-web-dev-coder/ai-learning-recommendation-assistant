import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const matchesOwner = (login, owner) =>
  typeof login === 'string' && typeof owner === 'string' && owner.length > 0 &&
  login.toLowerCase() === owner.toLowerCase();

export function verifyProductionApproval({ branch, environment, policies, approvals, ci, context }) {
  if (context.mode !== 'owner-self-approval' || context.enabled !== 'true') {
    throw new Error('Production requires explicit owner-mode opt-in and release enablement.');
  }
  if (context.authorized !== 'true' || context.event !== 'workflow_dispatch' || context.ref !== 'refs/heads/main' || context.attempt !== '1' ||
      !matchesOwner(context.actor, context.owner)) {
    throw new Error('The owner must make a fresh manual dispatch from main.');
  }
  if (branch?.protected !== true || !context.sha || branch.commit?.sha !== context.sha) {
    throw new Error('The dispatch must target the current protected main HEAD.');
  }

  const reviewerRules = environment?.protection_rules?.filter(rule => rule.type === 'required_reviewers');
  const rule = reviewerRules?.[0];
  const reviewer = rule?.reviewers?.[0];
  const policy = policies?.branch_policies?.[0];
  if (environment?.can_admins_bypass !== false ||
      environment.deployment_branch_policy?.custom_branch_policies !== true ||
      environment.deployment_branch_policy?.protected_branches !== false ||
      policies?.total_count !== 1 || policies.branch_policies?.length !== 1 ||
      policy?.type !== 'branch' || policy.name !== 'main' ||
      reviewerRules?.length !== 1 || rule?.prevent_self_review !== false ||
      rule.reviewers?.length !== 1 || reviewer?.type !== 'User' ||
      !matchesOwner(reviewer.reviewer?.login, context.owner)) {
    throw new Error('Configure production for main only, the owner as sole required reviewer, self-approval, and no administrator bypass.');
  }
  if (!approvals?.some(review => review.state === 'approved' &&
      matchesOwner(review.user?.login, context.owner) &&
      review.environments?.some(target => target.name === 'production' && target.id === environment.id))) {
    throw new Error('No recorded owner approval for this production run.');
  }
  const latestCi = ci?.workflow_runs?.filter(run => run.head_sha === context.sha &&
    run.head_branch === 'main' && run.event === 'push')
    .sort((a, b) => b.run_number - a.run_number)[0];
  if (latestCi?.conclusion !== 'success') {
    throw new Error('Successful post-merge CI for this main commit is required.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const snapshot = name => JSON.parse(readFileSync(join(process.argv[2], name + '.json'), 'utf8'));
  verifyProductionApproval({
    branch: snapshot('branch'),
    environment: snapshot('environment'),
    policies: snapshot('policies'),
    approvals: snapshot('approvals'),
    ci: snapshot('ci'),
    context: {
      mode: process.env.APPROVAL_MODE,
      enabled: process.env.RELEASE_ENABLED,
      authorized: process.env.DISPATCH_AUTHORIZED,
      event: process.env.GITHUB_EVENT_NAME,
      ref: process.env.GITHUB_REF,
      attempt: process.env.GITHUB_RUN_ATTEMPT,
      actor: process.env.GITHUB_ACTOR,
      owner: process.env.GITHUB_REPOSITORY_OWNER,
      sha: process.env.GITHUB_SHA,
    },
  });
}
