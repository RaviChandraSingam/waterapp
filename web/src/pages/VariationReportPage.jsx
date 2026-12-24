import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../App';

const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SAVED_PAGE_SIZE = 25;
const TOP_ROW_COUNT = 20;

function isBlank(value) {
  return value === null || value === undefined || value === '' || Number.isNaN(Number(value));
}

function formatNumber(value) {
  if (isBlank(value)) return '—';
  return Number(value).toLocaleString();
}

function formatSignedLitres(value) {
  if (isBlank(value)) return '—';
  const num = Number(value);
  return `${num > 0 ? '+' : ''}${num.toLocaleString()} L`;
}

function formatPercent(value) {
  if (isBlank(value)) return '—';
  const num = Number(value);
  return `${num > 0 ? '+' : ''}${num.toFixed(1)}%`;
}

function variationClass(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return 'var-flat';
  return num > 0 ? 'var-up' : 'var-down';
}

function timestamp(value) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function wasEdited(row) {
  if (row.updated_by && row.created_by && row.updated_by !== row.created_by) return true;
  if (!row.updated_at || !row.created_at) return false;
  const updated = new Date(row.updated_at).getTime();
  const created = new Date(row.created_at).getTime();
  if (Number.isFinite(updated) && Number.isFinite(created)) return updated !== created;
  return row.updated_at !== row.created_at;
}

function savedKeyForRow(row) {
  return `${row.flatId}|${(row.monthLabels || []).join('|')}`;
}

function savedKeyForException(row) {
  return `${row.flat_id}|${(row.month_labels || []).join('|')}`;
}

function tieBreakRows(a, b) {
  const block = (a.blockName || '').localeCompare(b.blockName || '', undefined, { numeric: true, sensitivity: 'base' });
  if (block !== 0) return block;
  return (a.flatNumber || '').localeCompare(b.flatNumber || '', undefined, { numeric: true, sensitivity: 'base' });
}

function tieBreakExceptionRows(a, b) {
  const block = (a.block_name || '').localeCompare(b.block_name || '', undefined, { numeric: true, sensitivity: 'base' });
  if (block !== 0) return block;
  return (a.flat_number || '').localeCompare(b.flat_number || '', undefined, { numeric: true, sensitivity: 'base' });
}

function sortValue(row, key) {
  switch (key) {
    case 'block':
      return row.blockName || '';
    case 'flat':
      return row.flatNumber || '';
    case 'variationLitres':
      return isBlank(row.variationLitres) ? null : Number(row.variationLitres);
    case 'variationPct':
      return isBlank(row.variationPct) ? null : Number(row.variationPct);
    case 'abs':
      return Math.abs(Number(row.variationLitres) || 0);
    default:
      if (key.startsWith('month:')) {
        const value = row.values?.[key.slice(6)];
        return isBlank(value) ? null : Number(value);
      }
      return null;
  }
}

function SortIndicator({ active, dir }) {
  return (
    <span className="sort-indicator" aria-hidden="true">
      {active ? (dir === 'asc' ? '▲' : '▼') : '↕'}
    </span>
  );
}

function SortableTh({ label, sortKey, sort, onSort, align = 'left' }) {
  const active = sort.key === sortKey;
  const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th scope="col" className={align === 'right' ? 'num' : undefined} aria-sort={ariaSort}>
      <button
        type="button"
        className={`th-sort${active ? ' active' : ''}`}
        onClick={() => onSort(sortKey)}
        style={align === 'right' ? { justifyContent: 'flex-end' } : undefined}
      >
        {label}
        <SortIndicator active={active} dir={sort.dir} />
      </button>
    </th>
  );
}

