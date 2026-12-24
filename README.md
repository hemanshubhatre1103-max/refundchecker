# BrewAssist - Chai Corner Café Refund Chatbot

<p align="center">
  <img src="assets/brewassist-icon.gif" alt="BrewAssist animated transformer-style robot icon" width="180" />
</p>

**BrewAssist** is a premium café-themed terminal refund chatbot for Chai Corner Café, built with **React Ink**, the **Gemini API**, and email notifications via **Resend** (or SMTP with Nodemailer).

The refund rules are read directly from **`Cafe refund SOP.pdf`** at startup and given to Gemini as its only source of refund rules. No refund rules are hard-coded in the app.

## What it does

- Starts with a friendly transformer-style robot ASCII mascot, welcome banner, and the greeting: `How can I help you?`
- Shows an animated transformer-style robot ASCII icon near the input box (pulsing antenna and chest core, blinking eyes, gentle hover) that speeds up and widens its eyes while BrewAssist is typing. A compact mini version appears on narrow terminals.
- Lets you type a message and get a refund decision based on the SOP:
  - **Green** `APPROVED` status
  - **Red** `REJECTED` status
  - **Orange** `MANAGER REVIEW` status
- Remembers earlier messages for the whole chat session.
- Replies in friendly English or Hinglish, depending on what the customer uses.
- Asks the customer for their email address before sending any email.
- Sends automatic email notifications when a decision is final:
  - **Approved:** emails the customer that the refund is approved. It clearly says the refund is **not completed yet** and is paid back the same way the customer paid (cash or UPI).
  - **Rejected:** emails the customer with the reason for rejection.
  - **Ask manager:** emails the manager with the refund summary, customer email, and the customer's query.
- Avoids duplicate emails for the same decision in a session.
- Shows the actual email delivery result on screen (`delivered`, `failed`, `skipped duplicate`, or `simulated`).
- Logs every refund decision to `logs/YYYY-MM-DD.txt` (one line per decision, append-only).
- Has a coffee-themed animated typing indicator and a responsive layout that adapts to narrow terminals.
- Retries temporary `503 UNAVAILABLE` errors up to 3 times (1s, 2s, 4s waits) and tries another available Gemini Flash model if one exists.
- If one model's quota is used up (`429`) or a model is not found (`404`), automatically moves to the next available Gemini Flash model.

### Chat commands

| Command | What it does |
| --- | --- |
| `/new` | Starts a fresh chat and clears conversation memory and customer email state |
| `/help` | Shows the help card with all commands |
| `/exit` | Quits BrewAssist (plain `exit` also works) |

## Requirements

- **Node.js 24 or newer**
- A **Gemini API key** from <https://aistudio.google.com/apikey>
- **`Cafe refund SOP.pdf`** in this folder (the app tells you if it is missing)
- Email settings for real emails: a **Resend API key** (recommended) or SMTP settings. Without them the app runs in simulation mode.

## Configure `.env` (Windows PowerShell)

The app reads `.env` from this project folder. PowerShell environment variables take priority over `.env`.

Create or edit `.env` in this folder:

```powershell
cd "C:\Users\HEMANSHU BHATRE\OneDrive\Desktop\refund-checker"
notepad .env
```

Paste this template and replace the placeholders:

```env
GEMINI_API_KEY=your_gemini_api_key_here
MANAGER_EMAIL=manager@chaicornercafe.com

# Option 1 (recommended): Resend email API
RESEND_API_KEY=re_your_resend_api_key_here
SENDER_MAIL=onboarding@resend.dev
```

Save the file (`Ctrl+S`) and close Notepad.

The app also accepts these common alias names in `.env`:

| Used by app | Also accepted |
| --- | --- |
| `GEMINI_API_KEY` | `gemini_api_key` |
| `MANAGER_EMAIL` | `MANAGER_MAIL` |
| `SENDER_MAIL` | `SMTP_FROM` |
| `SMTP_USER` | `SMTP_MAIL` |
| `SMTP_PASS` | `SMTP_PASSWORD` |

### Option 1: Using Resend (recommended)

1. Create a free account at <https://resend.com> and an API key at <https://resend.com/api-keys>.
2. Put the key in `.env` as `RESEND_API_KEY`.
3. **Without a verified domain:** Resend only allows the sender `onboarding@resend.dev`, and it can only deliver to the email address of your Resend account. So manager notifications work, but customer emails fail until you verify a domain.
4. **To email customers too:** add and verify your domain at <https://resend.com/domains>, then set `SENDER_MAIL` to an address on that domain, for example `refunds@chaicornercafe.com`.

### Option 2: Using Gmail SMTP (alternative)

