# Subagent Spawn Routines (`.agents/SPAWN_ROUTINES.md`)

This document defines the exact, repeatable routines for the primary agent to register, invoke, coordinate, and terminate the dedicated subagents defined in `.agents/agents/`.

All delegation remains subject to `AGENTS.md` (**Execution budget and delegation**):
- Default to **no subagents** for ordinary self-contained work.
- At most **2 subagents total per iteration**, at most **2 concurrently**, and **1 level of delegation** (neither subagent may spawn further subagents).
- At most **1 `rules_lawyer` or `game_designer` active at any time**; terminate each immediately after its handoff completes.
- Always use `workspace: "inherit"`.

## Harness Registration Note (Verified 2026-11-27)

- Antigravity recognizes `.agents/agents/rules_lawyer.md`, `.agents/agents/reviewer.md`, and `.agents/agents/game_designer.md` by name (calling `define_subagent` with an existing `.agents/agents/` name returns `agent "<name>" already exists`).
- **Standard invocation (new sessions):** Check whether `rules_lawyer` / `reviewer` / `game_designer` appear in `<subagents>` at session start and invoke them directly with `invoke_subagent(TypeName: "rules_lawyer" | "reviewer" | "game_designer", ...)`.
- **Fallback (if `invoke_subagent` returns `not found or not allowed to be invoked`, e.g., in the same session where a new `.agents/agents/*.md` file was just created or on a harness that does not auto-enable file-based subagents):** Register a session-scoped alias (`define_subagent(name: "c1028_rules_lawyer" | "c1028_reviewer" | "c1028_game_designer", ...)` using the exact frontmatter tool flags and Markdown body from `.agents/agents/*.md`) and invoke that alias once. Do not loop retries if blocked by harness policy.

---

## 1. Routine: Spawning `rules_lawyer` (ACKS II Rules Lookup)

Use **only** when the current authorized increment requires verifying ACKS II rulebook mechanics (e.g., Stages 8–13: domain morale, land value tables, taxation, demographics, markets). Do **not** spawn `rules_lawyer` for UI/map-viewer work or when the rule is already verified in `RULES.md` or `agent-forum`.

### Step A — Pre-Flight Checks (Primary Agent)
1. Check `RULES.md` (if present) and run a targeted `agent-forum` search first:
   ```bash
   gh issue list -R 516m4gpie/CampaignTool \
     --label "agent-forum,forum:rules" \
     --state all \
     --search "<mechanic keyword>" \
     --limit 10 \
     --json number,title,labels,url
   ```
   If an already-verified thread answers the question completely, skip spawning `rules_lawyer`.
2. Verify no `rules_lawyer` instance is currently running:
   - Call `manage_subagents(Action: "list")`. If a `rules_lawyer` already exists, reuse it or kill it first—never run two `rules_lawyer` instances concurrently.

### Step B — Invoke `rules_lawyer` (or Register Fallback Alias)
1. Prefer direct invocation if `rules_lawyer` is listed in `<subagents>`:
   - `TypeName`: `"rules_lawyer"`
   - `Role`: `"ACKS II Rules Researcher"`
   - `Model`: `"pro"` *(explicitly authorized by `.agents/agents/rules_lawyer.md` because ACKS II rules require multi-chapter cross-checking)*
   - `Workspace`: `"inherit"`
2. Fallback only if `rules_lawyer` is not yet invokable: read `.agents/agents/rules_lawyer.md` and call `define_subagent`:
   - `name`: `"c1028_rules_lawyer"`
   - `description`: from frontmatter `description`
   - `system_prompt`: full Markdown body of `.agents/agents/rules_lawyer.md`
   - `enable_write_tools`: `true` *(required in Antigravity to grant `run_command` for `gdrive readonly`, `/tmp` PDF text extraction, and `gh issue` forum posts; repository file writes are forbidden by system prompt)*
   - `enable_subagent_tools`: `false`
   - `enable_mcp_tools`: `false`
   Then invoke `TypeName: "c1028_rules_lawyer"` with `Model: "pro"`, `Workspace: "inherit"`.
