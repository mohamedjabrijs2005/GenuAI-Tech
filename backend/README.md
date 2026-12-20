# GenuAI backend: tests

## Unit tests (no database)

```bash
npm run test:unit
```

Pure logic only: skill normalisation and vacancy ranking. Runs without any environment file, so it is safe on any machine.

## Integration tests (isolated test database only)

```bash
npm run test:integration
```

- Requires `backend/.env.test` with `DATABASE_URL` pointing at the **test** database host only.
- `.env.test` is gitignored. Never copy the main `.env` into it, and never commit it.
- The test file checks the hostname of `DATABASE_URL` before any app code loads, and refuses to run if it does not match the expected test host.
- Each run creates users with a random prefix (`day5test_<run>`) and deletes only rows with that prefix afterwards.

## Verifying isolation

Before and after an integration run, the main database `users` count must be the same:

```sql
SELECT COUNT(*) FROM public.users;
```

If the count changes, stop. Check which `DATABASE_URL` was active, and remove any rows with the `day5test_` prefix from the main database only after confirming they are test rows.

## Adding a new integration test

- Put it in `backend/tests/` and load `.env.test` with `override: true` before any app module.
- Keep the host guard as the first statement after the environment load.
- Use the per-run email prefix and clean up only that prefix in `after()`.
