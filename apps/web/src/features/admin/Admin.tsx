import type { AnchorDto, AuditEntryDto, BranchDto, Page, ProductDto, SettingsDto, StaffDto } from '@lendify/api/dto';
import {
  FREQUENCIES,
  INTEREST_METHODS,
  PAYOFF_RULES,
  PRODUCT_KINDS,
  STAFF_ROLES,
  type BranchBody,
  type Fee,
  type ProductBody,
  type StaffBody,
  type StaffRole,
} from '@lendify/domain';
import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAction, useApi } from '../../api/hooks';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { Field, Input, Select } from '../../components/ui/Field';
import { Mono, PageHeader, Skeleton } from '../../components/ui/misc';
import { Table, Tabs } from '../../components/ui/Table';
import { api } from '../../lib/api';
import { formatDateTime, parsePeso, peso } from '../../lib/format';
import { ROLE } from '../../lib/labels';

type Tab = 'settings' | 'branches' | 'staff' | 'products' | 'audit';

export function Admin() {
  const [tab, setTab] = useState<Tab>('settings');
  return (
    <>
      <PageHeader title="Administration" />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        items={[
          ['settings', 'Company'],
          ['branches', 'Branches'],
          ['staff', 'Staff'],
          ['products', 'Products'],
          ['audit', 'Audit & blockchain'],
        ]}
      />
      {tab === 'settings' && <Settings />}
      {tab === 'branches' && <Branches />}
      {tab === 'staff' && <Staff />}
      {tab === 'products' && <Products />}
      {tab === 'audit' && <Audit />}
    </>
  );
}

function FormCard({ title, onSubmit, loading, children }: { title: string; onSubmit: () => void; loading: boolean; children: ReactNode }) {
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" loading={loading}>
          {title}
        </Button>
      </div>
    </form>
  );
}

function Settings() {
  const q = useApi<SettingsDto>('/settings');
  if (!q.data) return <Skeleton className="h-48" />;
  return <SettingsForm initial={q.data} />;
}

function SettingsForm({ initial }: { initial: SettingsDto }) {
  const [s, setS] = useState(initial);
  const save = useAction((body: SettingsDto) => api.put('/settings', body), { success: 'Company settings saved' });
  const text = (k: 'name' | 'address' | 'secRegistration' | 'tin', label: string) => (
    <Field label={label}>{(p) => <Input {...p} value={s[k]} onChange={(e) => setS({ ...s, [k]: e.target.value })} />}</Field>
  );
  return (
    <Card>
      <CardBody>
        <FormCard title="Save" loading={save.isPending} onSubmit={() => save.mutate(s)}>
          {text('name', 'Company name')}
          {text('address', 'Address')}
          {text('secRegistration', 'SEC registration no.')}
          {text('tin', 'TIN')}
          <Field label="Write-off after (days past due)">
            {(p) => (
              <Input {...p} type="number" value={s.writeOffDpd} onChange={(e) => setS({ ...s, writeOffDpd: Number(e.target.value) })} />
            )}
          </Field>
          <Field label="Reminder days before due">
            {(p) => (
              <Input
                {...p}
                type="number"
                value={s.reminderDaysBefore}
                onChange={(e) => setS({ ...s, reminderDaysBefore: Number(e.target.value) })}
              />
            )}
          </Field>
        </FormCard>
      </CardBody>
    </Card>
  );
}

