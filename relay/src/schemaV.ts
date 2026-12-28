// The schema's version a deploy brings (storeSchema.ts MIGRATIONS.length, test/schema.test.ts holds them equal): a
// literal, so relay.yml's post-deploy check reads it with plain node (no imports).
export const SCHEMA_V = 23;
