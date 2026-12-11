# Install TSP with your agent

Paste this to your coding agent:

```
Download https://github.com/SirCoolness/tsp/releases/latest/download/INSTALL.md to a file with curl, read the whole file, and follow it to install TSP. Ask me wherever it says to ask.
```

The agent finds your harnesses, machines and editors, asks what to install where and from which release (the stable one, or nightly), and reports what it did and how to undo it. Before you answer it only looks: it stages the release's two helper scripts in a temp folder, and writes nothing else.

If that download fails (the repository is private to you, or its first stable release isn't out), paste this instead:

```
Read INSTALL.md at the root of the repository github.com/SirCoolness/tsp, on its main branch: clone it, or fetch https://raw.githubusercontent.com/SirCoolness/tsp/main/INSTALL.md to a file with curl.
Read the whole file and follow it to install TSP. Ask me wherever it says to ask.
```

- TSP installs from a release: the binary, the skill and the editor plugins are files of one, each checked against its `checksums.txt`. The second prompt reads only the instructions from the main branch. With no release published yet there is nothing to install, and the agent will say so: wait for one
- "to a file with curl" matters: an agent's web tool may hand it a summary of the page, and the install needs the exact commands
- by hand, without an agent: download the skill archive for your harness and `checksums.txt` from a release, check the archive's SHA-256 against its line in `checksums.txt`, unpack it, and follow the `INSTALL.md` inside it
