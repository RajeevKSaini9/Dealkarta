import { initStore, resetAndSeedStore } from './store.js';

async function main() {
  const mode = await initStore();
  console.log(`DealKarta datastore initialized (${mode}).`);
  await resetAndSeedStore();
  console.log('Seeded all 33 DealKarta collections successfully.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
