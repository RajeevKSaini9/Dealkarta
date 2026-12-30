import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch, formatDate, formatINR, hasUserPerm, humanize } from '../lib/api';
import type { AuthUser, FinanceSummary } from '../types';

interface FinanceViewProps {
  user: AuthUser;
  onDataChanged: () => void;
}

type FinanceTab = 'entitlements' | 'statements' | 'receipts' | 'payables' | 'payouts' | 'adjustments';

export function FinanceView({ user, onDataChanged }: FinanceViewProps) {
  const [data, setData] = useState<FinanceSummary | null>(null);
  const [tab, setTab] = useState<FinanceTab>('entitlements');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Quick action forms
  const [rcpComId, setRcpComId] = useState('');
  const [rcpAmount, setRcpAmount] = useState('');
  const [rcpRef, setRcpRef] = useState('');

  const [payPayableId, setPayPayableId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');

  const [adjComId, setAdjComId] = useState('');
  const [adjType, setAdjType] = useState<'CANCELLATION' | 'REFUND' | 'DEDUCTION' | 'CORRECTION' | 'REVERSAL'>('DEDUCTION');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const canFinance = hasUserPerm(user, 'manage_finance', 'FINANCE');

  async function loadFinance() {
    setError('');
    try {
      const res = await apiFetch<FinanceSummary>('/api/finance/summary');
      setData(res);
      if (!rcpComId && res.commission_records[0]) setRcpComId(res.commission_records[0].commission_id);
      if (!adjComId && res.commission_records[0]) setAdjComId(res.commission_records[0].commission_id);
      if (!payPayableId && res.partner_payables[0]) setPayPayableId(res.partner_payables[0].payable_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load finance ledger.');
    }
  }

  useEffect(() => {
    loadFinance();
  }, []);

  async function handleRecordReceipt(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/finance/receipts', {
        method: 'POST',
        body: JSON.stringify({
          commission_id: rcpComId,
          amount_received: rcpAmount,
          bank_reference: rcpRef,
        }),
      });
      setRcpAmount('');
      setRcpRef('');
      setNotice('Builder receipt verified with unique bank UTR reference.');
      await loadFinance();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record receipt.');
    }
  }

  async function handleCreatePayable(commissionId: string) {
    setError('');
    try {
      const res = await apiFetch<{ tds_pct?: string; tds_info?: { reason?: string } }>(
        '/api/finance/payables',
        {
          method: 'POST',
          body: JSON.stringify({ commission_id: commissionId }),
        }
      );
      setNotice(
        `Partner payable approved with automatic ${res.tds_pct || '20.00'}% TDS withholding${
          res.tds_info?.reason ? ` (${res.tds_info.reason})` : '.'
        }`
      );
      await loadFinance();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve payable.');
    }
  }

  async function handlePayout(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await apiFetch<{ payable_status: string }>('/api/finance/payout-transactions', {
        method: 'POST',
        body: JSON.stringify({
          payable_id: payPayableId,
          amount: payAmount,
          payment_reference: payRef,
        }),
      });
      setPayAmount('');
      setPayRef('');
      setNotice(`Payout transaction settled. Payable status is now ${humanize(res.payable_status)}.`);
      await loadFinance();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to settle payout.');
    }
  }

  async function handleAdjustment(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/finance/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          commission_id: adjComId,
          type: adjType,
          amount: adjAmount,
          reason: adjReason,
        }),
      });
      setAdjAmount('');
      setAdjReason('');
      setNotice('Append-only commission adjustment recorded.');
      await loadFinance();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record adjustment.');
    }
  }

  if (!data) {
    return (
      <div className="space-y-4">
        {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{error}</div>}
        <div className="h-48 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Commission &amp; Finance Ledger
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Entitlement, builder cash receipts, partner payables, partial payout transactions, and append-only adjustments remain strictly separated.
        </p>
      </div>

      {/* Totals strip */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        <div className="p-4">
          <p className="text-xs text-slate-500">Gross Entitlement</p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {formatINR(data.totals.gross_entitlement)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Builder Cash Received</p>
          <p className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
            {formatINR(data.totals.builder_received)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Net Partner Payables</p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {formatINR(data.totals.partner_payable_net)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Payouts Settled</p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {formatINR(data.totals.payouts_settled)}
          </p>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Segmented tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            ['entitlements', `Entitlements (${data.commission_records.length})`],
            ['statements', `Statements (${data.builder_commission_statements.length})`],
            ['receipts', `Receipts (${data.builder_receipts.length})`],
            ['payables', `Payables (${data.partner_payables.length})`],
            ['payouts', `Payouts (${data.payout_transactions.length})`],
            ['adjustments', `Adjustments (${data.commission_adjustments.length})`],
          ] as Array<[FinanceTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'entitlements' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Booking / Project</th>
                  <th className="px-4 py-2.5 font-medium">Partner</th>
                  <th className="px-4 py-2.5 font-medium">Mandate</th>
                  <th className="px-4 py-2.5 text-right font-medium">Gross</th>
                  <th className="px-4 py-2.5 text-right font-medium">Partner Share</th>
                  <th className="px-4 py-2.5 text-right font-medium">Cash Received</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.commission_records.map((c) => {
                  const hasPayable = data.partner_payables.some((p) => p.commission_id === c.commission_id);
                  return (
                    <tr key={c.commission_id}>
                      <td className="px-4 py-2.5">
                        <p className="font-mono font-medium text-slate-900">{c.booking_ref}</p>
                        <p className="text-[11px] text-slate-500">{c.project_name} · Unit {c.unit_ref}</p>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{c.partner_name}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">v{c.mandate_version_no}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-900 tabular-nums">{formatINR(c.gross_commission)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-900 tabular-nums">{formatINR(c.partner_amount)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums">{formatINR(c.total_received)}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-700">{humanize(c.status)}</td>
                      <td className="px-4 py-2.5 text-right">
                        {canFinance && !hasPayable ? (
                          <button
                            type="button"
                            onClick={() => handleCreatePayable(c.commission_id)}
                            className="whitespace-nowrap rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-50"
                          >
                            Approve Payable
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {hasPayable ? 'Payable Created' : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'statements' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-medium">Statement Ref</th>
                <th className="px-4 py-2.5 font-medium">Builder</th>
                <th className="px-4 py-2.5 text-right font-medium">Confirmed Amount</th>
                <th className="px-4 py-2.5 font-medium">Submitted</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.builder_commission_statements.map((s) => (
                <tr key={s.statement_id}>
                  <td className="px-4 py-2.5 font-mono font-medium text-slate-900">{s.statement_ref}</td>
                  <td className="px-4 py-2.5 text-slate-700">{s.builder_name}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-slate-900 tabular-nums">{formatINR(s.confirmed_amount)}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">{formatDate(s.submitted_at)}</td>
                  <td className={`px-4 py-2.5 font-medium ${s.status === 'MATCHED' ? 'text-emerald-700' : 'text-amber-700'}`}>{humanize(s.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'receipts' && (
        <div className="space-y-4">
          {canFinance && (
            <form onSubmit={handleRecordReceipt} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4">
              <select value={rcpComId} onChange={(e) => setRcpComId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                {data.commission_records.map((c) => (
                  <option key={c.commission_id} value={c.commission_id}>{c.booking_ref} · {c.project_name}</option>
                ))}
              </select>
              <input required value={rcpAmount} onChange={(e) => setRcpAmount(e.target.value)} placeholder="Amount Received" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              <input required value={rcpRef} onChange={(e) => setRcpRef(e.target.value)} placeholder="Unique Bank UTR Ref" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              <button type="submit" className="rounded-lg bg-[#EE2A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C81E19]">Record Receipt</button>
            </form>
          )}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Bank Reference</th>
                  <th className="px-4 py-2.5 font-medium">Builder</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount Received</th>
                  <th className="px-4 py-2.5 font-medium">Received At</th>
                  <th className="px-4 py-2.5 font-medium">Verification</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.builder_receipts.map((r) => (
                  <tr key={r.receipt_id}>
                    <td className="px-4 py-2.5 font-mono font-medium text-slate-900">{r.bank_reference}</td>
                    <td className="px-4 py-2.5 text-slate-700">{r.builder_name}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums">{formatINR(r.amount_received)}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">{formatDate(r.received_at)}</td>
                    <td className="px-4 py-2.5 font-medium text-emerald-700">{humanize(r.verification_status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'payables' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-medium">Partner</th>
                <th className="px-4 py-2.5 text-right font-medium">Amount Due</th>
                <th className="px-4 py-2.5 text-right font-medium">TDS Withheld</th>
                <th className="px-4 py-2.5 text-right font-medium">Net Payable</th>
                <th className="px-4 py-2.5 text-right font-medium">Settled</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.partner_payables.map((p) => (
                <tr key={p.payable_id}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{p.partner_name}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-slate-700 tabular-nums">{formatINR(p.amount_due)}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums">{formatINR(p.tax_withheld)}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">{formatINR(p.net_amount)}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums">{formatINR(p.total_paid)}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-800">{humanize(p.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'payouts' && (
        <div className="space-y-4">
          {canFinance && data.partner_payables.length > 0 && (
            <form onSubmit={handlePayout} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4">
              <select value={payPayableId} onChange={(e) => setPayPayableId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                {data.partner_payables.map((p) => (
                  <option key={p.payable_id} value={p.payable_id}>{p.partner_name} (Net {formatINR(p.net_amount)})</option>
                ))}
              </select>
              <input required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="Payout Amount (partial ok)" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              <input required value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Unique IMPS/NEFT Ref" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              <button type="submit" className="rounded-lg bg-[#EE2A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C81E19]">Execute Payout</button>
            </form>
          )}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Payment Ref</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th className="px-4 py-2.5 font-medium">Paid At</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.payout_transactions.map((t) => (
                  <tr key={t.payout_id}>
                    <td className="px-4 py-2.5 font-mono font-medium text-slate-900">{t.payment_reference}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums">{formatINR(t.amount)}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">{formatDate(t.paid_at)}</td>
                    <td className="px-4 py-2.5 font-medium text-emerald-700">{humanize(t.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'adjustments' && (
        <div className="space-y-4">
          {canFinance && (
            <form onSubmit={handleAdjustment} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-5">
              <select value={adjComId} onChange={(e) => setAdjComId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                {data.commission_records.map((c) => (
                  <option key={c.commission_id} value={c.commission_id}>{c.booking_ref}</option>
                ))}
              </select>
              <select value={adjType} onChange={(e) => setAdjType(e.target.value as any)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                <option value="DEDUCTION">Deduction</option>
                <option value="CANCELLATION">Cancellation</option>
                <option value="REFUND">Refund</option>
                <option value="CORRECTION">Correction</option>
                <option value="REVERSAL">Reversal</option>
              </select>
              <input required value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} placeholder="Amount" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              <input required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="Reason / approval note" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white">Append</button>
            </form>
          )}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th className="px-4 py-2.5 font-medium">Reason</th>
                  <th className="px-4 py-2.5 font-medium">Approved By</th>
                  <th className="px-4 py-2.5 font-medium">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.commission_adjustments.map((a) => (
                  <tr key={a.adjustment_id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{humanize(a.type)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-900 tabular-nums">{formatINR(a.amount)}</td>
                    <td className="px-4 py-2.5 text-slate-700">{a.reason}</td>
                    <td className="px-4 py-2.5 text-slate-600">{a.approved_by_name}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500 tabular-nums">{formatDate(a.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
