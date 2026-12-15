# J-FRUITS

The fruit merge game you can throw. Drop or throw fruits and merge them up to the Watermelon.

**Play it here:** https://smvueno.github.io/j-fruits/ (the game itself is at https://smvueno.github.io/j-fruits/play/)

## Run locally

Requires Node.js 20.

```bash
npm install
npm run dev
```

The game runs without any keys. The online leaderboard is optional: copy `.env.example` to `.env.local` and fill in your own Supabase URL and anon key to enable it. `ONLINE_LEADERBOARD` in `constants.ts` turns it off completely.

## Licence

Free to play, change and share, with credit to Jens Madsen. Selling it needs a deal. MIT with the Commons Clause, see [LICENSE](LICENSE).
