# Live build

Watch Claude and its helpers build, live: a group chat between you, Claude and the agents, with the code each one just saved. The newest builds have tabs, and All builds lists the rest and can delete them. The boxes are Agents running, Agent chat, Code builder and Frontend builder, which shows the web page being built.

- `page/index.html`: the page. You sign in with Google, and the database rules let in only the owner.
- `plugin/`: the Claude Code plugin. Its hooks send each step to your own Firebase database.

The plugin needs a file `plugin/writer.json` (see `writer.example.json`) with the login of an account that may only add steps, never read them. This repository is public, so that file is never committed.

What is sent: your prompts, the tasks Claude gives its agents, their reports, Claude's replies, and the code of changed files.

React, Vue and Svelte projects that use Vite are built in memory after a save (`plugin/react.mjs`), so their screen shows too. This needs the project's packages to be installed. Next.js is not supported. For Bliss Helper, only the changed component is shown, with sample data from `Name.preview.tsx` if there is one.

What is not sent: the contents of Bliss Helper data files (anything that is not code), values from `.env` files in a built screen, the contents of `.env` and key files, and the text of commands (only their short description). Keys and passwords that are found in code are blanked out, and so are emails and phone numbers in messages and in Bliss Helper code, but do not rely on that alone.
