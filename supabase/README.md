# Supabase setup

1. Create a Supabase project on the free plan.
2. Run `migrations/202612220001_auth_and_audit.sql` in the SQL Editor.
3. Create the first user in Authentication > Users.
4. Replace the example email in the bootstrap SQL and run it to make that user an administrator.
5. Configure the email template to include `{{ .Token }}` when using the six-digit verification flow.
6. Deploy the Edge Functions with the Supabase CLI:

```powershell
supabase functions deploy admin-users --no-verify-jwt
supabase functions deploy admin-user-action --no-verify-jwt
supabase functions deploy write-operation-log --no-verify-jwt
```

`SUPABASE_SERVICE_ROLE_KEY` stays in Supabase Function secrets. It is never copied into `.env.local`, GitHub Actions, or the browser bundle.

## Local environment

```powershell
Copy-Item .env.example .env.local
```

Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then run `npm run dev`.
