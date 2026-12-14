// Updates the system expense and income categories in Firestore:
// 1. creates the missing ones (fixed ids: running it again updates them instead of duplicating them)
// 2. fixes icons that did not represent their category
// 3. gives a default color to the ones still in black on white (the saving ones already have it)
// Only icon/color fields are written on existing categories. What each user customized lives in
// user_categories and keeps winning over these defaults.
//
// Usage (from the project root):
//   npm i --no-save firebase-admin
//   node scripts/seed-system-categories.mjs path/to/service-account.json           -> shows what it would write
//   node scripts/seed-system-categories.mjs path/to/service-account.json --write   -> writes
//
// The key comes from Firebase console > Project settings > Service accounts > Generate new private key.
// Never commit it: scripts/*.json is in .gitignore.
import { readFileSync } from 'node:fs'
import { initializeApp, cert } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

// name is a translation key (src/assets/i18n).
// Expense and income ones get their color below; saving ones bring theirs and earnsInterest, like the first saving ones
const newCategories = [
  { id: 'system-expense-supermarket', type: 'Expense', name: 'Supermarket', icon: 'local_grocery_store' },
  { id: 'system-expense-utilities', type: 'Expense', name: 'Utilities', icon: 'bolt' },
  { id: 'system-expense-subscriptions', type: 'Expense', name: 'Subscriptions', icon: 'subscriptions' },
  { id: 'system-expense-pets', type: 'Expense', name: 'Pets', icon: 'pets' },
  { id: 'system-expense-personal-care', type: 'Expense', name: 'Personal care', icon: 'content_cut' },
  { id: 'system-expense-fuel', type: 'Expense', name: 'Fuel', icon: 'local_gas_station' },
  { id: 'system-expense-insurance', type: 'Expense', name: 'Insurance', icon: 'shield' },
  { id: 'system-expense-loan-payments', type: 'Expense', name: 'Loan payments', icon: 'payments' },
  { id: 'system-expense-children', type: 'Expense', name: 'Children', icon: 'child_care' },
  { id: 'system-expense-shows', type: 'Expense', name: 'Shows', icon: 'theater_comedy' },
  { id: 'system-expense-raffles', type: 'Expense', name: 'Raffles', icon: 'confirmation_number' },
  { id: 'system-expense-paperwork', type: 'Expense', name: 'Paperwork and fees', icon: 'assignment' },
  { id: 'system-expense-family-support', type: 'Expense', name: 'Family support', icon: 'family_restroom' },
  { id: 'system-expense-pharmacy', type: 'Expense', name: 'Pharmacy', icon: 'medication' },
  { id: 'system-expense-rent', type: 'Expense', name: 'Rent', icon: 'key' },
  { id: 'system-expense-donations', type: 'Expense', name: 'Donations', icon: 'favorite' },
  { id: 'system-expense-bank-fees', type: 'Expense', name: 'Bank fees', icon: 'price_change' },
  { id: 'system-expense-home-repairs', type: 'Expense', name: 'Home repairs', icon: 'build' },
  { id: 'system-expense-domestic-help', type: 'Expense', name: 'Domestic help', icon: 'cleaning_services' },
  { id: 'system-expense-taxi', type: 'Expense', name: 'Taxi and ride apps', icon: 'local_taxi' },
  { id: 'system-income-christmas-bonus', type: 'Income', name: 'Christmas bonus', icon: 'redeem' },
  { id: 'system-income-freelance', type: 'Income', name: 'Freelance', icon: 'work' },
  { id: 'system-income-interest', type: 'Income', name: 'Interest', icon: 'percent' },
  { id: 'system-income-rent', type: 'Income', name: 'Rent income', icon: 'real_estate_agent' },
  { id: 'system-income-gifts', type: 'Income', name: 'Gifts received', icon: 'volunteer_activism' },
  { id: 'system-income-pension', type: 'Income', name: 'Pension', icon: 'elderly' },
  { id: 'system-income-family-support', type: 'Income', name: 'Family support', icon: 'diversity_3' },
  { id: 'system-income-bonus', type: 'Income', name: 'Bonus', icon: 'stars' },
  { id: 'system-saving-emergency', type: 'Saving', name: 'Emergency fund', icon: 'health_and_safety', earnsInterest: false, color: '#00897b', backgroundColor: '#b2dfdb' },
  { id: 'system-saving-foreign-currency', type: 'Saving', name: 'Foreign currency', icon: 'currency_exchange', earnsInterest: true, color: '#43a047', backgroundColor: '#c8e6c9' },
  { id: 'system-saving-crypto', type: 'Saving', name: 'Cryptocurrencies', icon: 'currency_bitcoin', earnsInterest: true, color: '#fb8c00', backgroundColor: '#ffe0b2' },
  { id: 'system-saving-retirement', type: 'Saving', name: 'Retirement fund', icon: 'beach_access', earnsInterest: true, color: '#3949ab', backgroundColor: '#c5cae9' },
]

