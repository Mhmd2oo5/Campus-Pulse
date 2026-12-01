async function requestJson(url, { method = 'GET', body, signal } = {}) {
  const res = await fetch(url, {
    method,
    credentials: 'include',
    cache: 'no-store',
    signal,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const err = new Error(payload?.message || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }

  return payload;
}

function toBackendResourcePayload(fields = {}) {
  return {
    name: fields.name,
    building: fields.building,
    category: fields.category,
    tags: fields.tags,
    openingHour: fields.openingHour,
    closingHour: fields.closingHour,
    maxCapacity: fields.maxCapacity,
    currentCondition: fields.currentCondition,
    latitude: fields.latitude,
    longitude: fields.longitude,
    isActive: fields.isActive
  };
}

function toModelResourceRow(resource = {}) {
  return {
    id: String(resource.id),
    name: resource.name,
    building: resource.building,
    category: resource.category,
    tags: Array.isArray(resource.tags) ? resource.tags.join(', ') : (resource.tags ?? ''),
    opening_hour: resource.openingHour ?? null,
    closing_hour: resource.closingHour ?? null,
    max_capacity: resource.maxCapacity ?? null,
    current_condition: resource.currentCondition ?? null,
    latitude: resource.latitude ?? null,
    longitude: resource.longitude ?? null,
    is_active: resource.isActive ? 1 : 0
  };
}

function toModelReportRow(report = {}) {
  return {
    id: String(report.id),
    resource_id: String(report.resourceId),
    reported_condition: report.condition,
    comment: report.comment ?? null,
    is_moderated: report.moderated ? 1 : 0,
    author_first_name: report.author || 'Student',
    author_last_name: '',
    created_at: report.createdAt ?? null,
    confirm_count: Number(report.confirms ?? 0),
    dispute_count: Number(report.disputes ?? 0)
  };
}

export const adminApi = Object.freeze({
  async getSession({ signal } = {}) {
    const data = await requestJson('/api/auth/me', { signal });
    if (!data?.authenticated || !data.user) {
      return { authenticated: false, is_admin: false };
    }
    return {
      authenticated: true,
      is_admin: Boolean(data.user.is_admin),
      user: data.user
    };
  },

  async getAllResources(_opts, { signal } = {}) {
    const data = await requestJson('/api/admin/workspace', { signal });
    return (data?.resources || []).map(toModelResourceRow);
  },

  async getAllReports(_opts, { signal } = {}) {
    const data = await requestJson('/api/admin/workspace', { signal });
    return (data?.reports || []).map(toModelReportRow);
  },

  async createResource(fields, { signal } = {}) {
    const data = await requestJson('/api/admin/resources', {
      method: 'POST',
      body: toBackendResourcePayload(fields),
      signal
    });
    return toModelResourceRow(data.resource);
  },

  async updateResource(resourceId, fields, { signal } = {}) {
    const data = await requestJson(`/api/admin/resources/${encodeURIComponent(resourceId)}`, {
      method: 'PUT',
      body: toBackendResourcePayload(fields),
      signal
    });
    return toModelResourceRow(data.resource);
  },

  async setResourceActiveStatus(resourceId, isActive, { signal } = {}) {
    const data = await requestJson(`/api/admin/resources/${encodeURIComponent(resourceId)}/status`, {
      method: 'PATCH',
      body: { isActive: Boolean(isActive) },
      signal
    });
    return toModelResourceRow(data.resource);
  },

  async setReportModerated(reportId, moderated, { signal } = {}) {
    const data = await requestJson(`/api/admin/reports/${encodeURIComponent(reportId)}/moderation`, {
      method: 'PATCH',
      body: { moderated: Boolean(moderated) },
      signal
    });
    return toModelReportRow(data.report);
  },

  async deleteResource(resourceId, { signal } = {}) {
    return requestJson(`/api/admin/resources/${encodeURIComponent(resourceId)}`, {
      method: 'DELETE',
      signal
    });
  }
});