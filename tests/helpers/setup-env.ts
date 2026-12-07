// Test-only environment. Runs before any test module is imported.
process.env.JWT_SECRET ??= "test-only-jwt-secret-not-for-production-use";
process.env.HAMI_WEB_ORIGINS ??= "http://localhost:8081";
delete process.env.DATABASE_URL;
delete process.env.S3_ENDPOINT;
delete process.env.S3_BUCKET;
delete process.env.S3_ACCESS_KEY_ID;
delete process.env.S3_SECRET_ACCESS_KEY;
