// npm run db:show                    -> prints every table in the database
// npm run db:show -- tuition_jobs    -> prints only the given table(s)
const { openDatabase } = require('./database');

const db = openDatabase();
const allTables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all()
    .map((r) => r.name);

const wanted = process.argv.slice(2);
const tables = wanted.length ? allTables.filter((t) => wanted.includes(t)) : allTables;

for (const table of tables) {
    const rows = db.prepare(`SELECT * FROM "${table}"`).all().map((r) => {
        const row = { ...r };
        if (row.password_hash) row.password_hash = `${row.password_hash.slice(0, 10)}…`;
        if (table === 'sessions' && row.token) row.token = `${row.token.slice(0, 10)}…`;
        return row;
    });
    console.log(`\n=== ${table} (${rows.length} rows) ===`);
    if (rows.length) console.table(rows);
}
db.close();
