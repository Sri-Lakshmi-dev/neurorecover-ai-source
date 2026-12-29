# NeuroRecover Deployment Guide (Next.js + Supabase)

## 1. Create & Configure Supabase
1. Create a new project in [Supabase](https://supabase.com).
2. Open the **SQL Editor** in Supabase and run the entire contents of `supabase/schema.sql`.
   - This creates `profiles`, `clinician_patients`, `user_baselines`, `assessment_sessions`, triggers, and Row-Level Security (RLS) policies.
3. In **Authentication → URL Configuration**:
   - Set **Site URL** to your production domain (e.g., `https://your-app.vercel.app`) or `http://localhost:3000` for local testing.
   - Add `<your-url>/auth/callback` to **Redirect URLs**.

## 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your Supabase credentials:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
```

> Keep `SUPABASE_SERVICE_ROLE_KEY` strictly on the server/CLI — never expose it to the browser.

## 3. Run Locally
```bash
npm run dev
```
Visit `http://localhost:3000`, create an account at `/login`, and test `/assess/keystroke`, `/assess/mouse`, and `/dashboard`.

*(Optional)* To import the included demo datasets into an existing user account:
```bash
SEED_USER_ID=<user-uuid-from-supabase-auth> npm run seed:supabase
```

## 4. Deploy to Vercel
1. Push the repository to GitHub/GitLab/Bitbucket.
2. Import the repository in **Vercel**.
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel Project Settings → Environment Variables.
4. Deploy (`npm run build` / `next build`).
