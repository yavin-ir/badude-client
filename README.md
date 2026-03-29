# Badude Client

Badude Client is the native reader application for the Badude DNS tunnel.

This repository contains:

- the Tauri application shell
- the React reader UI
- the Rust DNS tunnel client
- desktop/mobile packaging configuration

The server and protocol reference implementation live in the sibling [`badude`](../badude) repository.

## Install

```bash
npm install
```

## Development

```bash
npm run tauri:dev
```

The client reads and writes the same desktop settings file used by the compatibility launcher:

```text
~/.badude/settings.json
```

## Build

```bash
npm run build
npm test
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri:build -- --debug
```

## Layout

```
badude-client/
├── src/                 # React application
├── src-tauri/           # Native shell, transport, packaging
├── package.json
└── vite.config.ts
```
