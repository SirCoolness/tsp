# The TSP skill

An agent skill for writing, reading, checking, showing and building from TSP (Type-Safe Prototyping). It follows the Agent Skills format, so any harness that reads skill folders can use it.

## In this folder

- `SKILL.md`: what the agent follows first: the role of the language, when to write it, and the rules for a design. Its description says when the skill is picked
- `language.md`: a tour of the core of the language, each part with an example
- `house-rules.md`: the form TSP is written in wherever it allows two
- `start-visually.md`: from a first design to a site the user clicks through
- `editors.md`: what the language server serves, and each editor's plugin
- `install.md`: installing, the two release channels, and updating
- `spec.md`: the language in full
- `RULES.md`: the block to add to a rules file, for a harness that reads no skill folders
- `VERSION`: the release this copy came from
- `README.md`: this list

## In the repository

- `spec.md`, `house-rules.md` and `VERSION` are not here: `scripts/build-skills` generates them, the first two from `docs/spec.md`, so they can't drift from it
- `scripts/build-skills <version> <outdir>` builds one archive per harness, each with this folder and that harness's own `INSTALL.md` and `install.json`. The release pipeline runs it
- every `tsp` example in these files is parsed by `go test ./internal/index` (`TestSkillBlocksParse`)

## Installing it

- with an agent: `INSTALL.md` at the root of https://github.com/SirCoolness/tsp, as `docs/install-prompt.md` says
- by hand: unpack the archive for your harness from a release, and follow the `INSTALL.md` inside it