function Branches() {
  const q = useApi<BranchDto[]>('/branches');
  const [edit, setEdit] = useState<BranchDto | 'new' | null>(null);
  const [f, setF] = useState<BranchBody>({ code: '', name: '', address: '', active: true });
  const save = useAction(
    (b: BranchBody) => (edit === 'new' ? api.post('/branches', b) : api.put(`/branches/${(edit as BranchDto).id}`, b)),
    {
      success: 'Branch saved',
      onSuccess: () => setEdit(null),
    },
  );
  const open = (b: BranchDto | 'new') => {
    setF(
      b === 'new'
        ? { code: '', name: '', address: '', active: true }
        : { code: b.code, name: b.name, address: b.address, active: b.active },
    );
    setEdit(b);
  };
  return (
    <Card>
      <CardHeader
        title="Branches"
        action={
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => open('new')}>
            Add branch
          </Button>
        }
      />
      <Table
        rows={q.data ?? []}
        rowKey={(b) => b.id}
        onRow={open}
        columns={[
          { header: 'Code', cell: (b) => <span className="font-mono">{b.code}</span> },
          { header: 'Name', cell: (b) => b.name },
          { header: 'Address', cell: (b) => b.address },
          { header: '', cell: (b) => !b.active && <Badge>Inactive</Badge> },
        ]}
      />
      <Dialog open={edit !== null} onClose={() => setEdit(null)} title={edit === 'new' ? 'Add branch' : 'Edit branch'}>
        <FormCard title="Save" loading={save.isPending} onSubmit={() => save.mutate(f)}>
          <Field label="Code" hint="Used in loan and receipt numbers">
            {(p) => <Input {...p} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} required />}
          </Field>
          <Field label="Name">
            {(p) => <Input {...p} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />}
          </Field>
          <div className="sm:col-span-2">
            <Field label="Address">
              {(p) => <Input {...p} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />}
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active
          </label>
        </FormCard>
      </Dialog>
    </Card>
  );
}

function Staff() {
  const q = useApi<StaffDto[]>('/staff');
  const branches = useApi<BranchDto[]>('/branches');
  const [edit, setEdit] = useState<StaffDto | 'new' | null>(null);
  const [f, setF] = useState({ name: '', role: 'officer' as StaffRole, branchId: '', limit: '', phone: '', active: true });
  const save = useAction((b: StaffBody) => (edit === 'new' ? api.post('/staff', b) : api.put(`/staff/${(edit as StaffDto).id}`, b)), {
    success: 'Staff member saved',
    onSuccess: () => setEdit(null),
  });
  const open = (s: StaffDto | 'new') => {
    setF(
      s === 'new'
        ? { name: '', role: 'officer', branchId: branches.data?.[0]?.id ?? '', limit: '', phone: '', active: true }
        : {
            name: s.name,
            role: s.role,
            branchId: s.branchId ?? '',
            limit: s.approvalLimit === null ? '' : String(s.approvalLimit / 100),
            phone: s.contact.value,
            active: s.active,
          },
    );
    setEdit(s);
  };
  const branchName = (id: string | null) => (id ? (branches.data?.find((b) => b.id === id)?.code ?? '') : 'All branches');
  const contact = (v: string): StaffBody['contact'] => {
    if (v.includes('@')) return { channel: 'email', destination: v.trim().toLowerCase() };
    const digits = v.replace(/\D/g, '');
    return { channel: 'sms', destination: digits.startsWith('63') ? `+${digits}` : `+63${digits.replace(/^0/, '')}` };
  };
  return (
    <Card>
      <CardHeader
        title="Staff"
        action={
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => open('new')}>
            Add staff
          </Button>
        }
      />
      <Table
        rows={q.data ?? []}
        rowKey={(s) => s.id}
        onRow={open}
        columns={[
          { header: 'Name', cell: (s) => s.name },
          { header: 'Role', cell: (s) => ROLE[s.role] },
          { header: 'Branch', cell: (s) => branchName(s.branchId) },
          {
            header: 'Approval limit',
            align: 'right',
            cell: (s) =>
              s.role === 'manager' || s.role === 'admin' ? (s.approvalLimit === null ? 'No limit' : peso(s.approvalLimit)) : '—',
          },
          { header: 'Sign-in', cell: (s) => s.contact.value },
          { header: '', cell: (s) => !s.active && <Badge>Inactive</Badge> },
        ]}
      />
      <Dialog open={edit !== null} onClose={() => setEdit(null)} title={edit === 'new' ? 'Add staff member' : 'Edit staff member'}>
        <FormCard
          title="Save"
          loading={save.isPending}
          onSubmit={() =>
            save.mutate({
              name: f.name.trim(),
              role: f.role,
              branchId: f.branchId || null,
              approvalLimit: f.limit ? parsePeso(f.limit) : null,
              contact: contact(f.phone),
              active: f.active,
            })
          }
        >
          <Field label="Name">
            {(p) => <Input {...p} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />}
          </Field>
          <Field label="Role">
            {(p) => (
              <Select {...p} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as StaffRole })}>
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE[r]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Branch">
            {(p) => (
              <Select {...p} value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}>
                <option value="">All branches</option>
                {branches.data?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Sign-in mobile or email">
            {(p) => <Input {...p} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} required />}
          </Field>
          <Field label="Approval limit" hint="Managers and admins; empty for no limit">
            {(p) => <Input {...p} prefix="₱" inputMode="decimal" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} />}
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active (inactive staff
            cannot sign in)
          </label>
        </FormCard>
      </Dialog>
    </Card>
  );
}

