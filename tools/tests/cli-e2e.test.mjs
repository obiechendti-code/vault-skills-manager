import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { repoRoot, runVsk } from './helpers/cli-fixture.mjs';

const managedSkills = ['frontend-design', 'python-pro', 'vsk'];

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vsk-cli-e2e-'));
  const workspace = path.join(root, 'workspace');
  const vaultDir = path.join(root, 'vault');
  const vaultSkills = path.join(vaultDir, 'skills');
  const globalSkills = path.join(root, 'global-skills');
  const codexHome = path.join(root, 'codex-home');

  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(vaultSkills, { recursive: true });
  fs.mkdirSync(globalSkills, { recursive: true });
  fs.mkdirSync(codexHome, { recursive: true });
  const catalog = { skills: {} };
  for (const skill of managedSkills) {
    catalog.skills[skill] = {
      source: `https://github.com/example/${skill}.git`,
      sourceType: 'github',
      sourceUrl: `https://github.com/example/${skill}`,
      downloadUrl: `https://github.com/example/${skill}.git`,
      importedAt: '2026-01-01T00:00:00.000Z'
    };
  }
  fs.writeFileSync(path.join(vaultDir, 'catalog.json'), JSON.stringify(catalog, null, 2));
  fs.writeFileSync(path.join(vaultDir, '.onboarded'), JSON.stringify({
    onboardedAt: '2026-01-01T00:00:00.000Z',
    agent: 'project-only'
  }, null, 2));
  fs.writeFileSync(path.join(vaultDir, 'config.json'), JSON.stringify({
    agent: 'project-only',
    globalSkillsDir: null,
    updatedAt: '2026-01-01T00:00:00.000Z'
  }, null, 2));
  for (const skill of managedSkills) {
    const skillDir = path.join(vaultSkills, skill);
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, 'SKILL.md'),
      `---\nname: ${skill}\ndescription: Managed fixture skill for frontend and testing workflows\n---\n# ${skill}\n`
    );
  }

  fs.writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({
    dependencies: {
      react: 'latest'
    }
  }, null, 2));

  return { root, workspace, vaultDir, vaultSkills, globalSkills, codexHome };
}

function makeEmptyFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vsk-cli-empty-'));
  const workspace = path.join(root, 'workspace');
  const vaultDir = path.join(root, 'vault');
  const globalSkills = path.join(root, 'global-skills');
  const codexHome = path.join(root, 'codex-home');

  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(globalSkills, { recursive: true });
  fs.mkdirSync(codexHome, { recursive: true });

  return {
    root,
    workspace,
    vaultDir,
    vaultSkills: path.join(vaultDir, 'skills'),
    globalSkills,
    codexHome
  };
}

