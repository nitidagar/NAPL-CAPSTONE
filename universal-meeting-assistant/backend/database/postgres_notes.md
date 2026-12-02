# PostgreSQL Setup Notes

The SQL schema for PostgreSQL is located in:
- `backend/database/migrations/001_init.sql`
- `backend/database/migrations/002_indexes.sql`

To run the migrations against a local or managed PostgreSQL instance:

```bash
createdb meeting_assistant
psql "$DATABASE_URL" -f backend/database/migrations/001_init.sql
psql "$DATABASE_URL" -f backend/database/migrations/002_indexes.sql
```

When `DATABASE_URL` is omitted during local development, the backend runs using its thread-safe in-memory store so no raw meeting audio or Q&A history is written to disk.
