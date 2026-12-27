# PowerFx XML Tools

Power Fx syntax highlighting, function completion, and parameter help in worksheet `<Formula>` elements and `<Value>` elements inside `<Variable>` nodes.

## Features

- Power Fx TextMate grammar for worksheet formulas and variable values
- PAC CLI formula-reference function completion with parameter snippets and signature help
- XML tag completion for Worksheet/Cell/Formula/etc.
- Power Fx suggestions only inside worksheet `<Formula>` text or a worksheet variable `<Value>`

## Usage

1. Clone this repo.
2. Run `npm install`.
3. Press `F5` in VS Code to launch the Extension Development Host.
4. Open one of your `Integration` sample XML files.
5. Place the cursor inside a worksheet `<Formula>` or a `<Value>` inside `<Variable>` and start typing Power Fx.

This repository provides a VS Code extension; it does not include a native JetBrains Rider plugin.

## Packaging

```bash
npm install -g @vscode/vsce
vsce package
