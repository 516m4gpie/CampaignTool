import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const AGENTS_DIR = path.resolve(process.cwd(), '.agents/agents');
const VALID_MODELS = new Set(['inherit', 'flash_lite', 'flash', 'pro']);

function parseFrontmatter(markdown: string): {
  frontmatter: string;
  body: string;
} {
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

describe('Dedicated subagent definitions in .agents/agents/', () => {
  it('defines rules_lawyer with pro model, max_concurrent 1, no subagent spawning, forum guidance, and terminate lifecycle', () => {
    const raw = fs.readFileSync(path.join(AGENTS_DIR, 'rules_lawyer.md'), 'utf8');
    const { frontmatter, body } = parseFrontmatter(raw);

    expect(getScalarField(frontmatter, 'name')).toBe('rules_lawyer');
    const model = getScalarField(frontmatter, 'model');
    expect(model).toBe('pro');
    expect(VALID_MODELS.has(model!)).toBe(true);
    expect(getScalarField(frontmatter, 'workspace')).toBe('inherit');
    expect(getScalarField(frontmatter, 'max_concurrent')).toBe('1');
    expect(getScalarField(frontmatter, 'lifecycle')).toBe('terminate_after_lookup');
    expect(getNestedScalarField(frontmatter, 'subagent_tools')).toBe('false');
    expect(getNestedScalarField(frontmatter, 'mcp_tools')).toBe('false');
    expect(frontmatter).toContain('tools:');
    expect(frontmatter).toContain('- view_file');
    expect(frontmatter).toContain('- run_command');
    expect(frontmatter).toContain('prohibited_actions:');
    expect(body).toContain('100+ pages');
    expect(body).toContain('agent-forum');
    expect(body).toContain('forum:rules');
    expect(body).toContain('No coding or file edits');
    expect(body.length).toBeGreaterThan(400);
  });

  it('defines reviewer with flash model, strictly read-only tool group, no subagent spawning, and current-diff scope', () => {
    const raw = fs.readFileSync(path.join(AGENTS_DIR, 'reviewer.md'), 'utf8');
    const { frontmatter, body } = parseFrontmatter(raw);

    expect(getScalarField(frontmatter, 'name')).toBe('reviewer');
    const model = getScalarField(frontmatter, 'model');
    expect(model).toBe('flash');
    expect(VALID_MODELS.has(model!)).toBe(true);
    expect(getScalarField(frontmatter, 'workspace')).toBe('inherit');
    expect(getScalarField(frontmatter, 'max_concurrent')).toBe('1');
    expect(getScalarField(frontmatter, 'lifecycle')).toBe('terminate_after_review');
    expect(getNestedScalarField(frontmatter, 'write_tools')).toBe('false');
    expect(getNestedScalarField(frontmatter, 'subagent_tools')).toBe('false');
    expect(getNestedScalarField(frontmatter, 'mcp_tools')).toBe('false');
    expect(frontmatter).toContain('tools:');
    expect(frontmatter).toContain('- view_file');
    expect(frontmatter).not.toContain('- run_command');
    expect(frontmatter).toContain('prohibited_actions:');
    expect(body).toContain('read-only');
    expect(body).toContain('Current code & data changes only');
    expect(body).toContain('overall project architecture');
    expect(body).toContain('meta-procedures');
    expect(body.length).toBeGreaterThan(300);
  });

  it('provides .agents/SPAWN_ROUTINES.md and AGENTS.md links covering both subagents', () => {
    const routines = fs.readFileSync(
      path.resolve(process.cwd(), '.agents/SPAWN_ROUTINES.md'),
      'utf8',
    );
    expect(routines).toContain('rules_lawyer');
    expect(routines).toContain('reviewer');
    expect(routines).toContain('`Model`: `"pro"`');
    expect(routines).toContain('`Model`: `"flash"`');
    expect(routines).toContain('define_subagent');
    expect(routines).toContain('invoke_subagent');
    expect(routines).toContain('manage_subagents');

    const agentsDoc = fs.readFileSync(
      path.resolve(process.cwd(), 'AGENTS.md'),
      'utf8',
    );
    expect(agentsDoc).toContain('.agents/agents/');
    expect(agentsDoc).toContain('rules_lawyer.md');
    expect(agentsDoc).toContain('reviewer.md');
    expect(agentsDoc).toContain('.agents/SPAWN_ROUTINES.md');
  });
});
