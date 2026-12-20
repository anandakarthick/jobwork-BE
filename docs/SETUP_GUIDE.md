# Jobwork: setup guide for a new computer (Windows)

Jobwork is an AI switchgear quote generator. You upload a customer BOQ and it builds a priced BOM in Excel
from the brand's price lists and rules, using Claude.

- Backend: Node.js + Express + Prisma + MySQL, port **4000** (`backend\`)
- Frontend: React (Vite), port **5175** (`frontend\`)
- Page search (optional): PostgreSQL 16 + pgvector, port **5433**
- Database exports: `database\` (see `database\README.md`)
- Full technical notes: `backend\CLAUDE.md`

---

## 1. What to download

| # | Software | Version | Needed for | Download link |
|---|---|---|---|---|
| 1 | **Node.js** | LTS (22 or 24) | Backend + frontend | https://nodejs.org/en/download |
| 2 | **XAMPP** (MySQL/MariaDB) | 8.x (MariaDB 10.4+) | Main database | https://www.apachefriends.org/download.html |
| 3 | **Python** | 3.12 (64-bit) | PDF text + OCR + page-search embeddings | https://www.python.org/downloads/ |
| 4 | **PostgreSQL** | **16** | Page search (optional) | https://www.enterprisedb.com/downloads/postgres-postgresql-downloads |
| 5 | **Visual Studio Build Tools** | 2022, "Desktop development with C++" | Building pgvector (only with #4) | https://visualstudio.microsoft.com/visual-cpp-build-tools/ |
| 6 | **pgvector** (source) | 0.8.x | Vector extension for PostgreSQL (only with #4) | https://github.com/pgvector/pgvector |
| 7 | **Git for Windows** | latest | Cloning pgvector, working with the repos | https://git-scm.com/download/win |
| 8 | **Anthropic API key** | — | Claude (quotes, chat, training) | https://console.anthropic.com/settings/keys |

Optional: **VS Code** (https://code.visualstudio.com/) for editing the code.

The project's own source code repositories (both public):
- Backend: https://github.com/anandakarthick/jobwork-BE
- Frontend: https://github.com/anandakarthick/jobwork-FE

> The project folder you received already has the latest code, including work that is not yet on GitHub.
> Use the folder, not a fresh clone.

---

## 2. Install the software

### 2.1 Node.js
1. Download the **LTS** Windows installer (.msi) from the link above and run it with the default options.
2. Check it in a new Command Prompt:
   ```bat
   node -v
   npm -v
   ```

### 2.2 XAMPP (MySQL)
1. Install XAMPP (the default folder `C:\xampp` is expected).
2. Open **XAMPP Control Panel** and click **Start** next to **MySQL** (port 3306).
   Apache is not needed.
3. The user is `root` with no password (XAMPP default).

### 2.3 Python 3.12
1. Run the installer and **tick "Add python.exe to PATH"**, then click Install Now.
2. Install the libraries in a new Command Prompt:
   ```bat
   py -3 -m pip install pymupdf rapidocr-onnxruntime fastembed
   ```
   (`start.bat` also does this automatically on the first run.)

### 2.4 PostgreSQL 16 + pgvector (optional, page search)
Skip this section if you don't need page search (then quotes send the whole price lists, which costs a bit more).

1. Install **PostgreSQL 16** from the EDB link.
   - Set a password for the `postgres` user and write it down.
   - Set the **port to 5433** (this is the port the project uses).
   - Stack Builder at the end is not needed.
2. Install **Visual Studio Build Tools 2022** and tick the **"Desktop development with C++"** workload.
3. **Easiest:** open `database\pgvector-pg16-windows\`, right-click **`install-pgvector.bat`** → Run as
   administrator. It copies the ready-built pgvector 0.8.7 for PostgreSQL 16 (64-bit) and needs no
   Visual Studio. This only works for **PostgreSQL 16**: in pgAdmin, use the PostgreSQL 16 server
   (port 5433), not another version.
   **Or build it yourself:** Open **"x64 Native Tools Command Prompt for VS 2022"**
   **as Administrator** (Start menu), then:
   ```bat
   set "PGROOT=C:\Program Files\PostgreSQL\16"
   cd %TEMP%
   git clone https://github.com/pgvector/pgvector.git
   cd pgvector
   nmake /F Makefile.win
   nmake /F Makefile.win install
   ```
   (To use a fixed release, add `--branch v0.8.x` to the clone with a tag from
   https://github.com/pgvector/pgvector/tags .)
4. `pg_trgm` is already included with PostgreSQL.

### 2.5 Anthropic API key
1. Sign in at https://console.anthropic.com, add credit (Billing), and create a key under **API Keys**.
2. Note the **Workspace ID** (`wrkspc_…`) of the workspace the key belongs to
   (Settings → Workspaces). The Files API needs it.
3. Step-by-step account, API key and recharge instructions for Claude and for ChatGPT (OpenAI):
   **`AI_ACCOUNTS_GUIDE.md`** in this folder (also in the app's user guide: http://localhost:5175/guide#ai-accounts)

---

## 3. Restore the databases

Open a Command Prompt in the project's `database` folder.

### 3.1 MySQL (XAMPP MySQL must be running)
```bat
C:\xampp\mysql\bin\mysql.exe -u root < jobwork_local_mysql.sql
```
This creates the `jobwork_local` database with all data (users, brands, price lists, rules, quotes, settings).

### 3.2 PostgreSQL (only if you installed section 2.4)
```bat
"C:\Program Files\PostgreSQL\16\bin\createdb.exe" -h localhost -p 5433 -U postgres jobwork_vectors
"C:\Program Files\PostgreSQL\16\bin\psql.exe" -h localhost -p 5433 -U postgres -d jobwork_vectors -f jobwork_vectors_postgres.sql
```
It asks for the `postgres` password you set during the install.

**Or with pgAdmin:**
1. Right-click **Databases** → Create → Database → name `jobwork_vectors` → Save.
2. Right-click `jobwork_vectors` → **Query Tool** → Open File (folder icon) → `jobwork_vectors_postgres.sql`
   → **Execute (F5)**. It is a 13 MB file, so give it a minute.
3. If it says `extension "vector" is not available`, pgvector isn't installed yet (section 2.4, step 3).

---

## 4. Configure the backend

Create or edit `backend\.env` (a plain text file):

```env
NODE_ENV=development
PORT=4000
DATABASE_URL="mysql://root:@localhost:3306/jobwork_local"
JWT_SECRET=put-a-long-random-string-here
JWT_EXPIRES_IN=7d
CORS_ORIGIN=http://localhost:5175
UPLOAD_DIR=uploads

# Fallbacks only. The real provider/model/key are set in the app: Settings → API Keys
LLM_PROVIDER=claude
ANTHROPIC_API_KEY=sk-ant-...

# Page search. Remove this line if PostgreSQL is not installed.
VECTOR_DATABASE_URL=postgresql://postgres:<your-postgres-password>@localhost:5433/jobwork_vectors
```

Keep the `backend\uploads\` folder. It holds the uploaded price-list PDFs and BOQs that the database points to.

---

## 5. Start the app

1. Make sure **XAMPP MySQL** is running (and PostgreSQL, if used. It runs as a Windows service).
2. Double-click **`start.bat`** in the project root.
   - The first run installs the npm packages, runs `prisma generate` and installs the Python libraries.
     If it says software was installed, close it and run `start.bat` again.
   - The backend and frontend open in two separate windows. Don't close them while you use the app.
3. The browser opens **http://localhost:5175**.
4. To stop everything: **`stop.bat`**.

Manual start (if needed), in two Command Prompts:
```bat
cd backend
npm install
npx prisma generate
npm run dev
```
```bat
cd frontend
npm install
npm run dev
```

---

## 6. First login and settings

1. Log in with the existing users from the database (admin: `admin@jobwork.local`).
   If the password is unknown, use "Forgot password", or ask the previous owner.
2. Go to **Settings → API Keys**:
   - Provider **Claude**, model (e.g. `claude-sonnet-5-5`), quote engine **claude**
   - Paste **your** Anthropic API key and **Workspace ID**
   - "Send only the matching price-list pages": ON only if PostgreSQL + pgvector are set up
3. **Settings → SMTP** (optional): your mail server, for training emails and sending quotes.

### Important: train again with a new API key
Trained price lists and rules are stored at Anthropic and **only work with the API key/workspace
they were trained with**. With a different key:
1. Open **Brands** → each brand (LK, ABB) → price lists → **Train again**.
2. Do the same for the brand's rules.
OCR results are cached, so it is mostly upload + page indexing. ABB (404 pages) can still take a while.

---

## 7. Quick check

- http://localhost:4000/api/health answers (the backend is running)
- http://localhost:5175 shows the login page
- After training: **Get Quote** → choose a brand + rules → upload a BOQ (e.g. `files\ABB BOQ 1.xlsx`)
  → the priced BOM and Excel download appear.
- The in-app guide is at **http://localhost:5175/guide**.

## 8. Common problems

| Problem | Fix |
|---|---|
| `Can't reach database server at localhost:3306` | Start MySQL in the XAMPP Control Panel |
| Login page: "Request failed with status code 500" | The backend isn't running (nothing on port 4000). Look at the backend window for the error, fix it (often MySQL not started), then `stop.bat` + `start.bat` |
| `EADDRINUSE :4000` / `:5175` | Run `stop.bat`, then `start.bat` |
| `extension "vector" is not available` | pgvector not installed into PostgreSQL 16. Redo 2.4 step 3 as Administrator |
| Training: "file not found" / 404 from Anthropic | New API key. Train every brand again (section 6) |
| Quote error about credit | Add credit in the Anthropic console (Billing) |
| OCR / embedding warnings during training | `py -3 -m pip install pymupdf rapidocr-onnxruntime fastembed` |

> Security: `backend\.env` and `database\jobwork_local_mysql.sql` contain passwords/API keys.
> Never commit them to the public GitHub repositories.
