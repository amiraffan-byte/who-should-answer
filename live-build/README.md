# Live build (test)

Watch Claude and its helpers build, live: your prompt, each agent, and the code each one just saved.

- `page/index.html`: the page. For this test it runs as a private claude.ai page with a small database.
- `plugin/`: the Claude Code plugin. Its hooks send each prompt, agent start and stop, file read and file change to the page's database. Put your own page's id where `hooks.json` says `PUT-YOUR-PAGE-ID-HERE`. Keep this repository free of real ids, because it is public.

Limits of this test: it works only in sessions that have the `claude-artifacts` connector. Code arrives after each save, not letter by letter.
