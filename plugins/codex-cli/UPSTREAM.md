Based on @deepseek-ai/dsh-subagent-codex 0.2.2-rc.5, installed official npm distribution.
Original repository: https://github.com/deepseek-ai/deepseek-harness
Original directory: packages/subagent/subagent-codex
License: MIT, original LICENSE retained. This fork is personal, not an official DeepSeek release.
Wire protocol, permission handling, lifecycle and authentication are inherited unchanged.
The original one-shot delegation is retained. A separate chat adapter uses native Codex threads and Harness model/preset registries.
The @openai/codex dependency and bundled-runtime fallback have been removed.
Version 1.0.0 adds local CLI discovery, a catalog and selection panel, and compatibility checks. The historical patch documents the initial fork. Current sources are in src/.
