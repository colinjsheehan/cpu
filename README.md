# Walk inside the CPU

A 3D processor that runs 9618 assembly one register transfer at a time.

| File | Job |
| --- | --- |
| `src/assembler.js` | Assembly text to memory cells, in two passes |
| `src/cpu.js` | The processor: `next(state)` returns one register transfer and the new state. No graphics |
| `src/layout.js` | Where each register, wire and bus stands |
| `src/view.js` | Draws a state or animates a step (Three.js) |
| `src/board.js` | Scenery: circuit board, chip bases, lid. Shows no CPU state |
| `src/tracks.js` | Draws wires and buses as lanes with light running along them |
| `src/app.js` | Buttons and text |
| `src/program.js` | The example programs, all our own |
| `src/help.js` | The instruction list shown in the editor |
| `src/style.css`, `fonts/` | Epsom colours and fonts |
| `brand/` | The college logo (unaltered) and the author's silhouette. Delete a logo file and the page runs without it. |

Run it: `python3 -m http.server`, then open http://localhost:8000. Test it: `npm test` (no installs needed).

## Checked against
- Cambridge 9618 syllabus 2027 to 2029, version 2, sections 4.1 to 4.3. Every instruction in the 4.2 and 4.3 tables is included.
- Fetch notation: Paper 1 mark schemes O/N 2021 (11, 13), M/J 2022 (13), M/J 2023 (13), O/N 2023 (13), M/J 2025 (13).

## Choices the syllabus leaves open
1. The wording of the execute steps, such as `MAR ← [CIR] address` and `[MAR] ← [MDR]`.
2. Programs start at address 100 and memory has 20 locations.
3. Numbers are 16-bit two's complement. A result that does not fit stops the program. LSL and LSR work on 8 bits, as exam questions usually do, so a bit pushed off the end is lost. A number that does not fit in 8 bits stops the shift with a message.
4. Memory shows assembly text, not the binary a real computer would hold.
5. The PC is incremented straight after `MAR ← [PC]`. The M/J 2025 (13) mark scheme accepts them together.
6. LDM, LDR, CMP and the shifts take B and & numbers as well as #. The syllabus shows only # for them.
7. In LDX, the address and the IX are added in the ALU.
8. The syllabus names relative addressing but its table has no instruction that uses it, so it is not here.

Three.js 0.180.0 (MIT) is in `vendor/`, with the add-ons for glow, reflections and rounded boxes in `vendor/addons/`.

The page lowers its own drawing quality on a slow device. Add `?draw=0` (everything on) to `?draw=3` (plainest) to the address to fix it. Spectral (SIL OFL) is in `fonts/`.
