// Imported first by the node tests that build geometry. It puts the look they build under in the page's address, which
// src/util.js reads when it loads: the page's default look, or the one named in PP_STYLE (low, smooth, toon, paint):
//   node tests/rear.mjs                 the default look
//   PP_STYLE=low node tests/rear.mjs    the plain look
globalThis.location = { ...(globalThis.location ?? {}), search: process.env.PP_STYLE ? `?style=${process.env.PP_STYLE}` : '' };
