# TIDEWORDS

[![make.fun · u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![rank](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/HasanAsgap/tidewords-word-game/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![reward](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/HasanAsgap/tidewords-word-game/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)

A small word game for the make.fun "Build a Word Game People Want to
Play" bounty. Spell words on a 5x5 letter grid — but every 15 seconds
the tide washes in, the bottom two rows sink away, and fresh letters
drop from the top. Long words push the tide back and earn anchors to
save letters from the wash; a golden tile triples a word's score and
moves on after you use it; quick words chain into a combo multiplier.
Two minutes a round, and the sea never waits.

How to play: drag or tap through adjacent letters (diagonals count)
to spell a word of three letters or more. Words of five letters or
more score double. Use the CALL TIDE button when the board is dead —
it costs two seconds and resets your combo. See DESIGN.md for the
full design notes.

Run it locally:

```sh
node serve.ts
```

Then open http://localhost:8080 — no install, no network, static
files only. To produce the hand-in:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```
