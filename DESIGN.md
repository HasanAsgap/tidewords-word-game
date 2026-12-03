# TIDEWORDS — Design Notes

## The idea in one paragraph

TIDEWORDS is a small word game played on a five-by-five grid of
letters. You trace words through neighbouring tiles, the way you would
in any letter-grid game, and every word you find scores points. What
makes it different is the sea. A tide rolls in on a timer and swallows
the two bottom rows, carrying those letters away and dropping fresh
ones from above. You cannot simply sit on a good board and mine it at
leisure: the board itself is always draining away beneath your fingers,
and the only way to hold the water back is to keep spelling well. The
whole game is that tension — a familiar, comfortable word hunt played
against a clock that eats the board.

The game is deliberately small. One grid, one two-minute round, no
menus to get lost in, no modes to unlock. Everything a player needs to
understand is visible on the screen in front of them: the letters, the
timer, the tide, and the score. The design goal was a game that a
stranger could pick up in ten seconds and still be thinking about
three rounds later.

## Why the tide changes the wordplay

In an ordinary grid game, the clever move is usually to find the
longest word or the highest-value letters. Here, the clever move is
often about *where* the word sits. Letters near the bottom of the grid
are living on borrowed time — the next wash will take them — so a word
that uses the bottom rows is worth more than its points: it is a
rescue mission. Letters near the top are safe for now, but every wash
pushes them one step closer to the water. That single spatial fact
turns every board into a small puzzle: which words do you grab now,
which letters do you protect, and which do you simply let go?

The tide also changes the rhythm of play. Most of the round is a
steady hunt for words, and then, every so often, the warning appears
and the pace sharpens — you have a few seconds to grab whatever you
can from the bottom rows before they disappear. That ebb and flow,
calm water followed by a scramble, is the heartbeat of the game. A
round that was only a scramble would be exhausting; a round that was
only calm would be dull. The tide alternates the two for you.

## The board

The board is five rows by five columns, twenty-five tiles. Each tile
shows one letter and, in a small corner, the points that letter is
worth. Words are formed by dragging or tapping through adjacent
tiles, including diagonals, so any tile can reach any of its eight
neighbours. A word needs at least three letters. The letter Q appears
as a two-letter Qu tile worth ten points — a deliberate nod to the way
Q behaves in real word games, where it almost always travels with a U.

The letters on the board are a spendable resource. When a word is
accepted, the tiles it used vanish and replacements tumble down from
the top edge, so the grid never sits still. A good board can be
drained by your own success: spell three strong words in a row and
half the letters you were planning around are gone, replaced by
strangers. That turnover is the second engine of the game, after the
tide. Between the two of them, no two moments of a round ever look
alike.

Every board is checked before play begins. There are always at least
eight vowels on the grid, and always several words of four letters or
more waiting to be found. A board that cannot be played is not a
challenge, it is a dead end, and the game refuses to deal one. Rare
letters are rationed as well: Qu, Z, J and X appear at most once each,
and no board carries more than three of them between them, so the
high-value tiles stay special instead of flooding the grid.

## The tide

The tide arrives on a timer. At the start of a round it comes every
fifteen seconds; as the round wears on it quickens, arriving every
twelve seconds once forty seconds have passed, and every ten seconds
once eighty seconds have passed. The quickening never happens in the
middle of a countdown — the interval only changes when a wash resets
the clock — so the tide bar never stalls or jumps, and every speed-up
is announced with a short note and a rising sound cue.

Five seconds before a wash, the game warns you. A banner appears and
a wave crest rises over the bottom two rows, sitting in the gap
between the third and fourth rows, so you can see exactly which
letters are about to go under. The clock freezes while the wash
itself plays out, so you are never robbed of time by the animation.

When the wash comes, the bottom two rows sink away and fresh letters
drop from the top. Everything above the water slides down to fill the
space. If the wash was not earned off — if no rescue word was played
since the last wash — it snaps the active combo chain in two. The
tide is not decoration. It is the opponent, and it punishes a player
who stops spelling.

## The golden letter

One tile on the board is golden. Any word that uses it scores triple.
The golden tile is the single most valuable object in the game, and
the design treats it that way: it is always visible, always tempting,
and always at risk.

After a golden word is scored, the gold moves on. A fresh tile is
chosen, the new golden tile pulses for a second so your eye catches
it, and the old one goes back to being an ordinary letter. You can
never park on one golden tile and farm it forever. A rescued tide and
a called tide also pick a new golden tile, which keeps the gold in
motion through the whole round.

