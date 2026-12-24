# First-load JavaScript, v1 and this site, 2026-12-24

The two figures /v1 shows (REQ-CNT-09). Both are production builds made on the same PC, and both were measured the same way: every script the home page's prerendered HTML names, leaving out scripts for old browsers (nomodule), each file gzipped at level 9 and added up. 1 KB is 1,024 bytes.

| Build | Scripts | Gzip | Before gzip |
| --- | --- | --- | --- |
| v1, home page | 22 | 631.4 KB | 2,149.5 KB |
| This site, home page | 13 | 193.9 KB | 617.1 KB |

v1 was built from its last commit in a copy outside this repository that holds no environment file. On this site the 3D, the scroll motion, the menu, the palette and the analytics load after the first content and are not in the figure; the 3D payload is in 2026-12-23-payload.md. Scripts either page asks for later are not counted for either.
