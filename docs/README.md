# Project documents

| File | What it is |
|---|---|
| `NEW_SYSTEM_SETUP.md` | **Start here on a new computer:** git clone → install → restore databases → `.env` → start → train |
| `SETUP_GUIDE.md` | Setting Jobwork up on a new Windows computer: downloads, install, databases, `.env`, start |
| `AI_ACCOUNTS_GUIDE.md` | Creating the Claude and ChatGPT (OpenAI) API accounts, API keys, and adding credit |
| `start.bat` / `stop.bat` | Start / stop backend + frontend. Copy them to the folder that holds `backend\` and `frontend\` |

Folder layout the guides expect:

```
jobwork\
  backend\     (this repo: github.com/anandakarthick/jobwork-BE)
  frontend\    (github.com/anandakarthick/jobwork-FE)
  start.bat, stop.bat
```

Databases: in this repo they are in `db\` (see `db\README.md`). The guide's `database\` folder is the
private hand-over copy, which also holds the API keys and logins; the copy in git has them removed,
so after restoring log in as `admin@jobwork.local` / `admin123` and enter your own keys in Settings.
