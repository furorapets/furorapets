// Isolate automated Vitest suite from outbound SMTP and remote Turso Cloud DB
process.env.SMTP_HOST = '';
process.env.SMTP_USER = '';
process.env.SMTP_PASS = '';
process.env.TURSO_DATABASE_URL = '';
process.env.TURSO_AUTH_TOKEN = '';
process.env.TURSO_TOKEN = '';
process.env.LIBSQL_AUTH_TOKEN = '';
process.env.DATABASE_URL = 'file:./test.db';
