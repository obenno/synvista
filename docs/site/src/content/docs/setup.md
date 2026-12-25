---
title: Install local Node packages
description: Build the six SynVista npm packages from a matching checkout and install them in a separate directory for the CLI, browser, Node and MCP examples.
---

Build the preview locally for the CLI, TypeScript, Node or MCP quick start. For R or Shiny, go directly to [R installation](r.html#install-synvista).

## Prerequisites

Use the [SynVista checkout](https://github.com/obenno/synvista) that built this guide. For a shared preview, ask the provider for its commit. Use Node 24, npm 11, a POSIX shell with `mktemp`, and write access to the checkout and a temporary directory. Allow access to third-party npm dependencies or use a populated cache. You need no SynVista registry credentials. Public npm and R-universe distribution await approval.

## Build and install the preview

1. Run these commands at the repository root. The build creates the package files for all six workspaces.

   ```sh
   npm ci
   npm run build
   ```

2. Install all six archives together outside the checkout so dependencies resolve to the same build. Use a fresh directory with no unrelated data.

   ```sh
   work=$(mktemp -d)
   npm pack --workspaces --pack-destination "$work"
   cd "$work"
   npm init -y
   npm install ./*.tgz
   pwd
   ```

3. Keep this shell open in the directory printed by `pwd`. Check that `node_modules/.bin/synvista` exists. Save the downloads for your chosen task in this directory.

## Choose an example

Run the [CLI pipeline](quick-starts.html), [draw a TypeScript chart](typescript.html), [count pairs in Node](counts.html) or [start a local MCP client](mcp.html).