test('read-only commands do not bootstrap a fresh vault', () => {
  const fixture = makeEmptyFixture();

  try {
    const version = runVsk(fixture, ['--version'], { cwd: repoRoot });
    assert.equal(version.status, 0, version.stderr);

    const help = runVsk(fixture, ['--help'], { cwd: repoRoot });
    assert.equal(help.status, 0, help.stderr);

    const doctor = runVsk(fixture, ['doctor']);
    assert.notEqual(doctor.status, 0);
    assert.match(doctor.stdout, /Vault Dir: Missing/);
    assert.match(doctor.stderr, /Run "vsk onboard"/);

    assert.equal(fs.existsSync(fixture.vaultDir), false);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('non-interactive onboarding previews the plan and requires confirmation', () => {
  const fixture = makeEmptyFixture();

  try {
    const onboard = runVsk(fixture, [
      'onboard',
      '--agent', 'codex'
    ]);
    assert.notEqual(onboard.status, 0);
    assert.match(onboard.stdout, /Installation plan:/);
    assert.match(onboard.stderr, /rerun with --yes/);
    assert.equal(fs.existsSync(fixture.vaultDir), false);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('onboarding rejects removed setup modes instead of preserving compatibility branches', () => {
  for (const removedOption of ['--level', '--detect-old', '--auto']) {
    const fixture = makeEmptyFixture();
    try {
      const args = removedOption === '--level'
        ? ['onboard', '--level', 'novice', '--agent', 'codex', '--yes']
        : ['onboard', removedOption, '--agent', 'codex', '--yes'];
      const onboard = runVsk(fixture, args);
      assert.notEqual(onboard.status, 0);
      assert.match(onboard.stderr, /Unknown onboarding option/);
      assert.equal(fs.existsSync(fixture.vaultDir), false);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  }
});

test('interactive onboarding cancellation does not create Vault files', () => {
  const fixture = makeEmptyFixture();

  try {
    const onboard = runVsk(fixture, ['onboard'], {
      env: {
        PATH: path.dirname(process.execPath)
      },
      input: '5\nn\nn\nn\n'
    });
    assert.equal(onboard.status, 0, onboard.stderr);
    assert.match(onboard.stdout, /Onboarding cancelled\. No changes were made/);
    assert.equal(fs.existsSync(fixture.vaultDir), false);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('interactive onboarding can complete a project-only installation', () => {
  const fixture = makeEmptyFixture();

  try {
    const onboard = runVsk(fixture, ['onboard'], {
      env: {
        PATH: path.dirname(process.execPath)
      },
      input: '5\nn\nn\ny\n'
    });
    assert.equal(onboard.status, 0, `${onboard.stdout}\n${onboard.stderr}`);
    assert.match(onboard.stdout, /Onboarding Complete/);
    const config = JSON.parse(fs.readFileSync(path.join(fixture.vaultDir, 'config.json'), 'utf8'));
    assert.equal(config.agent, 'project-only');
    assert.equal(config.globalSkillsDir, null);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('interactive onboarding rejects an invalid agent without writing files', () => {
  const fixture = makeEmptyFixture();

  try {
    const onboard = runVsk(fixture, ['onboard'], {
      env: {
        PATH: path.dirname(process.execPath)
      },
      input: '9\n'
    });
    assert.notEqual(onboard.status, 0);
    assert.match(onboard.stderr, /Invalid agent choice/);
    assert.equal(fs.existsSync(fixture.vaultDir), false);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('onboarding records the selected agent only after required steps succeed', () => {
  const fixture = makeEmptyFixture();

  try {
    const onboard = runVsk(fixture, [
      'onboard',
      '--agent', 'codex',
      '--yes'
    ]);
    assert.equal(onboard.status, 0, `${onboard.stdout}\n${onboard.stderr}`);
    assert.match(onboard.stdout, /Onboarding Complete/);

    const config = JSON.parse(fs.readFileSync(path.join(fixture.vaultDir, 'config.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(fixture.vaultDir, '.onboarded'), 'utf8'));
    assert.equal(config.agent, 'codex');
    assert.equal(config.globalSkillsDir, fixture.globalSkills);
    assert.equal(lock.agent, 'codex');
    assert.equal(lock.findSkillsInstalled, false);
    assert.equal(fs.lstatSync(path.join(fixture.globalSkills, 'vsk')).isSymbolicLink(), true);
    assert.equal(fs.existsSync(path.join(fixture.globalSkills, 'find-skills')), false);

    const doctor = runVsk(fixture, ['doctor']);
    assert.equal(doctor.status, 0, doctor.stderr);
    assert.match(doctor.stdout, /Onboarding: Complete/);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('optional third-party installation failure does not mark onboarding complete', () => {
  const fixture = makeEmptyFixture();

  try {
    const onboard = runVsk(fixture, [
      'onboard',
      '--agent', 'project-only',
      '--install-find-skills',
      '--yes'
    ], {
      env: {
        PATH: path.dirname(process.execPath)
      }
    });
    assert.notEqual(onboard.status, 0);
    assert.match(onboard.stderr, /no security scanner is available/);
    assert.equal(fs.existsSync(path.join(fixture.vaultDir, '.onboarded')), false);
    assert.equal(fs.existsSync(path.join(fixture.vaultDir, 'config.json')), false);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('Git import failures return a non-zero exit code', () => {
  const fixture = makeEmptyFixture();

  try {
    const onboard = runVsk(fixture, [
      'onboard',
      '--agent', 'project-only',
      '--yes'
    ]);
    assert.equal(onboard.status, 0, onboard.stderr);

    const importResult = runVsk(fixture, [
      'import',
      'https://example.invalid/repository',
      '--skill', 'example'
    ], {
      env: {
        PATH: path.dirname(process.execPath)
      }
    });
    assert.notEqual(importResult.status, 0);
    assert.match(importResult.stderr, /Import failed/);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('non-interactive init requires a user-confirmed project type', () => {
  const fixture = makeEmptyFixture();

  try {
    const init = runVsk(fixture, ['init']);
    assert.notEqual(init.status, 0);
    assert.match(init.stderr, /--type is required in non-interactive mode/);
    assert.equal(fs.existsSync(path.join(fixture.workspace, '.vsk', 'skill-profile.json')), false);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('init writes only confirmed project needs to the canonical profile', () => {
  const fixture = makeFixture();

  try {
    const unrelatedAgentDir = path.join(fixture.workspace, '.antigravity');
    fs.mkdirSync(unrelatedAgentDir, { recursive: true });
    fs.writeFileSync(path.join(unrelatedAgentDir, 'skill-profile.json'), JSON.stringify({
      profile: 'unrelated',
      skills: ['do-not-use']
    }, null, 2));

    const init = runVsk(fixture, [
      'init',
      '--type', 'React web application',
      '--capabilities', 'testing, accessibility'
    ]);
    assert.equal(init.status, 0, init.stderr);
    assert.equal(
      fs.existsSync(path.join(fixture.workspace, '.vsk', 'skill-profile.json')),
      true
    );
    const profile = JSON.parse(fs.readFileSync(
      path.join(fixture.workspace, '.vsk', 'skill-profile.json'),
      'utf8'
    ));
    assert.equal(profile.projectType, 'React web application');
    assert.deepEqual(profile.capabilities, ['testing', 'accessibility']);
    assert.deepEqual(profile.skills, []);
    assert.equal(Object.hasOwn(profile, 'recommendedSkills'), false);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(unrelatedAgentDir, 'skill-profile.json'), 'utf8')).profile,
      'unrelated'
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('import reuses only the exact managed source and blocks source conflicts', () => {
  const fixture = makeFixture();
  try {
    const sameSource = runVsk(fixture, [
      'import',
      'https://github.com/example/frontend-design',
      '--skill', 'frontend-design'
    ]);
    assert.equal(sameSource.status, 0, sameSource.stderr);
    assert.match(sameSource.stdout, /already exists in Vault from the same source/);
    assert.match(sameSource.stdout, /Download URL:/);

    const conflict = runVsk(fixture, [
      'import',
      'https://github.com/another/frontend-design',
      '--skill', 'frontend-design'
    ]);
    assert.notEqual(conflict.status, 0);
    assert.match(conflict.stderr, /different source/);
    assert.match(conflict.stderr, /Recorded source:/);
    assert.match(conflict.stderr, /Requested source:/);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('add refuses a Vault folder without catalog metadata', () => {
  const fixture = makeFixture();
  try {
    const init = runVsk(fixture, ['init', '--type', 'test project']);
    assert.equal(init.status, 0, init.stderr);
    const unmanagedDir = path.join(fixture.vaultSkills, 'unmanaged-skill');
    fs.mkdirSync(unmanagedDir);
    fs.writeFileSync(
      path.join(unmanagedDir, 'SKILL.md'),
      '---\nname: unmanaged-skill\ndescription: unmanaged\n---\n'
    );

    const add = runVsk(fixture, ['add', 'unmanaged-skill']);
    assert.notEqual(add.status, 0);
    assert.match(add.stderr, /not registered in catalog\.json/);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('CLI supports isolated install and workspace usage flow', () => {
  const fixture = makeFixture();

  try {
    const version = runVsk(fixture, ['--version'], { cwd: repoRoot });
    assert.equal(version.status, 0, version.stderr);
    assert.match(version.stdout, /vsk version 1\.1\.0/);

    const help = runVsk(fixture, ['--help'], { cwd: repoRoot });
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /init --type <text>/);
    assert.doesNotMatch(help.stdout, /\bdetect\b/);

    const doctor = runVsk(fixture, ['doctor']);
    assert.equal(doctor.status, 0, doctor.stderr);
    assert.match(doctor.stdout, /Vault Dir: OK/);
    assert.match(doctor.stdout, /Profile Valid: No/);

    const init = runVsk(fixture, [
      'init',
      '--type', 'frontend application',
      '--capabilities', 'testing,accessibility'
    ]);
    assert.equal(init.status, 0, init.stderr);
    assert.match(init.stdout, /No skills were selected, downloaded, or activated/);
    assert.match(init.stdout, /0 active by choice/);

    const profilePath = path.join(fixture.workspace, '.vsk', 'skill-profile.json');
    assert.equal(fs.existsSync(profilePath), true);
    const profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
    assert.deepEqual(profile.skills, []);
    assert.equal(profile.projectType, 'frontend application');
    assert.deepEqual(profile.capabilities, ['testing', 'accessibility']);
    assert.equal(Object.hasOwn(profile, 'recommendedSkills'), false);

    const status = runVsk(fixture, ['status']);
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, /Active Skills: None/);

    const addRecommended = runVsk(fixture, ['add', 'frontend-design']);
    assert.equal(addRecommended.status, 0, addRecommended.stderr);
    assert.match(addRecommended.stdout, /1 of 1 selected skills active/);

    const add = runVsk(fixture, ['add', 'python-pro']);
    assert.equal(add.status, 0, add.stderr);
    assert.equal(JSON.parse(fs.readFileSync(profilePath, 'utf8')).skills.includes('python-pro'), true);

    const remove = runVsk(fixture, ['remove', 'python-pro']);
    assert.equal(remove.status, 0, remove.stderr);
    assert.equal(JSON.parse(fs.readFileSync(profilePath, 'utf8')).skills.includes('python-pro'), false);

    const inventory = runVsk(fixture, ['inventory', '--all', '--json']);
    assert.equal(inventory.status, 0, inventory.stderr);
    const inventoryPayload = JSON.parse(inventory.stdout);
    assert.equal(inventoryPayload.skills.some(skill => skill.name === 'frontend-design'), true);

    const validate = runVsk(fixture, ['validate']);
    assert.equal(validate.status, 0, validate.stderr);
    assert.match(validate.stdout, /Vault validation passed/);

    const globalAdd = runVsk(fixture, ['global-add', 'vsk']);
    assert.equal(globalAdd.status, 0, globalAdd.stderr);
    const globalList = runVsk(fixture, ['global-list']);
    assert.equal(globalList.status, 0, globalList.stderr);
    assert.match(globalList.stdout, /vsk \(Linked\)/);
    const globalRemove = runVsk(fixture, ['global-remove', 'vsk']);
    assert.equal(globalRemove.status, 0, globalRemove.stderr);

    const invalidName = runVsk(fixture, ['add', '../evil']);
    assert.notEqual(invalidName.status, 0);
    assert.match(invalidName.stderr, /Invalid skill name/);

    const prune = runVsk(fixture, ['prune']);
    assert.equal(prune.status, 0, prune.stderr);
    assert.match(prune.stdout, /Pruned 1 symlinks/);
    const workspaceSkillsDir = path.join(fixture.workspace, '.agent', 'skills');
    assert.equal(
      fs.readdirSync(workspaceSkillsDir).filter(item => fs.lstatSync(path.join(workspaceSkillsDir, item)).isSymbolicLink()).length,
      0
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('sync reports selected but unavailable skills as incomplete', () => {
  const fixture = makeFixture();

  try {
    const init = runVsk(fixture, ['init', '--type', 'test project']);
    assert.equal(init.status, 0, init.stderr);

    const profilePath = path.join(fixture.workspace, '.vsk', 'skill-profile.json');
    const profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
    profile.skills = ['missing-skill'];
    fs.writeFileSync(profilePath, JSON.stringify(profile, null, 2));

    const sync = runVsk(fixture, ['sync']);
    assert.notEqual(sync.status, 0);
    assert.match(sync.stderr, /Skill 'missing-skill' is not registered in catalog\.json/);
    assert.match(sync.stderr, /Sync incomplete\. 0 of 1 selected skills are active/);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});
