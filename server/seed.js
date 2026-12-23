const { seedCategories, applyMerges } = require('./categories');

// The app starts with categories only. Products come from the "Add products" admin page,
// server/catalog.json (loaded on every start) and the store feeds. Nothing here is sample data.
function seed(db) {
  const added = seedCategories(db);
  // Then merge duplicate categories once (e.g. "Beauty" into "Beauty & Personal Care"; see categories.js).
  const merged = applyMerges(db);
  if (merged.length) console.log(`Categories merged: ${merged.join(', ')}.`);
  return added || merged.length > 0;
}

module.exports = { seed };
