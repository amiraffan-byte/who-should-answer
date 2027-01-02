# Live build

Watch Claude and its helpers build, live: your prompt, each agent, and the code each one just saved.

- `page/index.html`: the page. You sign in with Google, and the database rules let in only the owner.
- `plugin/`: the Claude Code plugin. Its hooks send each step to your own Firebase database.

The plugin needs a file `plugin/writer.json` (see `writer.example.json`) with the login of an account that may only add steps, never read them. This repository is public, so that file is never committed.

What is not sent: the code and file names of Bliss Helper files, the contents of `.env` and key files, and the text of commands (only their short description). Keys and passwords that are found in code are blanked out, but do not rely on that alone.
