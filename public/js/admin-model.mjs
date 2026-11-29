import { categories, resources } from './directory-model.mjs';
import { normalizeResourceRow } from './resource-adapter.mjs';

export const adminCategories = categories.map(category => category.singular);
export const readFlag = value => {
  if ([true, 1, '1'].includes(value)) return true;
  if ([false, 0, '0'].includes(value)) return false;
  throw new TypeError('Expected a MySQL boolean.');
};
const optionalText = value => typeof value === 'string' && value.trim() ? value.trim() : null;

// These are form/service arguments, not an HTTP request contract.
export function validateResource(input = {}) {
  const fields = {}, errors = {};
  for (const [key, label, max, required] of [
    ['name', 'Resource name', 150, true], ['building', 'Building', 120, true],
    ['tags', 'Tags', 255, false], ['currentCondition', 'Recorded condition', 50, false],
  ]) {
    fields[key] = optionalText(input[key]);
    if (required && !fields[key]) errors[key] = `${label} is required.`;
    else if (fields[key]?.length > max) errors[key] = `${label} must be ${max} characters or fewer.`;
  }
  fields.category = input.category;
  if (!adminCategories.includes(fields.category)) errors.category = 'Choose one of the four resource categories.';
  for (const key of ['openingHour', 'closingHour']) {
    const value = optionalText(input[key]);
    fields[key] = value;
    if (value && !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) errors[key] = 'Enter a 24-hour time, including seconds if needed.';
  }
  for (const [key, label, limit, integer] of [
    ['maxCapacity', 'Capacity', 4294967295, true], ['latitude', 'Latitude', 90, false], ['longitude', 'Longitude', 180, false],
  ]) {
    const raw = input[key];
    const value = raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim()) ? null : Number(raw);
    fields[key] = value;
    const invalid = !['string', 'number'].includes(typeof raw) || !Number.isFinite(value) || Math.abs(value) > limit ||
      (integer ? !Number.isInteger(value) || value < 0 || !/^\d+$/.test(String(raw).trim()) :
        Math.abs(value * 1e6 - Math.round(value * 1e6)) > 0.0000001);
    if (value !== null && invalid) errors[key] = integer ? 'Enter a whole number from 0 to 4294967295.' : `${label} must be between ${-limit} and ${limit}, with at most six decimal places.`;
  }
  try { fields.isActive = readFlag(input.isActive); } catch { errors.isActive = 'Choose an active status.'; }
  return { fields, errors, valid: Object.keys(errors).length === 0 };
}

export function resourceFromRow(row) {
  const resource = normalizeResourceRow(row);
  const checked = validateResource({
    ...row, openingHour: row.opening_hour, closingHour: row.closing_hour, maxCapacity: row.max_capacity,
    currentCondition: row.current_condition, latitude: row.latitude, longitude: row.longitude, isActive: row.is_active,
  });
  if (!checked.valid) throw new TypeError('Invalid resource fields.');
  return { id: resource.id, ...checked.fields };
}

const id = value => {
  if (!['string', 'number'].includes(typeof value) || !/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw new TypeError('Invalid report identifier.');
  return String(Number(value));
};
export function reportFromRow(row) {
  if (!row || typeof row !== 'object' || !optionalText(row.reported_condition)) throw new TypeError('Invalid report.');
  const count = value => {
    if (!['string', 'number'].includes(typeof value) || String(value).trim() === '' || !Number.isSafeInteger(Number(value)) || Number(value) < 0) throw new TypeError('Invalid vote count.');
    return Number(value);
  };
  return {
    id: id(row.id), resourceId: id(row.resource_id), condition: row.reported_condition.trim(),
    comment: optionalText(row.comment), moderated: readFlag(row.is_moderated),
    author: [optionalText(row.author_first_name), optionalText(row.author_last_name)].filter(Boolean).join(' ') || 'Name not provided',
    createdAt: optionalText(row.created_at), confirms: count(row.confirm_count), disputes: count(row.dispute_count),
  };
}

export function uniqueRows(rows, normalize) {
  if (!Array.isArray(rows)) throw new TypeError('Expected an array.');
  const items = rows.map(normalize);
  if (new Set(items.map(item => item.id)).size !== items.length) throw new TypeError('Duplicate identifiers.');
  return items;
}

export function previewData() {
  const items = resources.map((resource, index) => ({
    id: `preview-resource-${index + 1}`, name: resource.name, building: resource.building,
    category: categories.find(category => category.id === resource.category).singular,
    tags: resource.features.join(', '), openingHour: null, closingHour: null, maxCapacity: null,
    currentCondition: null, latitude: null, longitude: null, isActive: index !== resources.length - 1,
  }));
  const reports = [
    ['Quiet', 'Plenty of space for individual study.', false],
    ['Busy', 'Several workstations are in use.', false],
    ['Crowded', 'The seating area is busy between classes.', false],
    ['Out of paper', 'Please check the paper tray.', true],
    ['Quiet', 'A sample report to review before restoring.', true],
  ].map(([condition, comment, moderated], index) => ({
    id: `preview-report-${index + 1}`, resourceId: items[index].id, condition, comment, moderated,
    author: `Sample student ${index + 1}`, createdAt: 'Sample timestamp', confirms: index % 3, disputes: index % 2,
  }));
  return { resources: items, reports };
}

export function filterAdminResources(items, { query = '', category = '', status = '' } = {}) {
  const search = query.trim().toLowerCase();
  return items.filter(item => (!category || item.category === category) &&
    (!status || item.isActive === (status === 'active')) &&
    (!search || [item.name, item.building, item.tags || ''].join(' ').toLowerCase().includes(search)));
}

export function filterAdminReports(items, resources, { query = '', status = 'pending' } = {}) {
  const search = query.trim().toLowerCase();
  return items.filter(item => (!status || item.moderated === (status === 'moderated')) &&
    (!search || [resources.find(resource => resource.id === item.resourceId)?.name || '', item.condition, item.comment || '', item.author].join(' ').toLowerCase().includes(search)));
}
