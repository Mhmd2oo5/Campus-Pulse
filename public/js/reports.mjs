// Reports panel (Member 2): estimated status, report form, report history and
// confirm/dispute voting for ONE resource.
//
// Usage (also from Member 3's resource dialog):
//   import { mountReportsPanel } from './reports.mjs';
//   const panel = mountReportsPanel(containerElement, resourceId, { onLoaded(data) {} });
//   panel.destroy();   // stops background refresh
//
// It only needs: GET/POST /api/resources/:id/reports and PUT/DELETE /api/reports/:id/vote.

import { apiRequest, ApiClientError, el, loginUrl, notifyDataChanged, onDataChanged, statusClass, timeAgo } from './reporting-common.mjs';

const REFRESH_MS = 60_000;
let uid = 0;

export function mountReportsPanel(root, resourceId, { onLoaded } = {}) {
  const id = `rp${++uid}`;
  const state = { data: null, showExpired: false, busyVotes: new Set(), submitting: false };
  let timer = null;
  let formKey = null;
  let destroyed = false;
  let loadVersion = 0;
  const controller = new AbortController();

  root.replaceChildren();
  const statusRegion = el('section', { class: 'rp-card rp-status', 'aria-labelledby': `${id}-status-title`, 'aria-busy': 'true' });
  const formRegion = el('section', { class: 'rp-card rp-form-card', 'aria-labelledby': `${id}-form-title` });
  const listRegion = el('section', { class: 'rp-card rp-list-card', 'aria-labelledby': `${id}-list-title` });
  root.append(el('div', { class: 'rp' }, [statusRegion, formRegion, listRegion]));
  statusRegion.append(el('h2', { id: `${id}-status-title`, class: 'rp-title', text: 'Estimated status' }), el('p', { class: 'rp-muted', role: 'status', text: 'Loading current conditions…' }));

  // ---------- loading ----------
  async function load({ silent = false } = {}) {
    if (destroyed) return;
    const version = ++loadVersion;
    try {
      const data = await apiRequest(`/api/resources/${encodeURIComponent(resourceId)}/reports`, { signal: controller.signal });
      if (destroyed || version !== loadVersion) return;
      state.data = data;
      statusRegion.setAttribute('aria-busy', 'false');
      renderStatus();
      renderForm();
      // Don't rebuild the list under someone who is tabbing through vote buttons.
      if (!silent || !listRegion.contains(document.activeElement)) renderList();
      if (!silent) onLoaded?.(data);
    } catch (error) {
      if (destroyed || version !== loadVersion) return;
      statusRegion.setAttribute('aria-busy', 'false');
      // A failed refresh must not keep presenting a stale favorable estimate.
      renderLoadError(error);
    }
  }

  function renderLoadError(error) {
    formKey = null;
    const message = error.status === 404 ? 'This resource could not be found.' : error.message;
    statusRegion.replaceChildren(
      el('h2', { id: `${id}-status-title`, class: 'rp-title', text: 'Estimated status' }),
      el('p', { class: 'rp-error', role: 'alert', text: message }),
      error.status === 404 ? null : el('button', { type: 'button', class: 'secondary-button', text: 'Try again', onclick: () => { statusRegion.setAttribute('aria-busy', 'true'); load(); } }),
    );
    formRegion.replaceChildren();
    listRegion.replaceChildren();
  }

  // ---------- status ----------
  function renderStatus() {
    const { status, expiryMinutes } = state.data;
    const unknown = status.status === 'Unknown';
    const children = [
      el('h2', { id: `${id}-status-title`, class: 'rp-title', text: 'Estimated status' }),
      el('div', { class: 'rp-status-main' }, [
        el('span', { class: `status-pill ${statusClass(status.status)}`, text: status.status }),
        unknown || status.estimatedCondition === status.status ? null : el('strong', { class: 'rp-condition', text: status.estimatedCondition }),
      ]),
    ];
    if (unknown) {
      children.push(el('p', { class: 'rp-muted', text: `No reports in the last ${expiryMinutes} minutes, so the condition is unknown. Reports older than that no longer count.` }));
    } else {
      children.push(el('p', { class: 'rp-muted', text: `Based on ${status.activeReportCount} active ${status.activeReportCount === 1 ? 'report' : 'reports'} · latest ${timeAgo(status.latestReportMinutesAgo)} · confidence: ${status.confidence}` }));
      children.push(el('ul', { class: 'rp-breakdown', 'aria-label': 'How each condition is weighted' }, status.breakdown.map(item =>
        el('li', {}, [
          el('span', { class: 'rp-breakdown-label', text: item.condition }),
          el('span', { class: 'rp-bar', 'aria-hidden': 'true' }, [el('span', { class: `rp-bar-fill ${statusClass(state.data.optionBuckets[item.condition])}`, style: `width:${item.weightShare}%` })]),
          el('span', { class: 'rp-breakdown-value', text: `${item.weightShare}%` }),
        ]))));
      children.push(el('p', { class: 'rp-fineprint', text: 'Newer reports count more, community confirmations raise a report’s weight and disputes lower it.' }));
    }
    statusRegion.replaceChildren(...children);
  }

  // ---------- form ----------
  function renderForm() {
    const { data } = state;
    const key = `${data.viewer.loggedIn}|${data.resource.isActive}|${data.options.join(',')}`;
    if (key === formKey) return; // keep what the person has typed
    formKey = key;
    const title = el('h2', { id: `${id}-form-title`, class: 'rp-title', text: 'Report current conditions' });

    if (!data.resource.isActive) {
      formRegion.replaceChildren(title, el('p', { class: 'rp-muted', text: 'This resource is inactive and is not accepting reports.' }));
      return;
    }
    if (!data.viewer.loggedIn) {
      formRegion.replaceChildren(title,
        el('p', { class: 'rp-muted', text: 'Sign in to report what it is like right now and to confirm other students’ reports.' }),
        el('a', { class: 'primary-button', href: loginUrl(), text: 'Sign in to report' }));
      return;
    }

    const message = el('p', { class: 'rp-message', role: 'status', 'aria-live': 'polite' });
    const counter = el('span', { class: 'rp-counter', text: `0 / ${data.commentMaxLength}` });
    const textarea = el('textarea', { id: `${id}-comment`, name: 'comment', rows: 3, maxlength: data.commentMaxLength, placeholder: 'e.g. The line is moving steadily' });
    textarea.addEventListener('input', () => { counter.textContent = `${textarea.value.length} / ${data.commentMaxLength}`; });
    const submit = el('button', { type: 'submit', class: 'primary-button', text: 'Submit report' });

    const form = el('form', { class: 'rp-form', novalidate: true }, [
      el('fieldset', { class: 'rp-options' }, [
        el('legend', { text: 'What is it like right now?' }),
        ...data.options.map((option, index) => el('label', { class: `rp-option ${statusClass(data.optionBuckets[option])}`, for: `${id}-opt-${index}` }, [
          el('input', { type: 'radio', name: 'condition', id: `${id}-opt-${index}`, value: option }),
          el('span', { text: option }),
        ])),
      ]),
      el('div', { class: 'rp-field' }, [
        el('label', { for: `${id}-comment`, text: 'Comment (optional)' }),
        textarea,
        counter,
      ]),
      el('div', { class: 'rp-actions' }, [submit]),
      message,
      el('p', { class: 'rp-fineprint', text: `One report per resource every ${data.duplicateWindowMinutes} minutes. The server checks this rule.` }),
    ]);

    function show(text, kind) {
      message.textContent = text;
      message.className = `rp-message ${kind === 'error' ? 'rp-error' : 'rp-success'}`;
      message.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (state.submitting) return;
      const condition = form.elements.condition.value;
      if (!condition) { show('Choose a condition before submitting.', 'error'); return; }
      state.submitting = true;
      submit.disabled = true;
      submit.textContent = 'Submitting…';
      show('', 'success');
      try {
        await apiRequest(`/api/resources/${encodeURIComponent(resourceId)}/reports`, { method: 'POST', body: { condition, comment: textarea.value }, signal: controller.signal });
        if (destroyed) return;
        form.reset();
        counter.textContent = `0 / ${data.commentMaxLength}`;
        show('Thanks! Your report was added.', 'success');
        await load({ silent: true });
        notifyDataChanged({ type: 'report', resourceId, source: id });
      } catch (error) {
        if (destroyed) return;
        if (error.status === 401) { location.href = loginUrl(); return; }
        show(error.message, 'error');
      } finally {
        state.submitting = false;
        if (destroyed) return;
        submit.disabled = false;
        submit.textContent = 'Submit report';
      }
    });

    formRegion.replaceChildren(title, form);
  }

  // ---------- history + voting ----------
  function renderList() {
    const { data } = state;
    const reports = state.showExpired ? data.reports : data.reports.filter(report => report.isActive);
    const expiredCount = data.reports.filter(report => !report.isActive).length;

    const head = el('div', { class: 'rp-list-head' }, [
      el('h2', { id: `${id}-list-title`, class: 'rp-title', text: state.showExpired ? 'Report history' : 'Latest valid reports' }),
      expiredCount === 0 ? null : el('label', { class: 'rp-toggle' }, [
        el('input', { type: 'checkbox', checked: state.showExpired, onchange: event => { state.showExpired = event.target.checked; renderList(); } }),
        ` Show ${expiredCount} expired`,
      ]),
    ]);

    const body = reports.length === 0
      ? el('p', { class: 'rp-muted', text: data.reports.length === 0 ? 'No reports yet. Be the first to share what it is like.' : `No reports in the last ${data.expiryMinutes} minutes.` })
      : el('ul', { class: 'rp-reports' }, reports.map(reportItem));
    listRegion.replaceChildren(head, body);
  }

  function reportItem(report) {
    const bucket = state.data.optionBuckets[report.condition];
    const voteButton = (type, label, count) => {
      const pressed = report.myVote === type;
      const button = el('button', {
        type: 'button',
        class: `vote-button vote-${type}${pressed ? ' is-active' : ''}`,
        'aria-pressed': String(pressed),
        disabled: report.isMine || state.busyVotes.has(report.id),
        title: report.isMine ? 'You cannot validate your own report' : undefined,
        'aria-label': `${label} this report. ${count} so far.${pressed ? ' You chose this.' : ''}`,
      }, [`${label} `, el('span', { class: 'vote-count', text: String(count) })]);
      button.addEventListener('click', () => vote(report.id, type));
      return button;
    };
    return el('li', { class: `rp-report${report.isActive ? '' : ' is-expired'}`, dataset: { reportId: report.id } }, [
      el('div', { class: 'rp-report-head' }, [
        el('span', { class: `status-pill ${statusClass(bucket)}`, text: report.condition }),
        el('span', { class: `influence influence-${report.influence.toLowerCase()}`, text: report.isActive ? `${report.influence} influence` : 'Expired · history only' }),
      ]),
      report.comment ? el('p', { class: 'rp-comment', text: report.comment }) : null,
      el('p', { class: 'rp-meta', text: `${timeAgo(report.ageMinutes)} · ${report.isMine ? 'You' : report.author}` }),
      el('div', { class: 'rp-votes', role: 'group', 'aria-label': 'Community validation' }, [
        voteButton('confirm', 'Confirm', report.confirmCount),
        voteButton('dispute', 'Dispute', report.disputeCount),
        report.isMine ? el('span', { class: 'rp-fineprint', text: 'You cannot validate your own report.' }) : null,
      ]),
    ]);
  }

  async function vote(reportId, type) {
    const findReport = () => state.data.reports.find(item => item.id === reportId);
    const report = findReport();
    if (!report) return;
    if (!state.data.viewer.loggedIn) { location.href = loginUrl(); return; }
    if (state.busyVotes.has(reportId)) return;
    state.busyVotes.add(reportId);
    const removing = report.myVote === type; // clicking your current vote again removes it
    try {
      const result = await apiRequest(`/api/reports/${reportId}/vote`, removing ? { method: 'DELETE', signal: controller.signal } : { method: 'PUT', body: { vote: type }, signal: controller.signal });
      if (destroyed) return;
      // A background refresh may have replaced the report objects while we waited, so look it up again.
      const current = findReport();
      if (current) Object.assign(current, { confirmCount: result.confirmCount, disputeCount: result.disputeCount, myVote: result.myVote, influence: result.influence });
      state.data.status = result.resourceStatus;
      renderStatus();
      announce(removing ? 'Vote removed.' : `You chose ${type}.`);
      notifyDataChanged({ type: 'vote', resourceId, source: id });
    } catch (error) {
      if (destroyed) return;
      if (error.status === 401) { location.href = loginUrl(); return; }
      announce(error.message, true);
    } finally {
      state.busyVotes.delete(reportId);
      if (destroyed) return;
      renderList();
      listRegion.querySelector(`[data-report-id="${reportId}"] .vote-${type}`)?.focus();
    }
  }

  function announce(text, isError = false) {
    let live = listRegion.querySelector('.rp-live');
    if (!live) { live = el('p', { class: 'rp-live rp-fineprint', 'aria-live': 'polite' }); listRegion.append(live); }
    live.className = `rp-live ${isError ? 'rp-error' : 'rp-fineprint'}`;
    live.setAttribute('role', isError ? 'alert' : 'status');
    live.textContent = text;
  }

  // Keep "x minutes ago" and expiry current, and pick up other students' reports.
  const stopListening = onDataChanged(detail => { if (detail.source !== id && String(detail.resourceId) === String(resourceId)) load({ silent: true }); });
  timer = setInterval(() => { if (!document.hidden) load({ silent: true }); }, REFRESH_MS);
  load();

  return {
    refresh: () => load({ silent: true }),
    destroy() { destroyed = true; ++loadVersion; controller.abort(); clearInterval(timer); stopListening(); root.replaceChildren(); },
  };
}

export { ApiClientError };
