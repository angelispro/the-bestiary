# Changelog

## 0.66.2 (public beta)

A reload is enough from 0.63.0. Made for Foundry 14 with D&D 5e 6, midi-qol 14 and Chris's Premades 2; still runs on Foundry 13.

- **Sight tests work on Foundry 14.** It keeps a token's senses by name, and every "can they see it" check used to answer no. How far a hero's senses reach reads them the same way.
- **Try to recall finds its roll card on D&D 5e 6**, which marks a skill roll differently.
- **Blows read midi-qol 14's damage**, with midi-qol 13's kept as a fallback.
- **Chris's Premades 2's universal actions are not read as a creature's gifts**, whether they came through CAT or its new compendiums.

## 0.66.1 (public beta)

A reload is enough from 0.63.0.

- **Typing /bestiary in chat works again on Foundry 14.** Its chat box hands the line over with formatting round it, so the command was not recognised.

## 0.66.0 (public beta)

From 0.64.1, a reload is enough. The first two need midi-qol, and "Learn from blows" on.

- **What it has done to us.** Each of a creature's attacks that hit a hero gets a small picture on its page, with a tally and the heroes it hit. A power with no attack roll is written when a hero fails the save.
- **What we have tried on it.** The party's spells and powers that call for a save, in two columns: what took hold and what it shook off, and who tried. A condition the creature cannot suffer reads "never takes", once the party has seen it fail to take. No numbers.
- **A quick look at your target.** A player who targets one creature in a fight sees a slip of the book beside it: what the party already knows, what bites deep, what it shook off. Only that player sees it, it goes with the target, and clicking the name opens the page. Each player can turn it off under "Show a slip beside your target".
- Hidden creatures and creatures the party has not met write nothing. A mystery's page keeps it back from the players until you lift it.
- The book saves these a few seconds after the blows, in one go, so a busy round is one save and not ten.
- **Pages no longer go blank when a sheet is gone.** The book now keeps what each creature's sheet says. Delete the creature, or load your book into another world, and its page still reads. Bands the party has not earned stay in the GM vault. Pages whose creature is still in the world are filled in by themselves the next time the GM loads; one whose creature is already gone has nothing to read from.
- **Imported pages come alive.** A page first made from a monster book or a file never showed its creature's facts, picture or type once the party met it. Now it does.
- **One try is one try.** Try to recall and Examine it count once a session for each character, and a reload no longer gives the try back. The session is 12 hours, or until Lorekeeper counts a new one.
- **A roll the GM could not see can be tried again.** The book said so, but the button refused until a reload.
- When the GM takes back a band a roll opened, that character may try the page again.

## 0.64.3 (public beta)

From 0.64.1, a reload is enough.

- **Quicker turns with Lorekeeper on.** Marking the turn panel reads Lorekeeper's shared casebook copy (Lorekeeper 1.83.1 or newer) instead of copying the whole casebook each time.

## 0.64.2 (public beta)

From 0.64.1, a reload is enough.

- **The book's first sound no longer freezes the screen.** It plays through Foundry's own sound engine instead of starting a second one.

## 0.64.1 (public beta)

A reload is enough from 0.64.0.

- **No false alarm on a slow world.** A world that took more than 30 seconds to load could warn that Bestiary could not use the GM vault although the vault was fine. Now the book opens after 30 seconds and fills in when the vault answers; the GM is warned only if it has not answered in three minutes or really fails. When the secrets were already moved, the warning says they are still safe.
- **Book notes without Lorekeeper.** Reading the monster book's notes no longer stops with an error when Lorekeeper is not installed.

## 0.64.0 (public beta)

Relaunch the world once (Return to Setup, then Launch World): this adds a script file.

- **The book as a journal.** The kept journal writes itself: a page for each creature the party has met, changed in place when a band is told, with only what the whole party knows. Opening it opens the book itself, shut on its cover, and a link to one of its pages opens the book at that creature. Turn it off in the Table settings ("Keep the book as a journal").
- **Book covers, in Game Settings.** GM only. "Ready-made" shows every ready-made book with its cover: Wear puts it on for everyone (the book, its journal's name and its cards), Plain or Night picks the pages. "Make your own" gives the steps to make a book of your own, opens the Look page to start one, and loads a look file someone else made.
- **The same words as Lorekeeper.** A page shows what Lorekeeper told the party of a creature, word for word and band by band, a clue at a time: never the whole note early, never a line twice. A band Lorekeeper tells another way (research, a ruling, Tell) opens on the page a moment later. Your own lines on a page stay.
- **Notes found under any name.** A page finds its notes in Lorekeeper's monster book the way Lorekeeper does, so "Bandit, 2nd Form" or "Captain - Bandit" finds the bandit. Pages met before a monster book was corrected get its newest notes once, your own lines kept.
- **Plain words.** What a page reads off a creature's sheet leaves out recharge notes, bonuses and typed-out rules ("Sonic Scream (Recharge 4-6)" is Sonic Scream), and flaws such as Sunlight Sensitivity have their own line instead of being listed as gifts. Misspelt types ("contructs") read right.

## 0.61.0 (public beta)

From 0.60.1, a reload is enough.

- **Autopsy.** When a creature has fallen, its page gives players an **Examine it** button. The first band opens at once; one roll of the skill a recall uses, 5 harder, can open the other two. Each character may examine a kind once a session. It follows the **Players try to recall** setting.

## 0.60.1 (public beta)

- **Looks and monster books are named by style:** Norse, Gothic, The Lich. The help says where a page's lore comes from (Lorekeeper's monster book).
- Install steps with the link to paste.

## 0.60.0 (public beta)

- **GM-only data is safe from the first minute.** In a brand-new world, two modules setting up their GM-only files at the same moment could miss each other's, and one then kept its secrets where players' browsers could read them. Fixed.
- **One build for Foundry 13 and 14.**
- MIT license included, and a README with install, help and license notes.

Earlier versions were private.