const EMPTY_PRODUCT: ProductBody = {
  name: '',
  kind: 'personal',
  method: 'flat',
  frequency: 'monthly',
  ratePerMonthBp: 300,
  minPrincipal: 5_000_00,
  maxPrincipal: 100_000_00,
  minInstallments: 3,
  maxInstallments: 12,
  fees: [],
  penalty: { rateBp: 500, graceDays: 3, capBp: 3_000 },
  payoffRule: 'full_interest',
  requiresCollateral: false,
  maxLtvBp: null,
  coMakersRequired: 0,
  active: true,
};

function Products() {
  const q = useApi<ProductDto[]>('/products');
  const [edit, setEdit] = useState<ProductDto | 'new' | null>(null);
  return (
    <Card>
      <CardHeader
        title="Loan products"
        action={
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>
            Add product
          </Button>
        }
      />
      <Table
        rows={q.data ?? []}
        rowKey={(p) => p.id}
        onRow={setEdit}
        columns={[
          { header: 'Name', cell: (p) => p.name },
          { header: 'Rate', cell: (p) => `${(p.ratePerMonthBp / 100).toFixed(2)}%/mo ${p.method}` },
          { header: 'Payments', cell: (p) => `${p.minInstallments}–${p.maxInstallments} ${p.frequency.replace('_', '-')}` },
          { header: 'Amount', cell: (p) => `${peso(p.minPrincipal)}–${peso(p.maxPrincipal)}` },
          { header: '', cell: (p) => !p.active && <Badge>Inactive</Badge> },
        ]}
      />
      {edit !== null && <ProductDialog key={edit === 'new' ? 'new' : edit.id} product={edit} onClose={() => setEdit(null)} />}
    </Card>
  );
}

