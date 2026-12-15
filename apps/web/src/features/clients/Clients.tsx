import type { BranchDto, ClientDto, ClientSummaryDto, LoanSummaryDto } from '@lendify/api/dto';
import { can, type ClientBody } from '@lendify/domain';
import { Pencil, Plus, Search, UserRound } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useAction, useApi, useMe } from '../../api/hooks';
import { StatusBadge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Field, Input, Select } from '../../components/ui/Field';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { Rows, Table } from '../../components/ui/Table';
import { api } from '../../lib/api';
import { formatCivil, parsePeso, peso } from '../../lib/format';

export function Clients() {
  const [q, setQ] = useState('');
  const me = useMe().data;
  const list = useApi<ClientSummaryDto[]>(`/clients?q=${encodeURIComponent(q)}`);
  const navigate = useNavigate();
  return (
    <>
      <PageHeader
        title="Clients"
        action={
          me &&
          can(me.role, 'clients.manage') && (
            <ButtonLink to="/clients/new">
              <Plus className="size-4" /> New client
            </ButtonLink>
          )
        }
      />
      <Card>
        <div className="border-b border-line p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted" />
            <Input
              aria-label="Search clients"
              className="pl-9"
              placeholder="Search by name or client number"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
        {list.isError ? (
          <div className="p-4">
            <ErrorState error={list.error} />
          </div>
        ) : !list.data ? (
          <Skeleton className="m-4 h-24" />
        ) : (
          <Table
            rows={list.data}
            rowKey={(c) => c.id}
            onRow={(c) => navigate(`/clients/${c.id}`)}
            empty={<EmptyState icon={<UserRound className="size-5" />} title="No clients found" />}
            columns={[
              { header: 'Client no.', cell: (c) => <span className="font-mono text-xs">{c.clientNo}</span> },
              { header: 'Name', cell: (c) => c.name },
            ]}
          />
        )}
      </Card>
    </>
  );
}

