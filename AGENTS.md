# C1028 — Agent Instructions

## Purpose and scope

This is a local, single-user GM application for an ACKS II campaign with homebrew rules. Its long-term goal is an interactive, multiscale political hexmap with domain management, demographics, taxation, and eventually markets and economic simulation.

The long-term vision is context, not authorization to implement future features. **Implement only the increment requested by the user.** Keep the application usable after every increment. Prefer small, additive changes to broad rewrites.

## Execution budget and delegation

- Default to one primary agent and no subagents.
- Delegate only when a distinct research, implementation, or verification task materially benefits from it. Without explicit authorization, use at most two subagents in total per iteration, at most two concurrently, and one level of delegation. Subagents must not delegate further.
- Prefer cheaper/faster models for routine bounded tasks when model selection is available. Give each subagent a narrow task and only the necessary context. The primary agent owns integration and verification.
- These are behavioral limits, not claims about harness-enforced settings. Respect stricter runtime limits if present. Do not invent token budgets, model names, or unsupported configuration parameters.
- Read targeted files and relevant sections, not the entire repository or rulebook by default. Avoid duplicate research, unnecessary tool calls, excessive logging, and repeated full-context reviews.
- Do not use autonomous swarms, unbounded retry loops, or open-ended optimization. After two unsuccessful attempts to resolve the same substantive blocker, reassess; if a focused alternative is not evident, report the blocker.
- Ask before expanding scope, undertaking expensive experiments, or making major architectural changes not required by the current task. Never proceed to the next roadmap item automatically.

## Standard iteration routine

1. Inspect the current repository, Git status, relevant documentation, and existing tests. Preserve unrelated user changes.
2. Define a short implementation plan and acceptance criteria proportional to the task. For ordinary small changes, proceed directly; for substantial or irreversible changes, obtain approval first.
3. Implement the smallest coherent increment. Reuse existing code and conventions.
4. Add focused tests and run relevant existing tests. Verify the affected user workflow where feasible. Fix regressions introduced by the increment.
5. Update only documentation affected by the change. Create a local Git checkpoint containing the iteration's changes after verification; do not commit unrelated changes, secrets, or private reference books. Do not push without authorization.
6. Report implemented behavior, test results, assumptions, known limitations, and checkpoint identifier if available. State what remains unverified. Suggest at most one next increment and stop.

## Engineering principles

- Favor simplicity, readability, responsiveness, and maintainability over enterprise architecture. No cloud services, accounts, or distributed infrastructure unless requested.
- Preserve existing functionality and campaign data. Do not silently change established algorithms, rule interpretations, defaults, or public interfaces.
- Avoid unrelated refactoring, speculative abstractions, unnecessary dependencies, and placeholder implementations masquerading as completed features.
- Keep geographic geometry, political entities, simulation calculations, persistence, and UI concerns sufficiently separate to allow independent evolution. Introduce abstractions only when useful to current work.
- Use stable identifiers for persistent entities. Keep one authoritative representation of each fact; calculate derived totals rather than maintaining divergent copies.
- Make rule coefficients configurable when implementing the relevant mechanic. Support GM overrides without silently overwriting underlying data.
- Treat save data as valuable. When changing its format, provide migration or explicit compatibility handling and test preservation. Do not destructively modify original maps or reference materials.
- Use deterministic tests for calculations and seeded randomness when introducing stochastic simulation. Never claim a test passed unless it was actually run successfully.
- Keep the application locally runnable. Document changes to setup and dependencies. No new infrastructure solely to support a future feature.

## Domain-specific invariants

Apply these when the corresponding features are implemented; they do not require implementing them in advance.

### Geography and politics

- The original drawn map is the geographic reference. Default hex resolution is 6 miles, with 3-mile and 1-mile alternatives. A domain can be as small as a single 1-mile hex.
- The resolutions describe one world, not independent datasets. Regular hex grids at these scales do not nest exactly. Do not assume a simple parent-child tiling. Switching resolution must not duplicate or destroy population, territory, or resources. Document the spatial representation and aggregation method when implemented.
- Settlements and features may have precise map coordinates, and multiple settlements may occupy one hex.
- Distinguish domain ownership, landownership, political jurisdiction, feudal allegiance, and rights to revenue where relevant. One ruler may hold several domains or titles. Vassalage may depend on the title or domain rather than solely on the person.
- A change in political allegiance need not transfer estates. Distinguish a ruler's direct income from the gross income of subordinate territories.

