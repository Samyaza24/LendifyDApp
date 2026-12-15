import type { ClientSummaryDto, LoanDetailDto, ProductDto } from '@lendify/api/dto';
import { COLLATERAL_KINDS, buildSchedule, disclose, type ApplicationBody, type CollateralKind } from '@lendify/domain';
import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAction, useApi } from '../../api/hooks';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { Rows } from '../../components/ui/Table';
import { api } from '../../lib/api';
import { formatCivil, parsePeso, peso, todayManila } from '../../lib/format';
import { COLLATERAL_KIND } from '../../lib/labels';

const FREQ = { weekly: 'weekly', semi_monthly: 'semi-monthly', monthly: 'monthly' } as const;
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

export function NewLoan() {
  const [params] = useSearchParams();
  const clientId = params.get('clientId');
  const client = useApi<ClientSummaryDto>(clientId ? `/clients/${clientId}` : null);
  const products = useApi<ProductDto[]>('/products');
  if (!clientId) return <ErrorState error={new Error('Open a client and choose “New loan”.')} />;
  if (client.isError) return <ErrorState error={client.error} />;
  if (!client.data || !products.data) return <Skeleton className="h-64" />;
  return <Application client={client.data} products={products.data.filter((p) => p.active)} />;
}

function Application({ client, products }: { client: ClientSummaryDto; products: ProductDto[] }) {
  const navigate = useNavigate();
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const product = products.find((p) => p.id === productId);
  const [amount, setAmount] = useState('');
  const [installments, setInstallments] = useState(String(product?.minInstallments ?? ''));
  const [purpose, setPurpose] = useState('');
  const [collateral, setCollateral] = useState({ kind: 'vehicle' as CollateralKind, description: '', documentRef: '' });
  const [coMakers, setCoMakers] = useState<ClientSummaryDto[]>([]);
  const [q, setQ] = useState('');
  const search = useApi<ClientSummaryDto[]>(q.trim().length >= 2 ? `/clients?q=${encodeURIComponent(q)}&limit=8` : null);

  const principal = parsePeso(amount);
  const n = Number(installments);
  const valid =
    product &&
    principal !== null &&
    principal >= product.minPrincipal &&
    principal <= product.maxPrincipal &&
    Number.isInteger(n) &&
    n >= product.minInstallments &&
    n <= product.maxInstallments;

  const preview = useMemo(() => {
    if (!valid || !product || principal === null) return null;
    const terms = {
      productId: product.id,
      productName: product.name,
      kind: product.kind,
      method: product.method,
      frequency: product.frequency,
      ratePerMonthBp: product.ratePerMonthBp,
      principal,
      installments: n,
      fees: product.fees,
      penalty: product.penalty,
      payoffRule: product.payoffRule,
      maxLtvBp: product.maxLtvBp,
    };
    const releaseDate = todayManila();
    const schedule = buildSchedule(terms, releaseDate);
    return { schedule, d: disclose(terms, releaseDate, schedule) };
  }, [valid, product, principal, n]);

  const create = useAction((body: ApplicationBody) => api.post<LoanDetailDto>('/loans', body), {
    success: (l) => `Application ${l.loanNo} created`,
    onSuccess: (l) => navigate(`/loans/${l.loan.id}`),
  });

  if (!product) return <ErrorState error={new Error('No active loan products. An administrator must add one.')} />;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="New loan application" description={`${client.name} · ${client.clientNo}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card>
          <form
            className="space-y-4 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!valid || principal === null) return;
              create.mutate({
                clientId: client.id,
                productId,
                principal,
                installments: n,
                purpose: purpose.trim(),
                collateral:
                  product.requiresCollateral || collateral.description.trim()
                    ? { ...collateral, description: collateral.description.trim() }
                    : null,
                coMakerIds: coMakers.map((c) => c.id),
              });
            }}
          >
            <Field label="Product">
              {(p) => (
                <Select
                  {...p}
                  value={productId}
                  onChange={(e) => {
                    setProductId(e.target.value);
                    setInstallments(String(products.find((x) => x.id === e.target.value)?.minInstallments ?? ''));
                  }}
                >
                  {products.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <p className="text-xs text-muted">
              {(product.ratePerMonthBp / 100).toFixed(2)}% per month, {product.method === 'flat' ? 'add-on' : 'diminishing'},{' '}
              {FREQ[product.frequency]} payments · {peso(product.minPrincipal)}–{peso(product.maxPrincipal)} · {product.minInstallments}–
              {product.maxInstallments} installments
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Amount">
                {(p) => <Input {...p} prefix="₱" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />}
              </Field>
              <Field label="Number of installments">
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    value={installments}
                    onChange={(e) => setInstallments(e.target.value.replace(/\D/g, ''))}
                    required
                  />
                )}
              </Field>
            </div>
            <Field label="Purpose" optional>
              {(p) => <Textarea {...p} value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={500} />}
            </Field>

            <fieldset className="space-y-3 rounded-lg border border-line p-4">
              <legend className="px-1 text-sm font-medium">Collateral {product.requiresCollateral ? '' : '(optional)'}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Kind">
                  {(p) => (
                    <Select
                      {...p}
                      value={collateral.kind}
                      onChange={(e) => setCollateral({ ...collateral, kind: e.target.value as CollateralKind })}
                    >
                      {COLLATERAL_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {COLLATERAL_KIND[k]}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Document reference" hint="OR/CR or TCT number">
                  {(p) => (
                    <Input
                      {...p}
                      value={collateral.documentRef}
                      onChange={(e) => setCollateral({ ...collateral, documentRef: e.target.value })}
                    />
                  )}
                </Field>
              </div>
              <Field label="Description">
                {(p) => (
                  <Input
                    {...p}
                    value={collateral.description}
                    onChange={(e) => setCollateral({ ...collateral, description: e.target.value })}
                    placeholder="2019 Honda Click 125, plate ABC 1234"
                    required={product.requiresCollateral}
                  />
                )}
              </Field>
            </fieldset>

            <fieldset className="space-y-3 rounded-lg border border-line p-4">
              <legend className="px-1 text-sm font-medium">
                Co-makers {product.coMakersRequired ? `(${product.coMakersRequired} required)` : '(optional)'}
              </legend>
              {coMakers.map((c) => (
                <div key={c.id} className="flex items-center justify-between text-sm">
                  {c.name} <span className="font-mono text-xs text-muted">{c.clientNo}</span>
                  <button type="button" aria-label={`Remove ${c.name}`} onClick={() => setCoMakers(coMakers.filter((x) => x.id !== c.id))}>
                    <X className="size-4 text-muted" />
                  </button>
                </div>
              ))}
              <Input aria-label="Find a co-maker" placeholder="Search existing clients" value={q} onChange={(e) => setQ(e.target.value)} />
              {search.data
                ?.filter((c) => c.id !== client.id && !coMakers.some((x) => x.id === c.id))
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="block w-full rounded-md px-2 py-1 text-left text-sm hover:bg-surface-muted"
                    onClick={() => {
                      setCoMakers([...coMakers, c]);
                      setQ('');
                    }}
                  >
                    {c.name} <span className="text-xs text-muted">{c.clientNo}</span>
                  </button>
                ))}
            </fieldset>

            <div className="flex justify-end">
              <Button type="submit" loading={create.isPending} disabled={!valid}>
                Create application
              </Button>
            </div>
          </form>
        </Card>

        <Card className="h-fit lg:sticky lg:top-20">
          <CardHeader title="If released today" />
          <CardBody>
            {preview ? (
              <>
                <Rows
                  items={[
                    ['Principal', peso(preview.d.principal)],
                    ...preview.d.fees.map((f): [string, string] => [`Less ${f.name}`, peso(f.amount)]),
                    ['Net proceeds', <strong key="n">{peso(preview.d.netProceeds)}</strong>],
                    ['Interest', peso(preview.d.totalInterest)],
                    ['Total payments', peso(preview.d.totalPayments)],
                    ['Installment', `${peso(preview.schedule[0]!.amount)} × ${preview.schedule.length}`],
                    ['First due', formatCivil(preview.schedule[0]!.dueDate)],
                    ['Effective rate', `${pct(preview.d.eirMonthly)}/mo · ${pct(preview.d.eirAnnual)}/yr`],
                  ]}
                />
              </>
            ) : (
              <p className="text-sm text-muted">Enter an amount and installments within the product’s limits.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
