import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const AGENTS_DIR = path.resolve(process.cwd(), '.agents/agents');

function parseFrontmatter(markdown: string): { frontmatter: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(markdown);
  if (!match) {
    throw new Error('Missing YAML frontmatter delimited by ---');
  }
  return { frontmatter: match[1]!, body: match[2]!.trim() };
}

function getScalarField(frontmatter: string, key: string): string | null {
  const re = new RegExp(`^${key}:\\s*(.+)$`, 'm');
  const match = re.exec(frontmatter);
  if (!match) return null;
  return match[1]!.replace(/\s+#.*$/, '').trim();
}

function getNestedScalarField(frontmatter: string, key: string): string | null {
  const re = new RegExp(`^\\s+${key}:\\s*(.+)$`, 'm');
  const match = re.exec(frontmatter);
  if (!match) return null;
  return match[1]!.replace(/\s+#.*$/, '').trim();
}

it('keeps documented lookup and review roles consistent with their tool limits', () => {
  const routines = fs.readFileSync(path.resolve(process.cwd(), '.agents/SPAWN_ROUTINES.md'), 'utf8');
  const agentsDoc = fs.readFileSync(path.resolve(process.cwd(), 'AGENTS.md'), 'utf8');
  for (const command of ['define_subagent', 'invoke_subagent', 'manage_subagents'])
    expect(routines).toContain(command);
  for (const ref of ['.agents/agents/', '.agents/SPAWN_ROUTINES.md']) expect(agentsDoc).toContain(ref);
  const roles = [
    {
      name: 'rules_lawyer',
      model: 'pro',
      lifecycle: 'terminate_after_lookup',
      minLength: 400,
      guidance: ['100+ pages', 'agent-forum', 'forum:rules', 'No coding or file edits'],
    },
    {
      name: 'reviewer',
      model: 'flash',
      lifecycle: 'terminate_after_review',
      minLength: 300,
      guidance: [
        'read-only',
        'Current code & data changes only',
        'overall project architecture',
        'meta-procedures',
      ],
    },
  ];
  for (const { name, model, lifecycle, minLength, guidance } of roles) {
    expect.soft(routines, name).toContain(name);
    expect.soft(routines, name).toContain('`Model`: `"' + model + '"`');
    expect.soft(agentsDoc, name).toContain(name + '.md');
    const { frontmatter, body } = parseFrontmatter(fs.readFileSync(path.join(AGENTS_DIR, name + '.md'), 'utf8'));
    for (const [key, value] of Object.entries({
      name,
      model,
      lifecycle,
      workspace: 'inherit',
      max_concurrent: '1',
    })) {
      expect.soft(getScalarField(frontmatter, key), name + ' ' + key).toBe(value);
    }
    for (const field of ['subagent_tools', 'mcp_tools', ...(name === 'reviewer' ? ['write_tools'] : [])])
      expect.soft(getNestedScalarField(frontmatter, field), name + ' ' + field).toBe('false');
    for (const item of ['tools:', '- view_file', 'prohibited_actions:'])
      expect.soft(frontmatter, name).toContain(item);
    expect.soft(frontmatter.includes('- run_command'), name).toBe(name === 'rules_lawyer');
    for (const phrase of guidance) expect.soft(body, name).toContain(phrase);
    expect.soft(body.length, name).toBeGreaterThan(minLength);
  }
});