### Demographics and homebrew rules

- Use families/households as the primary unit for ACKS II domain mechanics. Population density assumptions should be configurable; C1028 uses higher, medieval-inspired densities than default ACKS II.
- Serfdom has four categories: full serf, 2/3 serf, 1/3 serf, and free peasant. Their effective freedom weights are respectively 0, 1/3, 2/3, and 1.
- The freedom-related domain morale modifier is +0 below 1/3 effective freedom, +1 from 1/3 to below 2/3, and +2 at or above 2/3, using the family-weighted average. Use exact thirds provisionally; do not introduce arbitrary serfdom percentages unless requested. For the four categories, integer freedom weights 0, 1, 2, 3 permit exact comparisons. Do not assume a zero-family domain has a defined average.
- Full serfs use baseline ACKS II peasant obligations. Partial serfs and freeholders have reduced obligations. Exact revenue coefficients remain unspecified; do not invent them or assume every tax scales identically with serfdom.
- Ecclesiastical estates receive their own peasants' obligations instead of the secular lord. These families are functionally freeholders relative to the secular lord. Whether and how they enter a particular domain's morale calculation requires confirmation. Ecclesiastical institutions may also exercise territorial authority and owe feudal obligations.
- Mines and quarries have associated families and specialized income rules. Their families are part of the overall peasant population, not additional population. Whether ordinary dues apply alongside specialized income is to be established from the rules and homebrew decisions.
- Keep rural and urban population accounting explicit. Avoid double counting when aggregating across holdings, settlements, hexes, and domains.
- Higher morale affects the probability of population growth under ACKS II. Do not substitute invented growth formulas for the rules.

### Rules and simulation

- Explicit user-specified homebrew overrides baseline ACKS II. Use supplied rulebooks for the remaining game mechanics. Do not silently substitute rules from ACKS I or other game systems.
- When implementing a calculation, record its source, edition, page where available, assumptions, and relevant homebrew changes in `RULES.md`. Distinguish verified rules from proposed defaults. Ask or record a blocker if a material rule is missing or ambiguous.
- Make calculated results inspectable: inputs, modifiers, formula, and recipient where relevant. Preserve GM control over stochastic outcomes and time advancement.
- Markets, supply and demand, production, transportation, trade, and monthly simulation are prospective features, not current implementation requirements unless requested.

## Project documentation

Read `PROJECT.md` for the fuller vision when it exists. Read or update other documents only as relevant:

- `ARCHITECTURE.md`: actual architecture and significant design decisions.
- `ROADMAP.md`: completed features and proposed future increments.
- `RULES.md`: verified mechanics, homebrew overrides, and unresolved rule questions.
- `CHANGELOG.md`: concise iteration history.
- `README.md`: installation, launch, and testing instructions.

Do not create empty documents or duplicate the same information across files merely to satisfy this list. Keep documentation compact and accurate. Store original maps, rulebooks, and other private reference materials separately from source code; exclude them from Git by default.

## Completion standard

An iteration is complete when its authorized acceptance criteria are met, existing relevant functionality is preserved, appropriate verification has been performed, and the application is runnable. If any of these conditions cannot be satisfied, report the exact limitation rather than presenting the iteration as complete. Stop and wait for the next user instruction.

## Development Environment

- Development should preferably take place inside Antigravity's cloud-based Remote Agent environment.
- The user's local operating system is Windows.
- Do not assume Python, Node.js, WSL or other development tools are installed locally.
- Install project dependencies within the remote development environment as necessary.
- Use GitHub for source control and development checkpoints.
- The finished application should be easy to launch on Windows without WSL.
- Eventually, provide a standalone Windows executable or another simple distribution mechanism.
- Document development, testing and distribution requirements.
- Do not introduce paid cloud infrastructure without explicit authorization.