Add these to `.env` instead of `RESEND_API_KEY`:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASS=your_16_char_gmail_app_password
SMTP_FROM=your-email@gmail.com
```

1. Turn on **2-Step Verification** for your Google account.
2. Create an **App Password** at <https://myaccount.google.com/apppasswords>.
3. Use that 16-character App Password as `SMTP_PASS` (your normal Gmail password will not work).
4. For `SMTP_FROM`, use the same Gmail address as `SMTP_USER` (or leave `SMTP_FROM` out).

### Simulation mode (no Resend or SMTP settings)

If `RESEND_API_KEY` is not set and `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` are not set, no real email is sent. The app simulates the email and displays:

`◌ Email: simulated to <address> (no real email sent — email service not configured).`

If some SMTP settings are present but incomplete (and Resend is not configured), the app shows an email delivery failure explaining what is missing.

## Change BrewAssist's tone (optional)

Ready-made tones can be selected with one word in `.env`, then restart the app:

```env
BOT_TONE=friendly   # polite and simple (default)
BOT_TONE=bhidu      # tapori / Mumbai bhidu style
BOT_TONE=baby       # caring, loving and sweet baby tone
```

You can also write your own custom tone text:

```env
BOT_TONE=Warm and casual, like a small café owner talking to a regular customer.
```

More custom examples:

```env
BOT_TONE=Short and professional. Use simple formal English.
BOT_TONE=Friendly and casual Hinglish (Hindi written in English letters), simple words.
BOT_TONE=Playful and cheerful, with a little light humour, but always respectful.
```

The tone changes how the chatbot talks, but the SOP rules, the `Decision: ...` format, and the rule never to claim a refund is completed always stay the same. If `BOT_TONE` is not set, the default friendly tone is used. Email messages keep their formal wording.

## Install and run (PowerShell)

```powershell
cd "C:\Users\HEMANSHU BHATRE\OneDrive\Desktop\refund-checker"
npm.cmd install
npm.cmd start
```

`npm.cmd` is used because PowerShell on this PC blocks `npm.ps1`. If plain `npm` works on your PC, `npm install` and `npm start` do the same thing.

You can also set variables directly in PowerShell instead of `.env`:

```powershell
$env:GEMINI_API_KEY = "PASTE_YOUR_GEMINI_API_KEY_HERE"
$env:MANAGER_EMAIL = "manager@chaicornercafe.com"
npm.cmd start
```

These variables apply only to the current PowerShell window. To save them for future windows, run `setx GEMINI_API_KEY "..."` and `setx MANAGER_EMAIL "..."`, then open a new PowerShell window.

## Decision logs

Every time BrewAssist reaches a refund decision, it appends one line to a text file named with today's date inside the `logs/` folder, for example `logs/2026-12-23.txt`:

```text
2026-12-23 09:05:07 | Customer said: My coffee was cold please refund | Decision: APPROVE | Action: Sent refund approval email to customer name@example.com via Resend.
```

- Each line contains the date and time, what the customer said, the decision (`APPROVE`, `REJECT`, or `ASK_MANAGER`), and what BrewAssist did (email sent/simulated/failed/skipped, or asked for the customer's email address).
- New lines are always appended. Existing lines are never deleted or overwritten.
- The `logs/` folder is created automatically and is ignored by Git (`.gitignore` contains `logs/`), so customer conversations stay on your computer.

## Brand assets

The `assets/` folder contains ready-to-use BrewAssist icons: an original friendly transformer-style robot mascot in the same coffee brown, cream and orange palette.

| File | Use |
| --- | --- |
| `assets/brewassist-icon.gif` | Looping animated robot icon with waving arm, blinking eyes, pulsing antenna and glowing chest core (384×384, 24 frames, transparent rounded corners) |
| `assets/brewassist-icon.png` | Static high-resolution robot logo (512×512) |
| `assets/brewassist-icon.svg` | Scalable animated robot SVG that loops in any browser |

## How the app works

| File | Purpose |
| --- | --- |
| `main.jsx` | Loads `.env`, loads the SOP PDF, checks `GEMINI_API_KEY`, and starts the Ink chat screen. |
| `env.js` | Loads `.env` from this project folder before other modules run. |
| `sop.js` | Reads `Cafe refund SOP.pdf` and extracts its text. |
| `assistant.js` | Picks available Gemini Flash models, builds instructions from the SOP text, supports tone presets, retries 503/429 errors, and remembers the conversation. |
| `email.js` | Extracts customer emails and sends approval, rejection, or manager notification emails (Resend API, SMTP, or simulation). |
| `logger.js` | Appends one line per refund decision to `logs/YYYY-MM-DD.txt` without deleting earlier lines. |
| `app.jsx` | Premium café-themed BrewAssist terminal UI: robot mascot banner, animated robot icon, colored decision cards, animated typing indicator, commands, email delivery results, and decision logging. |
| `assets/` | Animated GIF, static PNG, and animated SVG BrewAssist transformer-style robot logos. |

## Troubleshooting

- **`GEMINI_API_KEY is not set`** - Add `GEMINI_API_KEY=...` to `.env` or set `$env:GEMINI_API_KEY` in the same PowerShell window, then restart.
- **`Gemini rejected the API key`** - Create a fresh key at <https://aistudio.google.com/apikey> and restart.
- **`503 UNAVAILABLE` / "temporarily unavailable"** - Temporary Gemini server problem, not an API key problem. The app already retries 3 times and tries other available Flash models. Wait a minute and try again.
- **`Missing required file "Cafe refund SOP.pdf"`** - Put `Cafe refund SOP.pdf` in this folder.
- **`MANAGER_EMAIL is not configured`** - Add `MANAGER_EMAIL=...` (or `MANAGER_MAIL=...`) to `.env` or PowerShell.
- **`Email: Delivery failed - Resend API error: ...`** - Check `RESEND_API_KEY`. If the message says you can only send to your own email address, verify a domain at <https://resend.com/domains> and set `SENDER_MAIL` to an address on that domain.
- **`Email: Delivery failed` (SMTP)** - Check the SMTP settings. For Gmail, use an App Password, not your normal password, and set `SMTP_FROM` to your Gmail address.
- **Quit anytime** - Type `/exit` (or `exit`) and press Enter, or press `Ctrl+C`.