Where the golden tile sits matters as much as what it is. A golden
tile in the two bottom rows is in the wash zone: if the tide comes and
nobody has rescued it, the gold is swept away with the row and no
replacement is offered. A golden tile in the safe rows above the water
simply rides the wash down a couple of rows and keeps shining. That
difference is deliberate. It turns the golden tile from a passive
bonus into a small decision you can read off the board at a glance:
is the gold safe where it is, or do I need to use it, rescue it, or
anchor it before the water takes it?

## Rescue words and anchors

Spelling well is how you fight the tide. A long word — five letters
or more, anywhere on the board — pushes the tide back by four seconds.
A four-letter word that uses the bottom two rows pushes it back by
two. Three-letter words never push it back at all, so the tide cannot
be stalled with cheap filler; you have to actually spell something.
Every rescue also earns an anchor charge, and the game says so out
loud on screen, so the cause and the reward are never separated.

You begin each round with exactly one anchor charge, and you can hold
at most two. Spending one is a deliberate act: you tap the anchor
control, then tap a tile in the bottom two rows, and that letter is
marked to survive the next wash. You can anchor more than one tile at
a time, and re-anchoring a tile that is already anchored costs
nothing. While you are choosing, the game shows you the stakes
plainly — the bottom rows light up, the safe rows dim — and it pauses
your five-second combo window for two and a half seconds of grace,
so the act of protecting a letter does not itself kill your chain.
The tide clock, notably, keeps running during that grace. Protection
is a breather, not a freeze.

An anchored tile does more than survive. It blocks its whole column
in the wash: the letters above it stack up behind the pin in the
slots directly above it, instead of sliding past it or vanishing.
Nothing ever passes through a pin and nothing is ever deleted
silently. The pin flashes gold when it holds, so the save is visible
rather than mysterious.

## CALL TIDE

Sometimes the board is dead — no good words, no useful letters, and
the tide is still seconds away. For that moment there is a button
that calls the wash immediately. It is a real tool, but it is priced
honestly: calling the tide costs two seconds of round clock, it
resets your combo chain, and the button then needs eight seconds to
recharge, counting down in plain sight. It also counts as a rescue,
so it protects your golden tile. The price is the point. A free
re-roll would turn the button into a slot machine; a priced one turns
it into a judgement call — is this board bad enough to spend two
seconds and a combo on?

The button's cost is shown where the button is, and the start screen
explains it, because a cost a player only discovers by being burned
is not a mechanic, it is a trap.

## Combos

Speed is rewarded, but only up to a point. Find another word within
five seconds of the last one and your multiplier climbs: one plus a
quarter for each step in the chain, capped at double. A visible meter
drains across those five seconds, and a badge under the board prints
the exact multiplier your next word would earn, labelled as the
*next* multiplier so it can never be confused with your best combo
for the round. The moment the window expires, the badge clears.

The combo window is a single countdown driven by the game loop, and
it knows when the game is paused. Opening the help panel freezes the
clock, the tide and the combo together, so a player who stops to
think is never punished for it.

## Scoring, out in the open

Nothing about scoring is hidden. Every tile carries its letter's
point value in a corner. While you build a word, the preview shows
the arithmetic live — the word's points, the golden triple if it
applies, the combo multiplier, and the total — so you always know
what a word is worth before you commit to it. Small pills name the
modifiers at a glance: long words, gold, combo, rescue, and a marker
for words you have already found.

Long words pay double: any word of five letters or more is worth
twice its face value before the other multipliers apply. The Qu tile
is worth ten points and scores ten, not eleven — a small honesty that
matters once players start counting. A word you have already found
is rejected with a clear message and scores nothing; the dictionary
does not reward repetition.

## The dictionary

A word game lives or dies by its word list, and this one was built
the hard way. The list holds 12,917 everyday words, chosen by
intersecting a standard game lexicon with a frequency list, then
passing the result through a blocklist and several cleanup passes
that strip out surnames, first names, brand names, abbreviations,
months, weekdays, states, countries and cities. The goal was a list
a player would recognise as *words*: no abbreviations posing as
words, no nationalities, no crude terms, no proper names sneaking
in under the radar.

A second, smaller list of 3,425 common words guards the end screen.
The three "words you missed" shown after a round are drawn from that
frequency list, so the game never congratulates you for missing an
obscurity you had no fair chance of knowing. Missed words are
deduplicated by stem and by substring, and overlapping tile paths
are collapsed, so the end screen shows three genuinely different
words instead of three anagrams of each other.

Behind the list sits a prefix index that lets the board solver
enumerate every playable word in milliseconds. That solver is what
guarantees a playable board at the start, and it is what finds the
missed words at the end. The player never sees it, but they feel it
every time the board deals them something worth spelling.

## Input

