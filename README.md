# Bakery POS — Phase 1 (Auth + POS + Inventory)

A working slice of the full system: login with roles, a POS screen that sells
products and automatically deducts inventory, and the database schema
everything else (production, peddling, credit, cash fund, reports,
multi-branch) will build on next.

The frontend (`backend/public/`) is served by the same Node app as the API,
so the whole thing is **one deployable app with one public URL** — no
separate frontend host, no CORS headaches.

---

## Part A — Run it on your own computer first

### 1. Set up the database
```bash
mysql -u root -p < bakery_pos_schema.sql
```
Then add a branch and a couple of test products:
```sql
INSERT INTO branches (branch_name, is_main_branch) VALUES ('Main Branch', TRUE);

INSERT INTO products (product_name, category_id, base_unit_id, cost_price, selling_price)
VALUES ('Pandesal', 1, 1, 2.00, 3.50);

INSERT INTO inventory (product_id, branch_id, quantity_on_hand, reorder_level)
VALUES (1, 1, 200, 20);
```

### 2. Set up the backend
```bash
cd backend
npm install
cp .env.example .env
```
Edit `.env` with your MySQL credentials and a long random `JWT_SECRET`.

Create your first login:
```bash
node create_admin.js admin YourStrongPassword "Your Name" 1
```

Start it:
```bash
npm start
```
Open **http://localhost:4000** in your browser — it takes you straight to
the login page. Sign in and you're on the POS screen.

---

## Part B — Put it live on the internet (a real URL)

The simplest reliable path for a Node + MySQL app like this is **Railway**
(railway.com) — it hosts your app and your database together, and gives you
HTTPS and a public URL automatically. No server setup, no Nginx, no
certificates to manage yourself.

### 1. Put your code on GitHub
Railway deploys from a GitHub repo.
```bash
cd bakery-app
git init
git add .
git commit -m "Initial commit"
```
Create a new repo on github.com (empty, no README), then:
```bash
git remote add origin https://github.com/<your-username>/bakery-pos.git
git branch -M main
git push -u origin main
```

### 2. Create the Railway project
1. Go to railway.com → sign in with GitHub.
2. **New Project → Deploy from GitHub repo** → pick `bakery-pos`.
3. Railway detects it's Node.js and starts building automatically using your
   `package.json` (the `Procfile` tells it to run `node src/server.js`).
   - If it can't find `package.json` because it's inside `backend/`, open the
     service **Settings → Root Directory** and set it to `backend`.

### 3. Add the MySQL database
1. In the same Railway project: **New → Database → Add MySQL**.
2. Once it's provisioned, open the MySQL service → **Data** tab → run your
   `bakery_pos_schema.sql` there (Railway's data tab lets you run a SQL
   file/query directly), or connect with the credentials Railway gives you
   using a local MySQL client (`mysql -h <host> -P <port> -u <user> -p`).

### 4. Connect the app to the database
In your **web service** (not the database) → **Variables** tab, add:
```
DB_HOST=<from the MySQL service's "Connect" tab>
DB_PORT=<same>
DB_USER=<same>
DB_PASSWORD=<same>
DB_NAME=railway
DB_SSL=true
JWT_SECRET=<a long random string — don't reuse your local one>
JWT_EXPIRES_IN=8h
```
Railway shows all the MySQL connection values under the database service's
**Connect** tab — copy them in exactly.

### 5. Create your admin login on the live database
From your own computer, temporarily point your local `.env` at the live
database (same values as step 4) and run:
```bash
node create_admin.js admin YourStrongPassword "Your Name" 1
```
Then switch your local `.env` back to your local database.

### 6. You're live
Railway gives your web service a public URL like
`https://bakery-pos-production.up.railway.app`. Open it — same login page,
same POS. Any branch device with a browser and internet can now use that URL.

Optional: **Settings → Networking → Custom Domain** if you own a domain and
want something like `pos.yourbakery.com` instead.

---

## What's next

This phase covers: login/logout, roles (Admin, Owner, Cashier, Product
Encoder, Baker), product CRUD, live inventory, and a full POS sale that
deducts stock, logs a stock movement, opens a Pay Later charge if needed, and
generates a receipt number.

Still to build on this same schema: Bread Production, Peddling
(bread/coke/water), Pay Later balance views, Services, Expenses, Cash Fund
reconciliation, Kitchen Issuance, Reports/Analytics, Multi-Branch admin
dashboard, and Audit log viewer — each following the same pattern
(controller → route → protected by role → page calling the API), and each
just needs redeploying (push to GitHub, Railway auto-redeploys).
