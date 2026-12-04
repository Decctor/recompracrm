// Service clients are constructed at import time; no test calls a real service. Placeholders keep
// constructors from throwing without hiding a real value when one is set.
process.env.RESEND_API_KEY ??= "re_test_unused";
process.env.STRIPE_SECRET_KEY ??= "sk_test_unused";
process.env.SUPABASE_DB_URL ??= "postgres://unused:unused@127.0.0.1:1/unused";
