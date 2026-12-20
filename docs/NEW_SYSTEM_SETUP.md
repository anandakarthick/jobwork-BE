# Jobwork: new system setup from git (Windows)

Clone the two repositories, install, restore the databases, configure and start.
Download links and more detail: `SETUP_GUIDE.md`. API accounts and credit: `AI_ACCOUNTS_GUIDE.md`.

## 1. Install the software first

| Software | Link | Notes |
|---|---|---|
| Git for Windows | https://git-scm.com/download/win | default options |
| Node.js LTS (22/24) | https://nodejs.org/en/download | default options |
| XAMPP (MySQL) | https://www.apachefriends.org/download.html | install in `C:\xampp`, start **MySQL** in the Control Panel |
| Python 3.12 64-bit | https://www.python.org/downloads/ | tick **Add python.exe to PATH** |
| PostgreSQL **16** (optional, page search) | https://www.enterprisedb.com/downloads/postgres-postgresql-downloads | port **5433**, note the `postgres` password |

Then in a new Command Prompt:
```bat
py -3 -m pip install pymupdf rapidocr-onnxruntime fastembed
```

## 2. Clone

```bat
mkdir C:\jobwork
cd C:\jobwork
git clone https://github.com/anandakarthick/jobwork-BE.git backend
git clone https://github.com/anandakarthick/jobwork-FE.git frontend
copy backend\docs\start.bat .
copy backend\docs\stop.bat .
```
The folder names must be `backend` and `frontend` (start.bat expects them).

## 3. Install packages

```bat
cd C:\jobwork\backend
npm install
npx prisma generate

cd C:\jobwork\frontend
npm install
```

## 4. Restore the MySQL database (XAMPP MySQL running)

```bat
cd C:\jobwork\backend
C:\xampp\mysql\bin\mysql.exe -u root -e "CREATE DATABASE jobwork_local CHARACTER SET utf8mb4"
C:\xampp\mysql\bin\mysql.exe -u root jobwork_local < db\jobwork_local.sql
```
All tables and migrations are in the dump; no `prisma migrate` is needed.

Logins in the git copy (password **admin123** for all; change it after the first login):
`admin@jobwork.local`, `manager@jobwork.local`, `engineer@jobwork.local`.
The API keys and SMTP settings are empty (you enter your own in step 8).

## 5. Restore PostgreSQL + pgvector (optional, page search)

1. Right-click `C:\jobwork\backend\db\pgvector-pg16-windows\install-pgvector.bat` → **Run as administrator**.
2. ```bat
   cd C:\jobwork\backend
   "C:\Program Files\PostgreSQL\16\bin\createdb.exe" -h localhost -p 5433 -U postgres jobwork_vectors
   "C:\Program Files\PostgreSQL\16\bin\psql.exe" -h localhost -p 5433 -U postgres -d jobwork_vectors -f db\jobwork_vectors_postgres.sql
   ```
   (Or pgAdmin on the PostgreSQL 16 server: create `jobwork_vectors` → Query Tool → open the file → Execute.)

Skip this step to run without page search.

## 6. Create `backend\.env`

Create `C:\jobwork\backend\.env` (Notepad, save as "All files"):
```env
NODE_ENV=development
PORT=4000
DATABASE_URL="mysql://root:@localhost:3306/jobwork_local"
JWT_SECRET=put-a-long-random-string-here
JWT_EXPIRES_IN=7d
CORS_ORIGIN=http://localhost:5175
UPLOAD_DIR=uploads
LLM_PROVIDER=claude
# only if step 5 was done:
VECTOR_DATABASE_URL=postgresql://postgres:<your-postgres-password>@localhost:5433/jobwork_vectors
```
The frontend needs no `.env`.

## 7. Start

Double-click `C:\jobwork\start.bat` (first run may install things: then run it again).
Backend http://localhost:4000/api/health, app http://localhost:5175. Stop with `stop.bat`.

Manual start instead: `cd backend && npm run dev` and, in a second window, `cd frontend && npm run dev`.

## 8. First login and settings

1. Log in as `admin@jobwork.local` / `admin123` → change the password (avatar, top right).
2. **Settings → API Keys**: provider **Claude**, model (e.g. `claude-sonnet-5-5`), quote engine
   **Claude knowledge**, your API key and Workspace ID (see `AI_ACCOUNTS_GUIDE.md`), credit balance.
   Turn on "Send only the matching price-list pages" only if step 5 was done.
3. **Settings → Email (SMTP)** (optional).

## 9. Upload and train the price lists (required)

The uploaded files (`uploads\`) are **not in git**, so the price-list PDFs must be uploaded again:
1. **Brands** → open each brand (LK, ABB) → Edit → on each price-list file **replace/upload the PDF** → Save.
2. Click **Train** on each file. A big catalogue takes 20–40 minutes the first time.
3. The price data is read again in the background after upload.

Get the PDFs from the previous owner (they are not in the repositories).

## 10. Check

- Get Quote → enter a CRM opportunity number → pick a brand → attach a BOQ → Send.
- The priced BOM and the Excel download appear after 3–6 minutes.

## Updating later

```bat
cd C:\jobwork\backend && git pull && npm install && npx prisma generate && npx prisma migrate deploy
cd C:\jobwork\frontend && git pull && npm install
```
Then `stop.bat` and `start.bat`.

## Common problems

| Problem | Fix |
|---|---|
| `Can't reach database server at localhost:3306` | Start MySQL in XAMPP |
| Login: "Request failed with status code 500" | Backend not running: look at its window, often MySQL not started |
| `EADDRINUSE :4000` / `:5175` | `stop.bat`, then `start.bat` |
| `extension "vector" is not available` | pgvector not installed into PostgreSQL 16: step 5.1 as Administrator |
| `credit balance is too low` | Add credit (AI_ACCOUNTS_GUIDE.md) |
| Quote: "No files are trained" / file not found | Step 9: upload and train the price lists |
