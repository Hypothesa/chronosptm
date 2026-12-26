<!-- chronosptm atlas: patch list for the files copied from livegraph 1.0.0, zip supplied by the user on 2026-12-25, sha256 c619132138e3a9ade9527c8f3a037753169977d37338a3fe0e2a4ff1897cdd51, MIT, Copyright (c) 2026 Aditya Mishra. See COPIED.md. -->

# Changes to the vendored viewer

`viewer.js` and `viewer.css` are the zip's `livegraph/viewer/` files. Every later patch to either is listed below, one
line each, as `- viewer.js: what changed and why`, and the file is named in PATCHED of tests/unit/livegraph.test.ts.

- viewer.js: the origin header line; `relayout` takes `opts.layoutKernel` (a function from the seeded layout to a promise of positions: chronosptm's atlas-core force_layout, `src/lib/zen/force.ts`), which runs the layout iterations in place of the viewer's own loop when given; the seeding stays in the viewer, the part after the loop is `settle()`, run at once on the seeded positions and again on the kernel's; a result that comes after the graph changed again is dropped; a kernel that fails is warned about once and the viewer's own loop runs from then on; without the option nothing changes (sha256 after: f601c50c51d3205dbf8786a06d3cfddc7a57e610f668a7fbcdad04a9dfb19bd2)
- viewer.js: the kernel's answer must hold one x, y and z for each node, or it counts as a failure of the kernel (warned about once, the viewer's own loop from then on), where a shorter answer would have written undefined, then NaN, into the positions (sha256 after: 3c66e4586dc4edce74c74563c77964e5ca1277af971b637b7ae34884ebea0c3f)
