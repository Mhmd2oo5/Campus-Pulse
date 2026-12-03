import { categories } from './directory-model.mjs';

const artByCategory = { study: 'library', labs: 'lab', printers: 'print', food: 'cafe' };
const text = value => typeof value === 'string' ? value.trim() : '';

function resourceId(value) {
  if (!['string', 'number'].includes(typeof value) || !/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) {
    throw new TypeError('Resource id must be a positive integer.');
  }
  return String(Number(value));
}

function activeFlag(value) {
  if ([true, 1, '1'].includes(value)) return true;
  if ([false, 0, '0'].includes(value)) return false;
  throw new TypeError('Resource is_active must be a MySQL boolean.');
}

function timeOfDay(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(text(value));
  return match ? `${match[1]}:${match[2]}` : null;
}

export function openingHours(opening, closing) {
  const start = timeOfDay(opening);
  const end = timeOfDay(closing);
  if (start && end) return `${start} – ${end}${end < start ? ' (next day)' : ''}`;
  if (start) return `Opens at ${start} · closing time not provided`;
  if (end) return `Closes at ${end} · opening time not provided`;
  return 'Not provided';
}

function coordinate(value, limit) {
  if (value === null || value === undefined || value === '' || !['string', 'number'].includes(typeof value)) return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
}

// Read-side names come directly from RESOURCE_COLUMNS in resourceService.cjs.
// Description is optional until its database migration is supplied. No floor,
// images, or authoritative report freshness fields exist on the resource row.
export function normalizeResourceRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new TypeError('Invalid resource record.');
  const category = categories.find(category => category.singular === row.category);
  if (!category || !text(row.name) || !text(row.building)) throw new TypeError('Resource name, building, or category is invalid.');
  const condition = text(row.current_condition);
  const capacity = row.max_capacity;
  const hasCapacity = ['string', 'number'].includes(typeof capacity) && String(capacity).trim() !== '' && Number.isSafeInteger(Number(capacity)) && Number(capacity) >= 0;
  return {
    id: resourceId(row.id),
    name: text(row.name),
    building: text(row.building),
    location: text(row.building),
    category: category.id,
    databaseCategory: category.singular,
    description: text(row.description) || 'No description has been provided for this resource.',
    features: [...new Set(text(row.tags).split(',').map(tag => tag.trim()).filter(Boolean))],
    capacity: hasCapacity ? String(Number(capacity)) : 'Not provided',
    openingHours: openingHours(row.opening_hour, row.closing_hour),
    condition: !condition || condition.toLowerCase() === 'unknown' ? 'Unknown' : condition,
    active: activeFlag(row.is_active),
    latitude: coordinate(row.latitude, 90),
    longitude: coordinate(row.longitude, 180),
    source: 'database',
    art: artByCategory[category.id],
  };
}

export function normalizeResourceRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError('Expected a resource array.');
  const resources = rows.map(normalizeResourceRow);
  if (new Set(resources.map(resource => resource.id)).size !== resources.length) throw new TypeError('Duplicate resource ids.');
  return resources;
}