// Existing categories whose icon did not represent them (by name, the ids are random)
const iconFixes = {
  Department: 'apartment',
  Awards: 'emoji_events',
  Teaching: 'school',
  'Extra work': 'handyman',
}

// Pairs of the app presets (icon color on a light background of the same color); yellow is left out, it is hard to read
const palette = [
  { color: '#e53935', backgroundColor: '#ffcdd2' },
  { color: '#1e88e5', backgroundColor: '#bbdefb' },
  { color: '#43a047', backgroundColor: '#c8e6c9' },
  { color: '#fb8c00', backgroundColor: '#ffe0b2' },
  { color: '#8e24aa', backgroundColor: '#e1bee7' },
  { color: '#00897b', backgroundColor: '#b2dfdb' },
  { color: '#d81b60', backgroundColor: '#f8bbd0' },
  { color: '#3949ab', backgroundColor: '#c5cae9' },
  { color: '#6d4c41', backgroundColor: '#d7ccc8' },
]
const isDefault = (category) =>
  (category.color ?? '#000000').toLowerCase() === '#000000' && (category.backgroundColor ?? '#ffffff').toLowerCase() === '#ffffff'

const [keyPath, flag] = process.argv.slice(2)
if (!keyPath) {
  console.error('Missing the service account key path. See the usage at the top of this file.')
  process.exit(1)
}
const write = flag === '--write'

const serviceAccount = JSON.parse(readFileSync(keyPath, 'utf8'))
initializeApp({ credential: cert(serviceAccount) })
const db = getFirestore()

console.log(`Project: ${serviceAccount.project_id}${write ? '' : ' (dry run: add --write to save)'}`)
const snapshot = await db.collection('categories').where('owner', '==', 'system').get()
const existing = new Map(snapshot.docs.map(x => [x.id, x.data()]))
// What each category will have after the script: existing ones plus the new ones
const result = new Map(existing)
const writes = new Map()
const addWrite = (id, data) => writes.set(id, { ...(writes.get(id) ?? {}), ...data })

for (const { id, ...data } of newCategories) {
  const sameName = [...existing].find(([otherId, x]) => otherId !== id && x.name === data.name && x.type === data.type)
  if (sameName) {
    console.log(`skip   ${data.type.padEnd(7)} ${data.name}: already exists as ${sameName[0]}`)
    continue
  }
  const document = { ...data, owner: 'system', active: true }
  const current = existing.get(id)
  // Already created by a previous run with the same data: nothing to write
  if (current && Object.entries(document).every(([key, value]) => current[key] === value)) {
    console.log(`exists ${data.type.padEnd(7)} ${data.name}  categories/${id}`)
    continue
  }
  console.log(`${current ? 'update' : 'create'} ${data.type.padEnd(7)} ${data.name} (${data.icon})  categories/${id}`)
  result.set(id, { ...(current ?? {}), ...document })
  addWrite(id, document)
}

for (const [id, category] of existing) {
  const icon = iconFixes[category.name]
  if (icon && category.icon !== icon) {
    console.log(`icon   ${category.type.padEnd(7)} ${category.name}: ${category.icon} -> ${icon}`)
    result.set(id, { ...result.get(id), icon })
    addWrite(id, { icon })
  }
}

for (const type of ['Expense', 'Income']) {
  // Sorted by name, so the next category in the list gets the next color and two neighbors never look the same
  const categories = [...result]
    .filter(([, x]) => (x.type ?? '').toLowerCase() === type.toLowerCase())
    .sort(([, a], [, b]) => String(a.name).localeCompare(String(b.name)))
  categories.forEach(([id, category], index) => {
    if (!isDefault(category)) {
      console.log(`keep   ${type.padEnd(7)} ${category.name} (${category.color} on ${category.backgroundColor})`)
      return
    }
    // The next color of the palette that neither neighbor in the list already has
    const neighbors = [categories[index - 1], categories[index + 1]].filter(Boolean).map(([, x]) => x.color)
    const colors = [...Array(palette.length).keys()]
      .map(offset => palette[(index + offset) % palette.length])
      .find(x => !neighbors.includes(x.color))
    console.log(`color  ${type.padEnd(7)} ${category.name} -> ${colors.color} on ${colors.backgroundColor}`)
    category.color = colors.color
    category.backgroundColor = colors.backgroundColor
    addWrite(id, colors)
  })
}

console.log(`${writes.size} documents to write`)
if (write && writes.size > 0) {
  const batch = db.batch()
  for (const [id, data] of writes) {
    batch.set(db.collection('categories').doc(id), data, { merge: true })
  }
  await batch.commit()
  console.log('Done.')
}
