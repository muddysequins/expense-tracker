# Expenses — iPhone PWA + Google Sheets Expense Tracker

A fast, simple, iPhone-installable web app (PWA) for logging shared expenses directly to a Google Sheet, with zero OAuth re-login friction and full offline support.

## Features
- **Instant entry**: Opens straight to the form with today's date and your last-used currency (defaulting to `USD`).
- **Dynamic dropdowns**: Categories and Payment Methods are pulled from tabs in your Google Sheet.
- **"Other" auto-save**: Selecting **Other…** reveals a manual text box and automatically adds the new option to your Google Sheet tab for next time.
- **Notes & Auto-tagging**: Optional notes field plus per-phone **Logged By** name tagging.
- **Recent entries**: View the last 20 logged expenses right inside the app.
- **Offline queue**: Log expenses with no signal — they queue locally and sync automatically when you're back online (with deduplication so nothing double-logs).
- **One-tap Partner Setup**: Copy a setup link to text to your partner so their phone connects automatically.

---

## Step 1: Set Up the Google Sheet & Apps Script (~2 minutes)

1. Create a new Google Sheet in your Google Account (e.g., name it **Shared Expenses**).
2. In the menu bar, click **Extensions → Apps Script**.
3. Delete any starter code in `Code.gs` and paste the entire contents of [`google-apps-script/Code.gs`](./google-apps-script/Code.gs).
4. Near the top of `Code.gs`, change `API_SECRET` to your own private passphrase:
   ```javascript
   const API_SECRET = 'your-private-passphrase-here';
   ```
5. Click **Save** (floppy disk icon).
6. *(Optional)* Select `setupSheets` in the toolbar dropdown and click **Run** to immediately create the `Expenses`, `Categories`, and `Payment Methods` tabs (Google will ask you to authorize your own script once). If you skip this, the tabs will be created automatically on first sync.
7. Click **Deploy → New deployment**:
   - Click the gear icon next to *Select type* and choose **Web app**.
   - **Execute as**: `Me`
   - **Who has access**: `Anyone` *(protected by your `API_SECRET` passphrase)*.
   - Click **Deploy** and authorize if prompted.
8. Copy the **Web app URL** (it ends in `/exec`).

> **Tip:** You can edit the `Categories` and `Payment Methods` tabs in your Google Sheet anytime (add, rename, or reorder rows in Column A) and tap **Refresh Lists** in the app.

---

## Step 2: Host the Static Web App (Free)

Because this is a pure static site (no build step required), you can host it anywhere in seconds:

- **Netlify Drop (fastest)**: Go to [app.netlify.com/drop](https://app.netlify.com/drop) and drag-and-drop this `expense-tracker` folder (you don't need to include the `google-apps-script` folder, though it's harmless).
- **GitHub Pages**: Push this folder to a GitHub repo and enable **Settings → Pages → Deploy from branch**.
- **Vercel**: Run `npx vercel` inside this folder or import the GitHub repo.

---

## Step 3: Install on iPhone & Connect

1. Open your hosted app URL in **Safari** on your iPhone.
2. Tap the **Share** button (square with upward arrow) → **Add to Home Screen** → **Add**.
3. Open the new **Expenses** app from your Home Screen.
4. Go to the **Settings** tab:
   - Paste your **Apps Script Web App URL**
   - Enter your **Secret Passphrase** (`API_SECRET`)
   - Enter **Your Name** (for the `Logged By` column)
   - Tap **Save & Sync Lists**

---

## Step 4: Set Up Your Partner's iPhone

1. In your app's **Settings** tab, tap **Copy Partner Link** and text it to your partner.
2. Have them open the link in **Safari**, add it to their **Home Screen**, or open it right there — the Sheet URL and passphrase will be pre-filled automatically.
3. They just type their own name in **Your Name** and tap **Save & Sync Lists**.

---

## Local Testing

You can preview the app locally with any static server:
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080` in your browser.