The game accepts three kinds of hands. You can drag across the grid
with a pointer, and the drag follows your finger or mouse through
element detection, submitting automatically when you lift on a word
of three letters or more (two tiles is enough when one of them is
Qu). You can tap tiles one by one instead. And you can use the
keyboard: Backspace takes back just the last letter, Escape clears
the whole pick — or closes the help panel first, if it is open, then
cancels anchor mode, then clears the pick, in that order.

The drag is forgiving where it should be and strict where it matters.
Tiles only join the drag when the pick accepts them, backtracking
never inflates the count, and a cancelled pointer resets a stuck
drag instead of leaving a ghost selection. The pointer leaving the
grid never wipes the word you were building. The word preview holds
a fixed height with a quiet placeholder, so the board never shifts
while you are thinking.

Picked tiles grow almost imperceptibly — two percent — with a thin
white ring, and they sit above the waterline so a picked bottom-row
letter stays readable instead of washing out. A thin polyline joins
the picked tiles beneath the letters, with numbered step badges
tucked into the top-left corner of each one, so a long word still
reads as one connected gesture and every letter stays legible. The
line is drawn from the tiles' layout positions rather than their
on-screen rectangles, so it stays correct even while a freshly
dropped tile is still sliding into place, and it redraws when the
window resizes or a drop-in animation finishes.

## Sound

Every sound in the game is synthesised live with the Web Audio API;
there are no audio files. Pick notes climb a small pentatonic scale
as a word grows, so a long word literally sounds like it is rising.
The tide arrives as a filtered wash of noise rather than a beep.
Different events get different voices, so your ears learn the game
as fast as your eyes: a rescue word plays a bright rising triad, a
golden hit rings a high chime, placing an anchor lands with a low
thud and a metallic clink, and a tide speed-up sounds a rising pair.
A mute toggle sits beside the help button for players who would
rather play in silence.

## The end of a round

Two minutes is short, and the end screen is designed to make those
two minutes feel like a story. It shows your total score, your best
word, how many times you rescued the tide, and your highest combo.
Below that, the words you found, newest first, and the three
high-scoring words you missed — with a triple marker on any missed
word that used the golden tile, so you can see exactly what the gold
was worth. When a record falls, a small badge appears inline beside
the number itself instead of repeating the number in a separate row.
A single button starts the next round.

Records are kept in the browser's local storage, so your best score
and your best word are still there when you come back tomorrow. The
game never asks for an account and never phones home; the records
belong to the browser they were earned in.

## Architecture

The source is split into small modules, each with one job, so any
part of the game can be read, tested or replaced on its own:

- the wiring module owns the game loop and the round state, and
  nothing else;
- the board module owns the grid, the wash, and the solver that
  enumerates playable words;
- the tide module owns the tide clock and its quickening;
- the scoring module owns points, combos and the live formula;
- the rules module owns the pure rules — what a rescue word is
  worth, how the tide interval changes, and how missed words are
  chosen;
- the words module loads the dictionary and the frequency list;
- the rendering module draws the board, the connecting path and the
  readouts;
- the input module handles drag, tap and keyboard;
- the audio module owns every synthesised cue;
- the staging module prepares the three screenshots, lazily, only
  when a shot is requested;
- the records module persists best scores;
- the vendored hand-in library is copied unchanged and is the only
  file in the tree that does not belong to the game itself.

There are no dependencies and no network calls. The whole game is
plain static files plus a small hand-in program at the root that
copies the game and its screenshots into the output directory and
writes the summary document the judge reads, using the vendored
library. Pure rules and persistence live apart from the wiring, the
board solver lives with the board, and the geometry of the wash zone
is defined once and reused everywhere, so the rules on the screen
and the rules in the code can never quietly drift apart.

## The three screenshots

The entry is presented with three renders of the game itself, taken
with fixed seeds so they are reproducible:

1. The start screen: four short callouts with custom drawn icons,
   a small preview grid spelling out sample words, the golden tile
   and the anchored tile shown as they appear in play, and the
   controls line stating the combo rule honestly.
2. A round in progress: a word mid-selection, the tide warning
   visible, the live formula in the preview, the combo badge, and
   the side column with the round guide and the found-words panel.
3. The end of a round: the final score, the best word, the rescue
   count, the words found, and the three missed words.

The screenshots are the game's own output, not mock-ups. They are
what the judge sees, and they are what a player would see in the
first two minutes.

## Running it

Serve the `game/` directory and open `index.html` — there is nothing
to install and nothing to fetch. For local play, a tiny development
server is included; start it and open the address it prints. To
produce the hand-in, run the hand-in program with an output
directory set, and it will copy the game and the screenshots and
write the summary document beside them.