3. `Prompt` template:
  ```text
  Research the following ACKS II mechanic for C1028 Stage <N>:
  <exact narrow question and formulas/tables needed>

  Context:
  - Relevant homebrew constraints in PROJECT.md: <quote or line numbers>
  - Authorized rulebook Drive IDs in references/: <list only needed PDFs>
  - Check existing agent-forum `forum:rules` issues first.
  - Cross-check both general rules and later exceptions/tables (page x vs page x+100).
  - Record reusable verified/provisional observations in an `agent-forum` issue (labels: agent-forum,forum:rules,status:verified|provisional) without copying large copyrighted passages.
  - Do NOT modify any repository files or spawn subagents. Return the structured handoff brief and stop.
  ```

### Step C — Mandatory Post-Lookup Integration & Termination
1. Receive the structured brief from `rules_lawyer`.
2. **Immediately terminate the `rules_lawyer` subagent:**
   - Call `manage_subagents(Action: "kill", ConversationIds: ["<rules_lawyer_conversation_id>"])`.
3. Primary agent records verified formulas, page citations, homebrew overrides, and any unresolved blockers in `RULES.md`, then implements and tests the code itself.

---

## 2. Routine: Spawning `reviewer` (Focused Bug & Data Audit)

Use after implementing and locally testing a non-trivial **application code, data-model, persistence, or test** increment, **before** creating the final Git commit (or before pushing).

> **When NOT to use `reviewer`:** Because `reviewer` runs on a simpler `flash` model tier, do **not** invoke it to review overall project architecture, project/iteration scope, meta-procedures (`.agents/` definitions, spawn routines, `AGENTS.md` policies), or trivial documentation-only edits. The primary agent owns architecture, scope, and meta-procedural decisions directly.

### Step A — Prepare Scoped Diff Context (Primary Agent)
Because `reviewer` is structurally read-only (`enable_write_tools: false`, no shell access), capture the exact change scope first:
```bash
git status -s
git diff --stat
git diff -- <changed files>
```
*(Keep the diff bounded; for large diffs, pass the changed file list, `git diff --stat`, and key changed hunks so `reviewer` can read the exact files directly with `view_file`.)*

### Step B — Invoke `reviewer` (or Register Fallback Alias)
1. Prefer direct invocation if `reviewer` is listed in `<subagents>`:
   - `TypeName`: `"reviewer"`
   - `Role`: `"Code & Data Reviewer"`
   - `Model`: `"flash"` *(faster/cheaper model tier authorized by `.agents/agents/reviewer.md`)*
   - `Workspace`: `"inherit"`
2. Fallback only if `reviewer` is not yet invokable: read `.agents/agents/reviewer.md` and call `define_subagent`:
   - `name`: `"c1028_reviewer"`
   - `description`: from frontmatter `description`
   - `system_prompt`: full Markdown body of `.agents/agents/reviewer.md`
   - `enable_write_tools`: `false` *(structurally prevents any file modification or shell command)*
   - `enable_subagent_tools`: `false`
   - `enable_mcp_tools`: `false`
   Then invoke `TypeName: "c1028_reviewer"` with `Model: "flash"`, `Workspace: "inherit"`.
3. `Prompt` template:
  ```text
  Review ONLY the current iteration's code, data, and test changes for C1028 (<Stage / Increment name>).
  Do NOT modify any files, review unrelated historical code, or critique overall architecture/scope.

  Changed / added files:
  - <exact absolute file paths>

  Diff summary (`git diff --stat` / key hunks):
  <paste concise summary>

  Focus strictly on concrete local bugs, data/serialization/migration issues,
  calculation boundary errors (NaN/0/off-by-one/double-counting), and missing edge-case tests.
  Return the structured Verdict + Findings report and stop.
  ```

### Step C — Post-Review Integration & Cleanup
1. Receive the structured review report from `reviewer`.
2. Terminate the `reviewer` subagent cleanly:
   - Call `manage_subagents(Action: "kill", ConversationIds: ["<reviewer_conversation_id>"])`.
3. Primary agent evaluates every finding, fixes valid `Blocker`/`Major` issues, re-runs affected tests, and creates the local Git checkpoint.

---

## 3. Routine: Spawning `game_designer` (Historical-Economic Homebrew Design)

Use **only** when an authorized increment requires designing or calibrating a complex **C1028 homebrew ruleset or economic/institutional subsystem** (e.g., medieval human mining & *Bergrecht*, feudal contracts, markets/trade, independent city morale, development mechanics). Do **not** spawn `game_designer` for routine bug fixes, UI work, or straightforward implementation of already-adjudicated rules.

