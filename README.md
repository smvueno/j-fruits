# J-FRUITS

A cozy, squishy fruit merge game. Drop, swing and merge fruits to reach the Watermelon.

**Play it here:** https://smvueno.github.io/j-fruits/ (the game itself is at https://smvueno.github.io/j-fruits/play/)

## Run locally

Requires Node.js 20.

```bash
npm install
npm run dev
```

The game runs without any keys. The online leaderboard is paused for now (`ONLINE_LEADERBOARD` in `constants.ts`); players keep their own best scores on their device. To turn it on, set it to `true`, copy `.env.example` to `.env.local` and fill in a Supabase URL and anon key.

## Licence

Free to play, change and share, with credit to Jens Madsen. Selling it needs a deal. MIT with the Commons Clause, see [LICENSE](LICENSE).
