---
name: build-live
description: Use when building or changing a web page, app screen or other frontend, so that the person can watch it grow on their Live build page, with several agents working side by side.
---

The person watches this work on their Live build page. The page shows a step each time a file is saved, so work in many small saves.

1. Save a small shell of the page first: title, colours and an empty place for each section.
2. When the page has three or more separate parts, give each part to its own agent, two to five in all, and start them in the same message. Give each a short plain name such as "Menu builder", its own files, and tell it to touch only its part. For a small change, work alone.
3. You and every agent each keep a to-do list, because the page turns it into bars. Write it first with the task tool (TaskCreate and TaskUpdate, or TodoWrite; load it if it is not there yet). Use 2 to 6 jobs, each named with one or two words, such as Plan, Banner, Menu, Check. Set a job to in progress when it starts and to completed when it is done. Put this in the instructions you give each agent.
4. Tell every agent to use the Write and Edit tools, never the shell, to change files, and to save after each section or component. When two agents share a file, each replaces its own marker comment, and reads the file again if an edit is refused.
5. React, Vue and Svelte with Vite: install the packages before the first component, because the screen cannot be built without them.
6. In a big app that needs a login or live data, a component shows alone. When it needs props or data, save a small `Name.preview.tsx` next to `Name.tsx` with a default export that draws it with made-up sample data. Never use real names, phone numbers or customer records in it. Delete the preview file before you commit.