### Step A — Pre-Flight Checks & Input Assembly (Primary Agent)
1. Ensure baseline ACKS II mechanics and Alex Macris's design notes/sources for the relevant subsystem(s) are already extracted (via `RULES.md`, `agent-forum`, or a completed & terminated `rules_lawyer` lookup).
2. Assemble any needed historical / economic-history research dossier (e.g., via primary-agent web research or existing notes) so `game_designer` starts with verified empirical anchors instead of duplicating searches.
3. Verify no conflicting subagent is running and the iteration's total subagent budget (`<= 2` without explicit authorization) has capacity:
   - Call `manage_subagents(Action: "list")`.

### Step B — Invoke `game_designer` (or Register Fallback Alias)
1. Prefer direct invocation if `game_designer` is listed in `<subagents>`:
   - `TypeName`: `"game_designer"`
   - `Role`: `"ACKS II Economic & Homebrew Game Designer"`
   - `Model`: `"pro"` *(explicitly authorized by `.agents/agents/game_designer.md` for multi-system calibration, historical synthesis, and balance modeling)*
   - `Workspace`: `"inherit"`
2. Fallback only if `game_designer` is not yet invokable (e.g., created in the current session): read `.agents/agents/game_designer.md` and call `define_subagent`:
   - `name`: `"c1028_game_designer"`
   - `description`: from frontmatter `description`
   - `system_prompt`: full Markdown body of `.agents/agents/game_designer.md`
   - `enable_write_tools`: `true` *(required in Antigravity solely for Python numerical verification in `/tmp` and reading `/tmp` extracts; repo edits are forbidden by system prompt)*
   - `enable_subagent_tools`: `false`
   - `enable_mcp_tools`: `false`
   Then invoke `TypeName: "c1028_game_designer"` with `Model: "pro"`, `Workspace: "inherit"`.
3. `Prompt` template:
  ```text
  Design a historically grounded, ACKS II-compatible C1028 homebrew subsystem for Stage <N>:
  <exact design scope, setting assumptions, and target mechanics>

  Supplied verified inputs:
  - ACKS II baseline & Macris design methodology (`rules_lawyer` brief + RULES.md): <summary or /tmp path>
  - Historical & economic-history research dossier: <summary or /tmp path>
  - C1028 invariants to preserve (`RULES.md` §3, `PROJECT.md`): <list key invariants>

  Requirements:
  - Explicitly tag every figure/rule with provenance (`[ACKS II Verified]`, `[Historical Anchor]`, `[Design Bridge]`, `[Proposed Homebrew]`).
  - Verify all table math, payback periods, and invariants using Python in `/tmp`.
  - Separate Core Rules from Optional Modules and end with a crisp GM Adjudication Menu.
  - Do NOT modify any repository files or spawn subagents. Return the structured Design Specification and stop.
  ```

### Step C — Mandatory Post-Design Integration & Termination
1. Receive the structured Design Specification from `game_designer`.
2. **Immediately terminate the `game_designer` subagent:**
   - Call `manage_subagents(Action: "kill", ConversationIds: ["<game_designer_conversation_id>"])`.
3. Primary agent critically reviews all math, citations, and ACKS II compatibility, writes/updates the repository homebrew design documentation & `RULES.md` (clearly marking proposed defaults vs. verified rules), publishes reusable findings to `agent-forum`, and presents the **GM Adjudication Menu** before writing application code for unapproved rules.

---

## 4. Budget & Coordination Guardrails

- **Never spawn unnecessarily:** Do not spawn `rules_lawyer` without new ACKS II rulebook lookups, do not spawn `game_designer` when rules are already settled, and do not spawn `reviewer` on pure documentation/design-only iterations.
- **Sequential or bounded use (`<= 2` subagents total per iteration):**
  - *Code implementation iteration:* `rules_lawyer` (if needed, kill upon delivery) -> implement & test -> `reviewer` (kill upon delivery).
  - *Homebrew rules design iteration:* `rules_lawyer` (extract ACKS II baseline & Macris sources, kill upon delivery) -> `game_designer` (synthesize historical + ACKS II design spec, kill upon delivery) -> primary agent integrates docs & forum post.
- **Forum coordination:** Only `rules_lawyer` posts `forum:rules` extraction observations during a rules lookup; the primary agent posts architecture, implementation, and homebrew-design findings (`forum:architecture`, `forum:finding`, `forum:rules` design threads) to avoid duplicate threads.
