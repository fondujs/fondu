# Fondu demo

Every Fondu feature, one page each, on Cloudflare Workers with D1 and Better Auth: https://demo.fondu.dev

## Run it

```bash
cp .dev.vars.example .dev.vars
bun run dev        # in workerd, with a local D1
bun run preview    # the production build, locally
```

## Deploy (by hand)

Once, with the fondu.dev zone on the same Cloudflare account:

```bash
bunx cf auth login
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" > .env.production   # git ignores it
bun run deploy --secrets-file .env.production     # creates the Worker, with the secret cloudflare.config.ts declares
bun run db:migrate                            # the tables and the demo accounts, in the remote database
```

Then `bun run deploy` for each new version (and `bun run db:migrate` when `migrations/` changed).

- The demo signs in with its two accounts (on the sign-in page); sign-up is turned off.
- Every 6 hours a cron (cloudflare.config.ts) puts the data back to the seed: `resetDemo()` in `app/modules/demo/demo.server.ts`.
- `robots.txt` keeps it out of search engines.
