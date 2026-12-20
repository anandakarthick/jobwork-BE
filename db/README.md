# Database dumps (2026-12-20)

| File | Database | Contents |
|---|---|---|
| `jobwork_local.sql` | MySQL / MariaDB `jobwork_local` | Schema + data: brands, price-list documents and their text, price data (`price_records`), common rules + versions, lessons/feedback, prompts, customers, quotes and chats |
| `jobwork_vectors_postgres.sql` | PostgreSQL 16 `jobwork_vectors` | Page-search index: 3 price documents, 600 pages, 1,576 chunks with embeddings (`vector(768)`) |
| `pgvector-pg16-windows/` | — | Ready-built pgvector 0.8.7 for PostgreSQL 16 (Windows x64) + `install-pgvector.bat` |

The MySQL dump is **sanitized**: `password_resets`, `llm_settings` (API keys) and `smtp_settings` are
created **empty**, and `users` holds only placeholder logins with the ids older records point to
(`admin@jobwork.local`, `manager@jobwork.local`, `engineer@jobwork.local`, password `admin123`).
So it is safe to keep in the repository. Never commit a full export.

## 1. MySQL (XAMPP)

```bash
mysql -u root -e "CREATE DATABASE jobwork_local CHARACTER SET utf8mb4"
mysql -u root jobwork_local < db/jobwork_local.sql
```
Log in as `admin@jobwork.local` / `admin123` and change the password.

All migrations up to 2026-11-30 are already applied (`_prisma_migrations` is in the dump).
Then add the AI provider key under **Settings → API Keys** and SMTP under **Settings → Email**.
Uploaded files (`uploads/`) are not in git; re-upload the price lists on the Brands page and train them.

## 2. PostgreSQL 16 + pgvector (only for "page search")

1. Right-click `db/pgvector-pg16-windows/install-pgvector.bat` → **Run as administrator**
   (PostgreSQL **16** only, port 5433). Or build pgvector from https://github.com/pgvector/pgvector.
2. Restore:
   ```bat
   "C:\Program Files\PostgreSQL\16\bin\createdb.exe" -h localhost -p 5433 -U postgres jobwork_vectors
   "C:\Program Files\PostgreSQL\16\bin\psql.exe" -h localhost -p 5433 -U postgres -d jobwork_vectors -f db/jobwork_vectors_postgres.sql
   ```
   pgAdmin works too (Query Tool → open the file → Execute): it is plain SQL with no `\` psql commands.
3. `.env`: `VECTOR_DATABASE_URL=postgresql://postgres:<password>@localhost:5433/jobwork_vectors`

Leave `VECTOR_DATABASE_URL` unset to run without page search.