function ProductDialog({ product, onClose }: { product: ProductDto | 'new'; onClose: () => void }) {
  const [p, setP] = useState<ProductBody>(product === 'new' ? EMPTY_PRODUCT : product);
  const save = useAction((b: ProductBody) => (product === 'new' ? api.post('/products', b) : api.put(`/products/${product.id}`, b)), {
    success: 'Product saved',
    onSuccess: onClose,
  });
  const num = (label: string, value: number, set: (n: number) => void, hint?: string) => (
    <Field label={label} hint={hint}>
      {(f) => <Input {...f} type="number" step="any" value={value} onChange={(e) => set(Number(e.target.value))} />}
    </Field>
  );
  const pesoField = (label: string, value: number, set: (n: number) => void) => (
    <Field label={label}>
      {(f) => <Input {...f} prefix="₱" defaultValue={value / 100} onChange={(e) => set(parsePeso(e.target.value) ?? 0)} />}
    </Field>
  );
  const select = <T extends string>(label: string, value: T, options: readonly T[], set: (v: T) => void) => (
    <Field label={label}>
      {(f) => (
        <Select {...f} value={value} onChange={(e) => set(e.target.value as T)}>
          {options.map((o) => (
            <option key={o} value={o}>
              {o.replace(/_/g, ' ')}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
  const setFee = (i: number, fee: Fee) => setP({ ...p, fees: p.fees.map((x, j) => (j === i ? fee : x)) });
  return (
    <Dialog open onClose={onClose} title={product === 'new' ? 'Add product' : `Edit ${product.name}`}>
      <div className="max-h-[70vh] overflow-y-auto pr-1">
        <FormCard title="Save product" loading={save.isPending} onSubmit={() => save.mutate(p)}>
          <div className="sm:col-span-2">
            <Field label="Name">
              {(f) => <Input {...f} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} required />}
            </Field>
          </div>
          {select('Kind', p.kind, PRODUCT_KINDS, (kind) => setP({ ...p, kind }))}
          {select('Interest method', p.method, INTEREST_METHODS, (method) => setP({ ...p, method }))}
          {select('Frequency', p.frequency, FREQUENCIES, (frequency) => setP({ ...p, frequency }))}
          {num('Rate per month (%)', p.ratePerMonthBp / 100, (n) => setP({ ...p, ratePerMonthBp: Math.round(n * 100) }))}
          {pesoField('Minimum amount', p.minPrincipal, (n) => setP({ ...p, minPrincipal: n }))}
          {pesoField('Maximum amount', p.maxPrincipal, (n) => setP({ ...p, maxPrincipal: n }))}
          {num('Minimum installments', p.minInstallments, (n) => setP({ ...p, minInstallments: n }))}
          {num('Maximum installments', p.maxInstallments, (n) => setP({ ...p, maxInstallments: n }))}
          {num('Penalty per month (%)', p.penalty.rateBp / 100, (n) =>
            setP({ ...p, penalty: { ...p.penalty, rateBp: Math.round(n * 100) } }),
          )}
          {num('Grace days', p.penalty.graceDays, (n) => setP({ ...p, penalty: { ...p.penalty, graceDays: n } }))}
          {num('Penalty cap (% of principal)', p.penalty.capBp / 100, (n) =>
            setP({ ...p, penalty: { ...p.penalty, capBp: Math.round(n * 100) } }),
          )}
          {select('Early payoff', p.payoffRule, PAYOFF_RULES, (payoffRule) => setP({ ...p, payoffRule }))}
          {num('Co-makers required', p.coMakersRequired, (n) => setP({ ...p, coMakersRequired: n }))}
          {num(
            'Max loan-to-value (%)',
            p.maxLtvBp === null ? 0 : p.maxLtvBp / 100,
            (n) => setP({ ...p, maxLtvBp: n ? Math.round(n * 100) : null }),
            '0 for none',
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={p.requiresCollateral} onChange={(e) => setP({ ...p, requiresCollateral: e.target.checked })} />{' '}
            Requires collateral
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} /> Active
          </label>
          <fieldset className="space-y-2 rounded-lg border border-line p-3 sm:col-span-2">
            <legend className="px-1 text-sm font-medium">Fees deducted from proceeds</legend>
            {p.fees.map((fee, i) => (
              <div key={i} className="flex items-end gap-2">
                <Input aria-label="Fee name" value={fee.name} onChange={(e) => setFee(i, { ...fee, name: e.target.value })} />
                <Select
                  aria-label="Fee kind"
                  className="w-32"
                  value={fee.kind}
                  onChange={(e) =>
                    setFee(
                      i,
                      e.target.value === 'percent'
                        ? { name: fee.name, kind: 'percent', bp: 0 }
                        : e.target.value === 'fixed'
                          ? { name: fee.name, kind: 'fixed', amount: 0 }
                          : { name: fee.name, kind: 'per_bracket', per: 200_00, amount: 1_50 },
                    )
                  }
                >
                  <option value="percent">%</option>
                  <option value="fixed">Fixed ₱</option>
                  <option value="per_bracket">Per ₱ bracket</option>
                </Select>
                {fee.kind === 'percent' && (
                  <Input
                    aria-label="Percent"
                    className="w-24"
                    type="number"
                    step="any"
                    value={fee.bp / 100}
                    onChange={(e) => setFee(i, { ...fee, bp: Math.round(Number(e.target.value) * 100) })}
                  />
                )}
                {fee.kind !== 'percent' && (
                  <Input
                    aria-label="Amount"
                    className="w-24"
                    defaultValue={fee.amount / 100}
                    onChange={(e) => setFee(i, { ...fee, amount: parsePeso(e.target.value) ?? 0 })}
                  />
                )}
                {fee.kind === 'per_bracket' && (
                  <Input
                    aria-label="Per bracket"
                    className="w-24"
                    defaultValue={fee.per / 100}
                    onChange={(e) => setFee(i, { ...fee, per: parsePeso(e.target.value) ?? 1 })}
                  />
                )}
                <button type="button" aria-label="Remove fee" onClick={() => setP({ ...p, fees: p.fees.filter((_, j) => j !== i) })}>
                  <Trash2 className="size-4 text-muted" />
                </button>
              </div>
            ))}
            <Button
              size="sm"
              variant="ghost"
              icon={<Plus className="size-4" />}
              onClick={() => setP({ ...p, fees: [...p.fees, { name: 'Processing fee', kind: 'percent', bp: 300 }] })}
            >
              Add fee
            </Button>
          </fieldset>
        </FormCard>
      </div>
    </Dialog>
  );
}

function Audit() {
  const audit = useApi<Page<AuditEntryDto>>('/audit?limit=100');
  const anchors = useApi<AnchorDto[]>('/anchors');
  const [check, setCheck] = useState<{ ok: boolean; checked: number; brokenAt: number | null } | null>(null);
  const verify = useAction(() => api.get<{ ok: boolean; checked: number; brokenAt: number | null }>('/audit/verify'), {
    onSuccess: setCheck,
  });
  const nightly = useAction(() => api.post<{ reminders: number; anchor: number | null }>('/admin/sweep'), {
    success: (r) =>
      `Balances refreshed · ${r.reminders} reminders · ${r.anchor ? `anchor #${r.anchor} published` : 'nothing new to anchor'}`,
  });
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Nightly jobs"
          description="Refresh balances and days past due, send due reminders, and anchor new audit entries. They run automatically every night."
          action={
            <Button size="sm" variant="secondary" loading={nightly.isPending} onClick={() => nightly.mutate(undefined)}>
              Run now
            </Button>
          }
        />
      </Card>
      <Card>
        <CardHeader
          title="Audit log integrity"
          description="Each entry includes the hash of the previous one; editing any entry breaks the chain."
          action={
            <Button size="sm" icon={<ShieldCheck className="size-4" />} loading={verify.isPending} onClick={() => verify.mutate(undefined)}>
              Verify chain
            </Button>
          }
        />
        {check && (
          <CardBody>
            {check.ok ? (
              <Badge tone="ok">All {check.checked} entries intact</Badge>
            ) : (
              <Badge tone="bad">Chain broken at entry #{check.brokenAt}</Badge>
            )}
          </CardBody>
        )}
      </Card>
      <Card>
        <CardHeader title="Blockchain anchors" description="Merkle roots of the audit log published on a public chain." />
        <Table
          rows={anchors.data ?? []}
          rowKey={(a) => String(a.id)}
          empty={<p className="p-4 text-sm text-muted">Nothing anchored yet. Anchoring runs nightly.</p>}
          columns={[
            { header: '#', cell: (a) => a.id },
            { header: 'Entries', cell: (a) => `${a.fromAuditId}–${a.toAuditId}` },
            { header: 'Root', cell: (a) => <Mono>{a.merkleRoot.slice(0, 16)}…</Mono> },
            { header: 'Network', cell: (a) => a.network },
            { header: 'Transaction', cell: (a) => (a.txHash ? <Mono>{a.txHash.slice(0, 18)}…</Mono> : '—') },
            {
              header: 'Status',
              cell: (a) => <Badge tone={a.status === 'confirmed' ? 'ok' : a.status === 'failed' ? 'bad' : 'warn'}>{a.status}</Badge>,
            },
          ]}
        />
      </Card>
      <Card>
        <CardHeader title="Recent audit entries" />
        <Table
          rows={audit.data?.items ?? []}
          rowKey={(e) => String(e.id)}
          columns={[
            { header: '#', cell: (e) => e.id },
            { header: 'When', cell: (e) => formatDateTime(e.at) },
            { header: 'Action', cell: (e) => e.action },
            {
              header: 'Verify',
              cell: (e) => (
                <a className="text-accent hover:underline" href={`/verify/${e.hash}`} target="_blank" rel="noreferrer">
                  {e.hash.slice(0, 12)}…
                </a>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