export function ClientDetail() {
  const { id } = useParams();
  const me = useMe().data;
  const client = useApi<ClientDto>(`/clients/${id}`);
  const loans = useApi<LoanSummaryDto[]>(`/clients/${id}/loans`);
  const navigate = useNavigate();
  if (client.isError) return <ErrorState error={client.error} />;
  const c = client.data;
  if (!c) return <Skeleton className="h-64" />;
  return (
    <>
      <PageHeader
        title={c.name}
        description={c.clientNo}
        action={
          <div className="flex gap-2">
            {me && can(me.role, 'clients.manage') && (
              <ButtonLink variant="secondary" to={`/clients/${c.id}/edit`}>
                <Pencil className="size-4" /> Edit
              </ButtonLink>
            )}
            {me && can(me.role, 'loan.prepare') && (
              <ButtonLink to={`/loans/new?clientId=${c.id}`}>
                <Plus className="size-4" /> New loan
              </ButtonLink>
            )}
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
        <Card>
          <CardBody>
            <Rows
              items={[
                ['Birth date', formatCivil(c.birthDate)],
                ['Address', c.address || '—'],
                ['Contact', c.contact?.destination ?? '—'],
                ['ID', c.idType ? `${c.idType} ${c.idNumber}` : '—'],
                ['Employer / business', c.employer || '—'],
                ['Monthly income', c.monthlyIncome === null ? '—' : peso(c.monthlyIncome)],
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Loans" />
          {loans.data && (
            <Table
              rows={loans.data}
              rowKey={(l) => l.id}
              onRow={(l) => navigate(`/loans/${l.id}`)}
              empty={<p className="p-4 text-sm text-muted">No loans yet.</p>}
              columns={[
                { header: 'Loan', cell: (l) => <span className="font-mono text-xs">{l.loanNo}</span> },
                { header: 'Product', cell: (l) => l.productName },
                { header: 'Principal', align: 'right', cell: (l) => peso(l.principal) },
                { header: 'Outstanding', align: 'right', cell: (l) => peso(l.outstanding) },
                { header: 'Status', cell: (l) => <StatusBadge status={l.status} /> },
              ]}
            />
          )}
        </Card>
      </div>
    </>
  );
}

type Form = Omit<ClientBody, 'monthlyIncome' | 'contact' | 'birthDate'> & { monthlyIncome: string; phone: string; birthDate: string };

export function ClientForm() {
  const { id } = useParams();
  const me = useMe().data;
  const existing = useApi<ClientDto>(id ? `/clients/${id}` : null);
  const branches = useApi<BranchDto[]>('/branches');
  if (id && !existing.data) return <Skeleton className="h-64" />;
  if (!me || !branches.data) return <Skeleton className="h-64" />;
  return <ClientFormBody key={id ?? 'new'} existing={existing.data} branches={branches.data} defaultBranch={me.branchId} />;
}

function ClientFormBody({
  existing,
  branches,
  defaultBranch,
}: {
  existing?: ClientDto;
  branches: BranchDto[];
  defaultBranch: string | null;
}) {
  const navigate = useNavigate();
  const [f, setF] = useState<Form>({
    branchId: existing?.branchId ?? defaultBranch ?? branches.find((b) => b.active)?.id ?? '',
    firstName: existing?.firstName ?? '',
    middleName: existing?.middleName ?? '',
    lastName: existing?.lastName ?? '',
    birthDate: existing?.birthDate ?? '',
    address: existing?.address ?? '',
    phone: existing?.contact?.destination ?? '',
    idType: existing?.idType ?? '',
    idNumber: existing?.idNumber ?? '',
    employer: existing?.employer ?? '',
    monthlyIncome: existing?.monthlyIncome ? String(existing.monthlyIncome / 100) : '',
  });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const save = useAction(
    (body: ClientBody) => (existing ? api.put<ClientDto>(`/clients/${existing.id}`, body) : api.post<ClientDto>('/clients', body)),
    { success: 'Client saved', onSuccess: (c) => navigate(`/clients/${c.id}`) },
  );
  const phone = f.phone.replace(/\D/g, '');
  const submit = () =>
    save.mutate({
      branchId: f.branchId,
      firstName: f.firstName.trim(),
      middleName: f.middleName.trim(),
      lastName: f.lastName.trim(),
      birthDate: f.birthDate || null,
      address: f.address.trim(),
      contact: phone ? { channel: 'sms', destination: phone.startsWith('63') ? `+${phone}` : `+63${phone.replace(/^0/, '')}` } : null,
      idType: f.idType.trim(),
      idNumber: f.idNumber.trim(),
      employer: f.employer.trim(),
      monthlyIncome: f.monthlyIncome ? parsePeso(f.monthlyIncome) : null,
    });
  const text = (k: keyof Form, label: string, props: Record<string, unknown> = {}) => (
    <Field label={label}>{(p) => <Input {...p} {...props} value={f[k]} onChange={(e) => set(k, e.target.value)} />}</Field>
  );
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={existing ? `Edit ${existing.name}` : 'New client'} />
      <Card>
        <form
          className="grid gap-4 p-5 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {!defaultBranch && !existing && (
            <Field label="Branch">
              {(p) => (
                <Select {...p} value={f.branchId} onChange={(e) => set('branchId', e.target.value)}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          {text('firstName', 'First name', { required: true })}
          {text('middleName', 'Middle name')}
          {text('lastName', 'Last name', { required: true })}
          {text('birthDate', 'Birth date', { type: 'date' })}
          <div className="sm:col-span-2">{text('address', 'Address')}</div>
          {text('phone', 'Mobile number', { placeholder: '0917 123 4567', inputMode: 'tel' })}
          {text('employer', 'Employer or business')}
          {text('idType', 'ID type', { placeholder: 'PhilSys, UMID, Driver’s license' })}
          {text('idNumber', 'ID number')}
          {text('monthlyIncome', 'Monthly income (₱)', { inputMode: 'decimal' })}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button variant="secondary" onClick={() => navigate(-1)}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save client
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
