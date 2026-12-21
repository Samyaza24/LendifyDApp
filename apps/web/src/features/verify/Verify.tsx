import type { VerificationDto } from '@lendify/api/dto';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { Logo } from '../../components/layout/Logo';
import { Card, CardBody } from '../../components/ui/Card';
import { ErrorState, Mono, Skeleton } from '../../components/ui/misc';
import { Rows } from '../../components/ui/Table';
import { api } from '../../lib/api';
import { formatDateTime, peso } from '../../lib/format';

const ACTIONS: Record<string, string> = {
  'loan.payment_posted': 'Payment received',
  'loan.documents_prepared': 'Loan documents prepared',
  'loan.released': 'Loan released',
  'loan.closed': 'Loan fully paid',
};

/** Public page: anyone holding a receipt or loan document can check it here */
export function Verify() {
  const { hash } = useParams();
  const q = useQuery({ queryKey: ['verify', hash], queryFn: () => api.get<VerificationDto>(`/public/verify/${hash}`), retry: false });
  const v = q.data;
  const ok = v && v.entry.intact && v.anchor?.proofValid;
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <Logo />
      <h1 className="mt-8 text-2xl font-semibold tracking-tight">Record verification</h1>
      <p className="mt-1 text-sm text-muted">
        Checks that a record has not been changed since it was written, against a fingerprint published on a public blockchain.
      </p>
      <div className="mt-6">
        {q.isError ? (
          <ErrorState error={q.error} />
        ) : !v ? (
          <Skeleton className="h-48" />
        ) : (
          <Card>
            <CardBody className="space-y-4">
              <div className="flex items-center gap-3">
                {ok ? (
                  <CheckCircle2 className="size-8 text-ok" />
                ) : (
                  <XCircle className={v.entry.intact ? 'size-8 text-warn' : 'size-8 text-bad'} />
                )}
                <div>
                  <p className="font-semibold">
                    {!v.entry.intact
                      ? 'This record was altered'
                      : ok
                        ? 'Verified on the blockchain'
                        : 'Intact, not yet published on the blockchain'}
                  </p>
                  <p className="text-sm text-muted">
                    {ACTIONS[v.entry.action] ?? v.entry.action} · {formatDateTime(v.entry.at)}
                  </p>
                </div>
              </div>
              <Rows
                items={[
                  ...(typeof v.entry.details.amount === 'number' ? ([['Amount', peso(v.entry.details.amount)]] as [string, string][]) : []),
                  ...(v.entry.details.releaseDate ? ([['Release date', String(v.entry.details.releaseDate)]] as [string, string][]) : []),
                  ...(v.entry.details.termsHash
                    ? ([['Terms fingerprint', <Mono key="t">{String(v.entry.details.termsHash)}</Mono>]] as [string, ReactNode][])
                    : []),
                  ['Record fingerprint', <Mono key="h">{v.entry.hash}</Mono>],
                  ...(v.anchor
                    ? ([
                        ['Network', v.anchor.network === 'fake' ? 'Local test chain (not public)' : v.anchor.network],
                        ['Published root', <Mono key="r">{v.anchor.merkleRoot}</Mono>],
                        ['Block', v.anchor.blockNumber],
                        [
                          'Transaction',
                          v.anchor.explorerUrl ? (
                            <a
                              key="tx"
                              className="inline-flex items-center gap-1 text-accent hover:underline"
                              href={v.anchor.explorerUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              View <ExternalLink className="size-3.5" />
                            </a>
                          ) : (
                            <Mono key="tx">{v.anchor.txHash}</Mono>
                          ),
                        ],
                      ] as [string, ReactNode][])
                    : []),
                ]}
              />
              <p className="text-xs text-muted">
                Compare the terms fingerprint or amount with your printed document. No personal information is shown on this page.
              </p>
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}
