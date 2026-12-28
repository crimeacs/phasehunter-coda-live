# For agents working here

Read [KNOWLEDGE.md](KNOWLEDGE.md) first. It lists what already worked, what failed and which data are safe to use.

- The site is static and published from `main`. Run `python3 tests/listen.py` before pushing.
- Keep the wording plain. A flag is "possible". Count recordings, not animals.
- Every sound needs a row in `assets/sounds/SOURCES.md` with its maker and licence. Orcasound audio is CC BY-NC-SA 4.0.
- `detector/` is a frozen copy for repeating studies. Do not edit it; its weights are CC BY-NC-SA 4.0. The detector and vote services live elsewhere. Do not call `/detect` or cast votes from tests. Use the saved replies in `tests/`.
- When you learn something that would change how the next person works, add it to `KNOWLEDGE.md`, with the number and how it was measured.
