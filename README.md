# Bestiary

A monster book for the players, for Foundry 13 and 14, dnd5e 5 and 6.

Every creature kind the party has met gets a page, and the page fills in as they learn.

## What it does

- **Met.** A creature goes in the book once a player's token can really see it in a fight: portrait, where, when, how many.
- **Learned.** Each page has three bands, Folk, Hunters and Few, read from the stat block in plain words. A fight opens
  Folk; a Lorekeeper Size Up, a player's recall roll or the GM's **Tell them** opens the rest.
- **Slain.** A kill goes to the character who struck the blow. With midi-qol the book keeps the weapon, the damage and the
  round, from a player's own computer too. A character dropping is a fall.
- **Our notes.** Players write what they think of a creature; the GM stamps each note true or not so.
- **For the GM.** Keep a creature a mystery, hide it, fold two pages into one, post a bounty, or take a mistake back.
- **The table's moments.** A small book rises on every screen when the party meets something new, and a page of the
  fight rises when an encounter ends. Each player picks Everything, Marks only or None.
- **Moments on the map.** A first meeting is a lantern finding the creature and throwing its shadow; a kill drains the
  creature to ink that streams into a book, which snaps shut. Only on tokens each screen can see, never with a name.
- **Looks.** Ready-made looks (Norse, Gothic, the Lich's, a scholar's field notes, a clean folio), or build your own on the Look page.

The full list is in [docs/features.md](docs/features.md).

## Install

1. On Foundry's setup screen, open **Add-on Modules**, press **Install Module**, and paste this into **Manifest URL**:
   `https://github.com/angelispro/the-bestiary/releases/latest/download/module.json`
2. Launch your world, open **Manage Modules**, turn on Bestiary, and save.

## First night

1. As GM, turn the module on and reload. A short welcome explains the book once; reopen it from **How the book
   fills** in the book window's menu.
2. Press the book button on the token controls (or B). With Lorekeeper on, the book offers the look of the style you picked there;
   change it on the Look page.
3. Run a fight as usual. Creatures go in the book as the players see them; kills and Size Ups fill the pages.
   The defaults suit most tables.

## Use

- The book button on the token controls, or `/bestiary` in chat, opens the book for anyone.
- Settings sit in Foundry's Configure Settings under Meeting, Learning, Fights and The table. Three quick setups at the
  top (All on, Lighter, Like before) tick the boxes for you.
- Each player's own settings (Configure Settings, the per-client part):

  | Setting | Default | What it does |
  | --- | --- | --- |
  | Show book moments on the map | On | The lantern on a first meeting and the ink into the book on a kill. Motion set to None, or reduced motion, turns them off too. |
  | Open the book to fit my screen | On | The book opens as large as your screen allows. |

- The GM's client writes the book. Players' notes and names go to the GM over the socket, so a GM must be online for
  them. The GM's client checks every ask against who Foundry says sent it, and does only what a player may do.
- **Where the book lives (0.58.0, the GM vault).** Foundry sends every world setting to every player's browser, so the
  book's setting now holds only what players may see. The GM-only parts live in a JSON file with a random name in
  `worlds/<world>/kit-vault/` on the server, which only a GM's screen reads and writes (players cannot browse the
  server's files): the real name and picture behind a mystery or a sound, hidden pages, pages known only from a kill
  nobody saw, hidden bounties and their cover names, the GM's notes, kills nobody saw, and lore of a band the party has
  not earned. The safety copy kept before Load a whole book or Replace lives there too.
  - The first time the active GM opens the world on 0.58.0, the book moves itself: the vault is written and checked
    first, then the setting is cut down to the safe copy. A second GM reads the vault again whenever the book changes.
  - The vault needs a GM whose role may upload and browse files (Foundry's default). Without that, the book works as
    before, whole in the setting, and the GM is warned once. A vault that is only slow (a heavy world) is waited for up to three minutes before the GM is warned, and once the book was moved the warning says the secrets are still safe.
  - What it cannot hide: Foundry also sends every actor, token, journal and chat message (GM whispers too) to every
    player. A mystery's own sheet, with its real name and art, is still readable there, and so is anything another
    module puts in a whisper. A player who opens the browser console can read those. Keep real secrets out of sheets
    the players can reach.
  - Since 0.58.1 Bestiary's own whispers carry only what players may see, and a second GM's changes to the book go
    through the vault: the change is put there under a one-time key, only the key goes over the module socket, and the
    writing GM reads it, makes it and clears the key. A second GM without upload and browse rights sends changes over
    the socket as before and is warned once.

### For other modules

An actor or token with the flag `flags.the-bestiary.notCreature: true` is never treated as a creature: no meeting,
kill card or page. Set it on things a module puts on the map that only look like creatures (wall sections, objects).

## Beta, help and license

Runs on Foundry 13 and 14, dnd5e 5 and 6.

This is a public beta: back up your world before you install it. Bestiary was built with a lot of help from an AI assistant, code and words both. Report a problem on the repository's Issues page with your Foundry and dnd5e versions and any red lines from the console (F12).

Code under the MIT license (see LICENSE); the bundled fonts are under the SIL Open Font License (assets/fonts/OFL.txt). Bestiary is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
