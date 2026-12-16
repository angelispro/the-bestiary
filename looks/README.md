# Looks for Bestiary

Twelve looks that ship with the module. On the book's **Look** page (GM only), the **Ready-made looks** list wears any of them in one press, and every player's book follows. The same files also load with **Load a look from .json**, for sharing. Their pictures and fonts ship inside the module, so they work on any server the module is installed on.

Each book comes in its own style, and in a plain version with the same materials and the book's usual layout. The Hunters' Log and the Ledger also come with dark pages.

**The Hunters' Log** (Raiders of the Serpent Sea)
- `norse-log.json`: carved. Smoked hide vellum in a ringed-seal cover, round portraits in an iron ring, wooden band tags, interlace bands along the top and bottom margins, names in red ochre, brand-cut stamps.
- `norse-log-plain.json`: the same materials in the book's usual layout, with birch-bark tags and rawhide thongs on the portrait.
- `norse-log-night.json`: charcoal hide pages with bone-white print in pale ash boards.

**The Ledger of the Mists** (Curse of Strahd)
- `gothic-ledger.json`: ledger. Ash paper in black leather, names in old printed small capitals with a red first letter, an oval portrait in grey, a red double margin line, a wax seal for SLAIN, "Attested" and "False" stamps.
- `gothic-ledger-plain.json`: the same materials in the book's usual layout, with black-edged tags.
- `gothic-ledger-night.json`: black pages with silver print in oxblood leather.

All three Ledger looks move in wax and ink: the SLAIN seal drips and presses, and new writing goes on red and dries to black.

**The Lich's Pages** (Vecna: Eve of Ruin)
- `vecna-pages.json`: bone, on dark pages. A painted cover of slate-blue leather with a silver orrery of the planes, split by a crack. Night paper with bone-white print, finger bones down each outer edge, a left hand at the head of the margin, headings and the first letter on bone plaques, the portrait under a bone arch, a hand pressed in violet wax for SLAIN, "Kept" and "A lie" stamps. The index is headed "What you have survived, so far".
- `vecna-pages-plain.json`: the same materials in the book's usual layout.

Both move in wax and ink, like the Ledger.

**Field Notes** (the Wandering Scholar, for every other campaign)
- `scholar-notes.json`: quarto. A painted cover of waxed canvas with brass corners and a riveted leather label. White wove pages inside a thick-and-thin frame, running heads in spaced capitals, red capitals for headings, the portrait as an engraved plate in grey with its number and where it was drawn, a blue library stamp for SLAIN, "Verified" and "Disproved" stamps.
- `scholar-notes-plain.json`: the same materials in the book's usual layout.

**The clean folio**
- `clean-folio.json`: folio. Bright white pages in navy cloth, spaced capitals, flat tags in each band's colour, square portraits, no props.
- `clean-folio-plain.json`: the same in the book's usual layout, with flat grey tags.

A look file holds only what differs from the book's own look (see the Look page). Make your own by changing one of these, or by pressing **Save the look as .json** after setting the page up. The pictures are drawn by `tools/make-looks.py`.
