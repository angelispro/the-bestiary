# Bestiary entry standard

One file, any number of creatures, pasted into the book. Write it by hand, have an AI write it from the formula the book gives you (Import page, **Copy for your AI**), or paste a Lorekeeper monster voice file as it is: the shape is the same.

## The shape

A JSON object. Each key is a creature's name; each value is its entry.

```json
{
  "Winter Wolf": {
    "aliases": ["the white wolves of the pass"],
    "folk": ["Runs the high passes in packs of three or four, white as the snow it hunts in."],
    "hunters": ["Fire sends it running. Cold it does not feel.", "It knocks a hunter down and the pack closes in."],
    "few": ["The old tales call them the hounds of the Frost Jarl, and say one pack still carries his collar."],
    "rumour": "Shepherds above Frostpeaks lose a flock every winter and blame the white wolves.",
    "group": "beast",
    "size": "lg",
    "picture": "icons/creatures/mammals/wolf-howl-moon-forest-blue.webp"
  }
}
```

Two wrappers are also read, so a file from another tool pastes as it is:

- `{ "entries": { ...the same object... } }`
- `{ "entries": [ { "name": "Winter Wolf", ...the same fields... } ] }`

## The fields

| Field | What it is | Rules |
| --- | --- | --- |
| the key, or `name` | The creature's name | Matches a page in the book by name or by alias, case does not matter. No page yet: a new page by rumour, which fills in when the party meets the creature. |
| `aliases` | What the table calls it | A list. The first becomes the party's name for the page where none is set yet. |
| `folk` | What anyone sees or has heard | One to three short lines. Player-safe. Shown once the party holds Folk. |
| `hunters` | What a hunter or a scholar knows | One to three lines: what hurts it, what it shrugs off, how it fights. Player-safe. Shown once the party holds Hunters. |
| `few` | What only a few know | One to three lines: its gifts, the old tales, the secret. May hold spoilers; shown only once the party holds Few. |
| `rumour` | A tale the party has heard | One line. Shown on the page from the start, before any band. |
| `group` | dnd5e creature type | Lowercase: `beast`, `undead`, `giant`, `monstrosity`, `fiend`, `humanoid`, `aberration`, `celestial`, `construct`, `dragon`, `elemental`, `fey`, `ooze`, `plant`. Only for a page with no sheet; a sheet's own type wins. |
| `size` | dnd5e size | `tiny`, `sm`, `med`, `lg`, `huge`, `grg`. Only for a page with no sheet. |
| `picture` | A picture for the page | A path in the world's files or an `https` URL. Becomes the party's picture. |

Lorekeeper's band names are read as well: `common` for `folk`, `learned` for `hunters`, `secret` for `few`. Whatever the bands are called at your table (Lorekeeper's **What the bands are called**), the file uses these keys.

Every field but the name is optional. Unknown fields are ignored. A line already on the page is not added twice.

## What a paste does

**Check first** shows it before anything is written: which entries join a page already in the book, which make a new page by rumour, how many lines land in each band, and any entry the book could not read. **Put them in the book** then writes it all in one step.

Lines are added to what a page holds. Tick **Replace the lines already there** to make the paste the whole of a page's lore instead.

## Writing for the table

- Short lines. One idea each. The page is read mid-fight.
- Folk and Hunters are what the players are told the moment the band opens, so nothing that spoils a plot goes there. Put that in Few.
- Write in the campaign's voice. The formula the book copies for an AI carries the voice set in Lorekeeper (**Campaign voice**) or in the Bestiary's own setting.
- Say what the stat block cannot: how it hunts, what the folk say, what to do about it. The book already prints the stat block's facts (speed, senses, what hurts it) beside your lines.

## Sharing

A file in this shape is a Bestiary pack. Share it with any table that runs the same creatures; they paste it in the same way. Keep it under a name that says what it covers, such as `frostpeaks-beasts.json`.