function ExceptionModal({ modal, report, onClose, onSaved }) {
  const isEdit = modal.mode === 'edit';
  const [reason, setReason] = useState(isEdit ? (modal.saved.reason || '') : '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape' && !saving) onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [saving, onClose]);

  const flatLabel = isEdit
    ? `${modal.saved.block_name}-${modal.saved.flat_number}`
    : `${modal.row.blockName}-${modal.row.flatNumber}`;
  const months = isEdit ? (modal.saved.month_labels || []) : (report?.monthLabels || []);
  const litres = isEdit ? modal.saved.variation_litres : modal.row.variationLitres;
  const pct = isEdit ? modal.saved.variation_pct : modal.row.variationPct;
  const monthRange = months.length > 1
    ? `${months[0]} → ${months[months.length - 1]}`
    : (months[0] || '—');

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setError('Please enter a reason before saving.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      if (isEdit) {
        await api.updateVariationException(modal.saved.id, { reason: trimmed });
        await onSaved('edited', modal.saved);
      } else {
        if (!report) throw new Error('Run the report again before saving an exception.');
        await api.saveVariationException({
          flatId: modal.row.flatId,
          flatNumber: modal.row.flatNumber,
          blockName: modal.row.blockName,
          monthlyRecordIds: report.monthIds,
          monthLabels: report.monthLabels,
          variationLitres: modal.row.variationLitres,
          variationPct: modal.row.variationPct,
          reason: trimmed,
        });
        await onSaved('created', modal.row);
      }
    } catch (err) {
      setError(err.message || 'Failed to save exception.');
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={() => { if (!saving) onClose(); }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="exception-modal-title"
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="exception-modal-title">{isEdit ? 'Edit exception' : 'Log variation exception'}</h2>
          <button type="button" className="modal-close" onClick={onClose} disabled={saving} aria-label="Close dialog">×</button>
        </div>
        <div className="exception-context">
          <div><strong>Flat:</strong> {flatLabel}</div>
          <div><strong>Months:</strong> {monthRange}</div>
          <div>
            <strong>Change:</strong>{' '}
            <span className={variationClass(litres)}>{formatSignedLitres(litres)}</span>
            {!isBlank(pct) && (
              <> (<span className={variationClass(litres)}>{formatPercent(pct)}</span>)</>
            )}
          </div>
        </div>
        <form onSubmit={handleSubmit}>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <div className="form-group">
            <label htmlFor="exception-reason">Reason</label>
            <textarea
              id="exception-reason"
              rows={4}
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="Explain this variation — e.g. new tenant, leak repaired, flat vacant…"
              autoFocus
              required
            />
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save exception'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function DeleteConfirmModal({ target, deleting, error, onCancel, onConfirm }) {
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape' && !deleting) onCancel();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [deleting, onCancel]);

  const months = target.month_labels || [];

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={() => { if (!deleting) onCancel(); }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-modal-title"
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="delete-modal-title">Delete exception</h2>
          <button type="button" className="modal-close" onClick={onCancel} disabled={deleting} aria-label="Close dialog">×</button>
        </div>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <div className="exception-context">
          <div><strong>Flat:</strong> {target.block_name}-{target.flat_number}</div>
          <div><strong>Months:</strong> {months.join(' → ') || '—'}</div>
          <div><strong>Reason:</strong> {target.reason}</div>
          <div><strong>Saved by:</strong> {target.created_by_name || 'Unknown'} on {formatDateTime(target.created_at)}</div>
        </div>
        <p style={{ fontSize: '0.9rem' }}>
          This exception will be removed from the saved list and the deletion will be recorded in the audit log. Report data is not changed.
        </p>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={deleting}>Cancel</button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={deleting}>
            {deleting ? 'Deleting…' : 'Delete exception'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function VariationReportPage() {
  const { user } = useAuth();
  const canSave = user.role !== 'guest';
  const canManageAll = user.role === 'watercommittee' || !!user.canManageUsers || !!user.isSuperadmin;
  const canDelete = canManageAll;
  const canEditSaved = useCallback(
    (row) => canSave && (canManageAll || row.created_by === user.id),
    [canSave, canManageAll, user.id]
  );

  // Records and report
  const [records, setRecords] = useState([]);
  const [selectedMonths, setSelectedMonths] = useState([]);
  const [recordsLoading, setRecordsLoading] = useState(true);
  const [recordsError, setRecordsError] = useState('');
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');

  // Saved exceptions
  const [savedRows, setSavedRows] = useState([]);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedError, setSavedError] = useState('');
  const [activeTab, setActiveTab] = useState('report');

  // Report filters and sorting
  const [search, setSearch] = useState('');
  const [blockFilter, setBlockFilter] = useState('');
  const [top20Only, setTop20Only] = useState(false);
  const [sort, setSort] = useState({ key: 'abs', dir: 'desc' });

  // Saved exceptions filters, sorting, pagination
  const [savedSearch, setSavedSearch] = useState('');
  const [savedSort, setSavedSort] = useState('newest');
  const [savedPage, setSavedPage] = useState(1);

  // Modals and notifications
  const [exceptionModal, setExceptionModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timeout);
  }, [toast]);

  const loadSavedRows = useCallback(async () => {
    setSavedLoading(true);
    setSavedError('');
    try {
      const data = await api.getSavedVariationExceptions();
      setSavedRows(data);
    } catch (err) {
      console.error(err);
      setSavedError('Unable to load saved exceptions.');
    } finally {
      setSavedLoading(false);
    }
  }, []);

  async function loadRecords() {
    setRecordsLoading(true);
    setRecordsError('');
    try {
      const data = await api.getMonthlyRecords();
      const ascending = [...data].sort((a, b) => (a.year - b.year) || (a.month - b.month));
      setRecords(ascending);
      setSelectedMonths(ascending.slice(-2).map(r => r.id));
    } catch (err) {
      console.error(err);
      setRecordsError('Unable to load monthly records.');
    } finally {
      setRecordsLoading(false);
    }
  }

  useEffect(() => {
    loadRecords();
  }, []);

  useEffect(() => {
    if (canSave) loadSavedRows();
  }, [canSave, loadSavedRows]);

  const selectedSet = useMemo(() => new Set(selectedMonths), [selectedMonths]);
  const selectedSortedRecords = useMemo(
    () => records.filter(r => selectedSet.has(r.id)),
    [records, selectedSet]
  );
  const selectedSortedIds = useMemo(
    () => selectedSortedRecords.map(r => r.id),
    [selectedSortedRecords]
  );
  const recordsNewestFirst = useMemo(() => [...records].reverse(), [records]);
  const recordLabelById = useMemo(() => {
    const map = new Map();
    records.forEach(r => map.set(r.id, `${MONTH_NAMES[r.month]} ${r.year}`));
    return map;
  }, [records]);

  const selectedCount = selectedSortedIds.length;
  const firstSelectedLabel = selectedCount ? recordLabelById.get(selectedSortedIds[0]) : '';
  const lastSelectedLabel = selectedCount ? recordLabelById.get(selectedSortedIds[selectedCount - 1]) : '';
  const reportIsStale = !!report && report.monthIds.join('|') !== selectedSortedIds.join('|');

  function toggleMonth(id) {
    setSelectedMonths(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }

  function selectLatestTwo() {
    setSelectedMonths(records.slice(-2).map(r => r.id));
  }

  function clearMonths() {
    setSelectedMonths([]);
  }

  async function runReport() {
    if (selectedSortedIds.length < 2) {
      setReportError('Select at least two months to compare.');
      return;
    }
    setReportError('');
    setReportLoading(true);
    try {
      const data = await api.getVariationReport(selectedSortedIds);
      const rows = data.rows || [];
      setReport({
        monthIds: [...selectedSortedIds],
        monthLabels: data.monthLabels || rows[0]?.monthLabels || [],
        monthKeys: rows[0]?.monthKeys || [],
        rows,
      });
      setSearch('');
      setBlockFilter('');
      setTop20Only(false);
      setSort({ key: 'abs', dir: 'desc' });
      setActiveTab('report');
    } catch (err) {
      setReportError(err.message || 'Failed to load variation report.');
    } finally {
      setReportLoading(false);
    }
  }

  const existingSaved = useMemo(() => (
    savedRows.reduce((map, row) => {
      map[savedKeyForException(row)] = row;
      return map;
    }, {})
  ), [savedRows]);

  // Rank every flat by absolute change in litres (used for top 20 highlighting)
  const rankByFlat = useMemo(() => {
    const map = new Map();
    if (!report) return map;
    const ordered = [...report.rows].sort((a, b) => (
      Math.abs(Number(b.variationLitres) || 0) - Math.abs(Number(a.variationLitres) || 0) || tieBreakRows(a, b)
    ));
    ordered.forEach((row, idx) => map.set(row.flatId, idx + 1));
    return map;
  }, [report]);

  const blockOptions = useMemo(() => {
    if (!report) return [];
    return [...new Set(report.rows.map(r => r.blockName).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [report]);

  const deferredSearch = useDeferredValue(search);

  const filteredRows = useMemo(() => {
    if (!report) return [];
    const term = deferredSearch.trim().toLowerCase();
    return report.rows.filter(row => {
      if (blockFilter && row.blockName !== blockFilter) return false;
      if (!term) return true;
      const saved = existingSaved[savedKeyForRow(row)];
      const haystack = [row.blockName, row.flatNumber, saved?.reason].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(term);
    });
  }, [report, deferredSearch, blockFilter, existingSaved]);

  const visibleRows = useMemo(() => {
    const base = top20Only
      ? filteredRows.filter(row => (rankByFlat.get(row.flatId) || Infinity) <= TOP_ROW_COUNT)
      : filteredRows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...base].sort((a, b) => {
      const aVal = sortValue(a, sort.key);
      const bVal = sortValue(b, sort.key);
      if (aVal === null && bVal === null) return tieBreakRows(a, b);
      if (aVal === null) return 1;
      if (bVal === null) return -1;
      let cmp;
      if (typeof aVal === 'string') {
        cmp = aVal.localeCompare(String(bVal), undefined, { numeric: true, sensitivity: 'base' });
      } else {
        cmp = aVal - bVal;
      }
      if (cmp !== 0) return cmp * dir;
      return tieBreakRows(a, b);
    });
  }, [filteredRows, top20Only, rankByFlat, sort]);

  function toggleSort(key) {
    setSort(prev => {
      if (prev.key === key) return { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
      return { key, dir: key === 'block' || key === 'flat' ? 'asc' : 'desc' };
    });
  }

  const stats = useMemo(() => {
    let totalChange = 0;
    let increased = 0;
    let decreased = 0;
    let top = null;
    let topAbs = -1;
    visibleRows.forEach(row => {
      const litres = Number(row.variationLitres) || 0;
      totalChange += litres;
      if (litres > 0) increased += 1;
      else if (litres < 0) decreased += 1;
      const abs = Math.abs(litres);
      if (top === null || abs > topAbs) {
        top = row;
        topAbs = abs;
      }
    });
    return { flats: visibleRows.length, totalChange, increased, decreased, top };
  }, [visibleRows]);

  const filtersActive = Boolean(search.trim() || blockFilter || top20Only);

  function clearFilters() {
    setSearch('');
    setBlockFilter('');
    setTop20Only(false);
  }

  function handleExportCsv() {
    if (!report || visibleRows.length === 0) return;
    const escapeCell = (value) => {
      const str = value === null || value === undefined ? '' : String(value);
      return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const headers = [
      'Rank',
      'Block',
      'Flat',
      ...report.monthLabels.map(label => `${label} (L)`),
      'Change (L)',
      'Change (%)',
    ];
    if (canSave) headers.push('Exception reason', 'Exception saved by');

    const lines = [headers.map(escapeCell).join(',')];
    visibleRows.forEach(row => {
      const saved = existingSaved[savedKeyForRow(row)];
      const cells = [
        rankByFlat.get(row.flatId) ?? '',
        row.blockName,
        row.flatNumber,
        ...report.monthKeys.map(key => row.values?.[key] ?? ''),
        row.variationLitres ?? '',
        row.variationPct ?? '',
      ];
      if (canSave) cells.push(saved?.reason || '', saved?.created_by_name || '');
      lines.push(cells.map(escapeCell).join(','));
    });

    const csv = `\ufeff${lines.join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    const slug = `${report.monthLabels[0] || 'start'}-to-${report.monthLabels[report.monthLabels.length - 1] || 'end'}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    link.href = url;
    link.download = `variation-report-${slug}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  // Saved exceptions tab filtering, sorting, pagination
  const deferredSavedSearch = useDeferredValue(savedSearch);

  useEffect(() => {
    setSavedPage(1);
  }, [savedSearch, savedSort]);

  const filteredSaved = useMemo(() => {
    const term = deferredSavedSearch.trim().toLowerCase();
    const filtered = savedRows.filter(row => {
      if (!term) return true;
      const haystack = [
        row.block_name,
        row.flat_number,
        row.reason,
        row.created_by_name,
        row.updated_by_name,
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(term);
    });
    const sorted = [...filtered];
    switch (savedSort) {
      case 'oldest':
        sorted.sort((a, b) => timestamp(a.created_at) - timestamp(b.created_at));
        break;
      case 'flat':
        sorted.sort(tieBreakExceptionRows);
        break;
      case 'largest':
        sorted.sort((a, b) => (
          Math.abs(Number(b.variation_litres) || 0) - Math.abs(Number(a.variation_litres) || 0)
          || tieBreakExceptionRows(a, b)
        ));
        break;
      case 'newest':
      default:
        sorted.sort((a, b) => timestamp(b.created_at) - timestamp(a.created_at));
    }
    return sorted;
  }, [savedRows, deferredSavedSearch, savedSort]);

  const savedPageCount = Math.max(1, Math.ceil(filteredSaved.length / SAVED_PAGE_SIZE));
  const safeSavedPage = Math.min(savedPage, savedPageCount);
  const pagedSaved = filteredSaved.slice((safeSavedPage - 1) * SAVED_PAGE_SIZE, safeSavedPage * SAVED_PAGE_SIZE);
  const savedStart = filteredSaved.length === 0 ? 0 : (safeSavedPage - 1) * SAVED_PAGE_SIZE + 1;
  const savedEnd = Math.min(safeSavedPage * SAVED_PAGE_SIZE, filteredSaved.length);

  async function handleExceptionSaved(kind, target) {
    await loadSavedRows();
    setExceptionModal(null);
    if (kind === 'created') {
      showToast(`Exception saved for Flat ${target.blockName}-${target.flatNumber}.`);
    } else {
      showToast(`Exception updated for Flat ${target.block_name}-${target.flat_number}.`);
    }
  }

  function requestDelete(row) {
    setDeleteError('');
    setDeleting(false);
    setDeleteTarget(row);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    setDeleteError('');
    try {
      await api.deleteVariationException(target.id);
      await loadSavedRows();
      setDeleteTarget(null);
      showToast(`Exception deleted for Flat ${target.block_name}-${target.flat_number}.`);
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete exception.');
    } finally {
      setDeleting(false);
    }
  }

  const showReportPanel = !canSave || activeTab === 'report';
  const showSavedPanel = canSave && activeTab === 'saved';

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Variation Report</h1>
          <p className="report-help">Compare water consumption across flats between selected months and record exceptions for unusual changes.</p>
        </div>
      </div>

      <div className="card">
        <div className="section-title-row" style={{ marginBottom: 8 }}>
          <h2 style={{ fontSize: '1.05rem' }}>1. Select months to compare</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={selectLatestTwo} disabled={records.length < 2}>
              Latest 2 months
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={clearMonths} disabled={selectedMonths.length === 0}>
              Clear
            </button>
          </div>
        </div>

        {recordsLoading ? (
          <div className="report-help">Loading monthly records…</div>
        ) : recordsError ? (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>{recordsError}</div>
        ) : records.length === 0 ? (
          <div className="alert alert-info" style={{ marginBottom: 0 }}>
            No monthly records exist yet. Create monthly records before running a variation report.
          </div>
        ) : (
          <>
            <div className="selected-months" aria-live="polite">
              {selectedSortedRecords.length === 0 ? (
                <span className="muted">No months selected yet — pick at least two below.</span>
              ) : (
                selectedSortedRecords.map(record => (
                  <span key={record.id} className="month-chip">
                    {MONTH_NAMES[record.month]} {record.year}
                    <button
                      type="button"
                      onClick={() => toggleMonth(record.id)}
                      aria-label={`Remove ${MONTH_NAMES[record.month]} ${record.year}`}
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>

            <div className="month-picker" role="group" aria-label="Available months">
              {recordsNewestFirst.map(record => {
                const checked = selectedMonths.includes(record.id);
                return (
                  <label key={record.id} className={`month-option${checked ? ' selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMonth(record.id)}
                    />
                    <span>{MONTH_NAMES[record.month]} {record.year}</span>
                  </label>
                );
              })}
            </div>

            <div className="report-controls" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={runReport}
                disabled={reportLoading || selectedCount < 2}
              >
                {reportLoading ? 'Running report…' : 'Run Report'}
              </button>
              <span className="report-help">
                {selectedCount < 2
                  ? 'Select at least two months to compare.'
                  : selectedCount === 2
                    ? `Compares ${firstSelectedLabel} (earliest) with ${lastSelectedLabel} (latest).`
                    : `Compares ${firstSelectedLabel} (earliest) with ${lastSelectedLabel} (latest); months in between are shown for context.`}
              </span>
            </div>
          </>
        )}

        {reportError && (
          <div className="alert alert-error" role="alert" style={{ marginTop: 12, marginBottom: 0 }}>
            {reportError}
          </div>
        )}
      </div>

      {canSave ? (
        <div className="tabs" role="tablist" aria-label="Variation report sections">
          <button
            type="button"
            role="tab"
            id="variation-tab-report"
            aria-controls="variation-panel-report"
            aria-selected={activeTab === 'report'}
            className={`tab${activeTab === 'report' ? ' active' : ''}`}
            onClick={() => setActiveTab('report')}
          >
            Report
          </button>
          <button
            type="button"
            role="tab"
            id="variation-tab-saved"
            aria-controls="variation-panel-saved"
            aria-selected={activeTab === 'saved'}
            className={`tab${activeTab === 'saved' ? ' active' : ''}`}
            onClick={() => setActiveTab('saved')}
          >
            Saved Exceptions ({savedRows.length})
          </button>
        </div>
      ) : (
        <div className="report-help" style={{ marginBottom: 14 }}>
          You have read-only access. You can run the report, but only non-guest users can save exceptions.
        </div>
      )}

      {showReportPanel && (
        <div
          id="variation-panel-report"
          role={canSave ? 'tabpanel' : undefined}
          aria-labelledby={canSave ? 'variation-tab-report' : undefined}
        >
          {reportIsStale && (
            <div className="alert alert-warning" role="status">
              The month selection changed since this report was run. Click <strong>Run Report</strong> again to refresh the results and enable logging exceptions.
            </div>
          )}

          {!report ? (
            <div className="card">
              <div className="empty-state">
                <span className="emoji">📊</span>
                <p style={{ fontWeight: 600, color: 'var(--text)' }}>No report yet</p>
                <p>Select at least two months above and click “Run Report” to compare consumption across flats.</p>
              </div>
            </div>
          ) : (
            <>
              <div className="summary-grid">
                <div className="summary-card">
                  <div className="summary-label">Flats shown</div>
                  <div className="summary-value">{stats.flats}</div>
                  <div className="summary-sub">of {report.rows.length} in report</div>
                </div>
                <div className="summary-card">
                  <div className="summary-label">Net change</div>
                  <div className={`summary-value ${variationClass(stats.totalChange)}`}>
                    {formatSignedLitres(stats.totalChange)}
                  </div>
                  <div className="summary-sub">earliest → latest month</div>
                </div>
                <div className="summary-card">
                  <div className="summary-label">Increased</div>
                  <div className="summary-value var-up">{stats.increased}</div>
                  <div className="summary-sub">flats used more</div>
                </div>
                <div className="summary-card">
                  <div className="summary-label">Decreased</div>
                  <div className="summary-value var-down">{stats.decreased}</div>
                  <div className="summary-sub">flats used less</div>
                </div>
                <div className="summary-card">
                  <div className="summary-label">Top mover</div>
                  <div className="summary-value" style={{ fontSize: '1.05rem' }}>
                    {stats.top ? `${stats.top.blockName}-${stats.top.flatNumber}` : '—'}
                  </div>
                  <div className="summary-sub">
                    {stats.top ? formatSignedLitres(stats.top.variationLitres) : ''}
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="section-title-row">
                  <h2>
                    Results — {report.monthLabels[0]} → {report.monthLabels[report.monthLabels.length - 1]}
                  </h2>
                  <span className="muted" style={{ fontSize: '0.85rem' }}>
                    Showing {visibleRows.length} of {report.rows.length} flats
                  </span>
                </div>

                {report.monthLabels.length > 2 && (
                  <p className="report-help" style={{ marginBottom: 12 }}>
                    Change is measured from {report.monthLabels[0]} (earliest) to {report.monthLabels[report.monthLabels.length - 1]} (latest);
                    {' '}{report.monthLabels.length - 2} month(s) in between are shown for context only.
                  </p>
                )}

                <div className="toolbar">
                  <div className="field grow">
                    <label htmlFor="variation-search">Search flats</label>
                    <input
                      id="variation-search"
                      type="search"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="Block, flat number, or saved reason"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="variation-block">Block</label>
                    <select id="variation-block" value={blockFilter} onChange={e => setBlockFilter(e.target.value)}>
                      <option value="">All blocks</option>
                      {blockOptions.map(block => <option key={block} value={block}>{block}</option>)}
                    </select>
                  </div>
                  <label className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={top20Only}
                      onChange={e => setTop20Only(e.target.checked)}
                    />
                    Top 20 only
                  </label>
                  {filtersActive && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
                      Clear filters
                    </button>
                  )}
                  <div style={{ marginLeft: 'auto' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleExportCsv}
                      disabled={visibleRows.length === 0}
                    >
                      Export CSV
                    </button>
                  </div>
                </div>

                <div className="legend">
                  <span className="legend-item">
                    <span className="legend-swatch" aria-hidden="true" />
                    Top 20 largest changes by litres
                  </span>
                  <span className="legend-item">Consumption values are in litres (L)</span>
                  <span className="legend-item">Click column headers to sort</span>
                  {reportIsStale && (
                    <span className="legend-item">Exception logging is disabled until the report is re-run</span>
                  )}
                </div>

                {visibleRows.length === 0 ? (
                  <div className="empty-state">
                    <p>
                      {report.rows.length === 0
                        ? 'No report rows are available for the selected months.'
                        : 'No flats match the current filters.'}
                    </p>
                    {report.rows.length > 0 && filtersActive && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="table-scroll">
                    <table className="variation-table">
                      <thead>
                        <tr>
                          <th scope="col" className="num" title="Rank by absolute change (litres)">#</th>
                          <SortableTh label="Block" sortKey="block" sort={sort} onSort={toggleSort} />
                          <SortableTh label="Flat" sortKey="flat" sort={sort} onSort={toggleSort} />
                          {report.monthKeys.map((monthKey, idx) => (
                            <SortableTh
                              key={monthKey}
                              label={report.monthLabels[idx] || monthKey}
                              sortKey={`month:${monthKey}`}
                              sort={sort}
                              onSort={toggleSort}
                              align="right"
                            />
                          ))}
                          <SortableTh label="Δ Litres" sortKey="variationLitres" sort={sort} onSort={toggleSort} align="right" />
                          <SortableTh label="Δ %" sortKey="variationPct" sort={sort} onSort={toggleSort} align="right" />
                          {canSave && <th scope="col">Exception</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleRows.map(row => {
                          const rank = rankByFlat.get(row.flatId) || 0;
                          const saved = existingSaved[savedKeyForRow(row)];
                          const litres = Number(row.variationLitres) || 0;
                          const isTop = rank > 0 && rank <= TOP_ROW_COUNT;
                          return (
                            <tr key={row.flatId} className={isTop ? 'highlight-row' : undefined}>
                              <td className="rank-cell">
                                {isTop
                                  ? <span className="rank-badge" title={`Top ${rank} by absolute change`}>{rank}</span>
                                  : rank}
                              </td>
                              <td>{row.blockName}</td>
                              <td>{row.flatNumber}</td>
                              {report.monthKeys.map(monthKey => (
                                <td key={monthKey} className="month-cell">{formatNumber(row.values?.[monthKey])}</td>
                              ))}
                              <td className={`num ${variationClass(litres)}`}>
                                {formatSignedLitres(row.variationLitres)}
                              </td>
                              <td
                                className={`num ${variationClass(litres)}`}
                                title={isBlank(row.variationPct) ? 'No percentage — the earliest month had zero consumption' : undefined}
                              >
                                {formatPercent(row.variationPct)}
                              </td>
                              {canSave && (
                                <td className="exception-cell">
                                  {saved ? (
                                    <>
                                      <div className="exception-reason">{saved.reason}</div>
                                      {(canEditSaved(saved) || canDelete) && (
                                        <div className="exception-actions">
                                          {canEditSaved(saved) && (
                                            <button
                                              type="button"
                                              className="btn-link"
                                              onClick={() => setExceptionModal({ mode: 'edit', saved })}
                                            >
                                              Edit
                                            </button>
                                          )}
                                          {canDelete && (
                                            <button
                                              type="button"
                                              className="btn-link danger"
                                              onClick={() => requestDelete(saved)}
                                            >
                                              Delete
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </>
                                  ) : reportIsStale ? (
                                    <span className="muted">Run report again to log</span>
                                  ) : (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => setExceptionModal({ mode: 'create', row })}
                                    >
                                      Log exception
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {showSavedPanel && (
        <div id="variation-panel-saved" role="tabpanel" aria-labelledby="variation-tab-saved">
          <div className="card">
            <div className="section-title-row">
              <h2>Saved Exceptions</h2>
            </div>
            {savedError && <div className="alert alert-error" role="alert">{savedError}</div>}

            {savedLoading && savedRows.length === 0 ? (
              <div className="report-help">Loading saved exceptions…</div>
            ) : savedRows.length === 0 ? (
              <div className="empty-state">
                <span className="emoji">📝</span>
                <p style={{ fontWeight: 600, color: 'var(--text)' }}>No saved exceptions yet</p>
                <p>Log an exception from the Report tab to explain an unusual variation.</p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setActiveTab('report')}>
                  Go to Report
                </button>
              </div>
            ) : (
              <>
                <div className="toolbar">
                  <div className="field grow">
                    <label htmlFor="saved-search">Search saved exceptions</label>
                    <input
                      id="saved-search"
                      type="search"
                      value={savedSearch}
                      onChange={e => setSavedSearch(e.target.value)}
                      placeholder="Block, flat, reason, or user"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="saved-sort">Sort by</label>
                    <select id="saved-sort" value={savedSort} onChange={e => setSavedSort(e.target.value)}>
                      <option value="newest">Newest first</option>
                      <option value="oldest">Oldest first</option>
                      <option value="flat">Flat (A–Z)</option>
                      <option value="largest">Largest change</option>
                    </select>
                  </div>
                </div>

                {filteredSaved.length === 0 ? (
                  <div className="empty-state">
                    <p>No saved exceptions match your search.</p>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSavedSearch('')}>
                      Clear search
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="table-scroll" style={{ maxHeight: 'none' }}>
                      <table className="variation-table">
                        <thead>
                          <tr>
                            <th scope="col">Block</th>
                            <th scope="col">Flat</th>
                            <th scope="col">Months</th>
                            <th scope="col" className="num">Δ Litres</th>
                            <th scope="col" className="num">Δ %</th>
                            <th scope="col">Reason</th>
                            <th scope="col">Saved</th>
                            <th scope="col">Last edited</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagedSaved.map(row => {
                            const litres = Number(row.variation_litres) || 0;
                            const edited = wasEdited(row);
                            const canEditRow = canEditSaved(row);
                            return (
                              <tr key={row.id}>
                                <td>{row.block_name}</td>
                                <td>{row.flat_number}</td>
                                <td>{row.month_labels?.join(' → ') || '—'}</td>
                                <td className={`num ${variationClass(litres)}`}>{formatSignedLitres(row.variation_litres)}</td>
                                <td className={`num ${variationClass(litres)}`}>{formatPercent(row.variation_pct)}</td>
                                <td className="exception-cell">
                                  <div className="exception-reason">{row.reason}</div>
                                </td>
                                <td>
                                  <div className="saved-meta">
                                    <div>{row.created_by_name || 'Unknown'}</div>
                                    <div className="sub">{formatDateTime(row.created_at)}</div>
                                  </div>
                                </td>
                                <td>
                                  {edited ? (
                                    <div className="saved-meta">
                                      <div>{row.updated_by_name || 'Unknown'}</div>
                                      <div className="sub">{formatDateTime(row.updated_at)}</div>
                                    </div>
                                  ) : (
                                    <span className="muted">—</span>
                                  )}
                                </td>
                                <td>
                                  <div className="exception-actions">
                                    {canEditRow && (
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => setExceptionModal({ mode: 'edit', saved: row })}
                                      >
                                        Edit
                                      </button>
                                    )}
                                    {canDelete && (
                                      <button
                                        type="button"
                                        className="btn btn-danger btn-sm"
                                        onClick={() => requestDelete(row)}
                                      >
                                        Delete
                                      </button>
                                    )}
                                    {!canEditRow && !canDelete && <span className="muted">—</span>}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {savedPageCount > 1 && (
                      <div className="pagination">
                        <span>Showing {savedStart}–{savedEnd} of {filteredSaved.length}</span>
                        <div className="pagination-controls">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={safeSavedPage <= 1}
                            onClick={() => setSavedPage(safeSavedPage - 1)}
                          >
                            Previous
                          </button>
                          <span>Page {safeSavedPage} of {savedPageCount}</span>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={safeSavedPage >= savedPageCount}
                            onClick={() => setSavedPage(safeSavedPage + 1)}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {exceptionModal && (
        <ExceptionModal
          modal={exceptionModal}
          report={report}
          onClose={() => setExceptionModal(null)}
          onSaved={handleExceptionSaved}
        />
      )}

      {deleteTarget && (
        <DeleteConfirmModal
          target={deleteTarget}
          deleting={deleting}
          error={deleteError}
          onCancel={() => {
            if (!deleting) {
              setDeleteTarget(null);
              setDeleteError('');
            }
          }}
          onConfirm={confirmDelete}
        />
      )}

      {toast && (
        <div className={`toast toast-${toast.type}`} role="status" aria-live="polite">
          <span>{toast.message}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setToast(null)}>×</button>
        </div>
      )}
    </div>
  );
}
