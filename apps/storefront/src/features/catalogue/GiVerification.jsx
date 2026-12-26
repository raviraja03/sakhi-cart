import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, BadgeCheck, CheckCircle2, Circle, Clock, Download, FileText, Package, Search, Tag, Trash2, Upload, XCircle } from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import ConfirmDialog from '../../components/ui/ConfirmDialog.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { hasMessage } from '../../i18n/translate.js';
import { useT } from '../../i18n/useT.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { productActions, saveDownload, useCatalogueOptions, useGiOverview, useProductMutation, useSellerProduct } from './catalogueApi.js';
import { StatusTag } from './PortalShell.jsx';
import { MAX_MB, giErrorText, giStatusKey, todayIST, validateGiForm } from './giHelpers.js';

const Panel = ({ title, id, children }) => (
  <section aria-labelledby={id} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
    <h2 id={id} className="mb-4 break-words font-display text-h4 text-brown">{title}</h2>
    {children}
  </section>
);

// GI tag verification for sellers (client feedback, Phase 5). The seller keeps a draft with the GI details and documents,
// submits it, and follows the review. Approval is a platform decision (the API refuses anything else); nothing here
// can show a badge. Every label is in Hindi and English.

const MAX_FILES = 5;
const ACCEPT = ['application/pdf', 'image/jpeg', 'image/png'];
const IN_REVIEW = ['PENDING', 'UNDER_REVIEW'];
const WITHDRAWABLE = ['PENDING', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'VERIFIED'];
const SUBMITTABLE = ['UNVERIFIED', 'CORRECTION_REQUIRED'];

const STATUS_META = {
  NONE: { tone: 'neutral', icon: Circle },
  UNVERIFIED: { tone: 'neutral', icon: FileText },
  PENDING: { tone: 'gold', icon: Clock },
  UNDER_REVIEW: { tone: 'gold', icon: Search },
  CORRECTION_REQUIRED: { tone: 'orange', icon: AlertCircle },
  VERIFIED: { tone: 'green', icon: BadgeCheck },
  EXPIRED: { tone: 'pink', icon: Clock },
  INCOMPLETE: { tone: 'orange', icon: AlertCircle },
  REJECTED: { tone: 'pink', icon: XCircle },
  WITHDRAWN: { tone: 'neutral', icon: Circle },
};
/** The GI card on the product edit page: the status, and a link to the GI verification page. */
export function GiClaimLink({ product }) {
  const t = useT();
  const claim = product.claims.find((c) => c.type === 'GI') ?? null;
  const key = giStatusKey(claim);
  return (
    <li className="rounded-md border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium text-brown">{t('gi.page.title')}</h3>
        <GiStatus claim={claim} size="sm" />
      </div>
      <p className="mt-2 text-small text-brown">{t(`gi.statusText.${key}`)}</p>
      <Button as={Link} to={`/seller/gi-verification?product=${product.id}`} size="sm" variant="secondary" className="mt-3">
        {t(key === 'NONE' ? 'gi.page.start' : key === 'CORRECTION_REQUIRED' ? 'gi.page.correct' : 'gi.page.open')}
      </Button>
    </li>
  );
}

export function GiStatus({ claim, size }) {
  const t = useT();
  const key = giStatusKey(claim);
  return <StatusTag size={size} meta={{ ...STATUS_META[key], label: t(`gi.status.${key}`) }} />;
}

// ---- Product list ----------------------------------------------------------------------------------------------------

function ProductRow({ item }) {
  const t = useT();
  const key = giStatusKey(item.claim);
  const action = key === 'NONE' ? 'start' : key === 'CORRECTION_REQUIRED' ? 'correct' : 'open';
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-line bg-white p-4 shadow-card">
      <div className="flex min-w-0 items-start gap-3">
        {item.product.imageUrl
          ? <img src={item.product.imageUrl} alt="" className="size-14 shrink-0 rounded-md object-cover" loading="lazy" />
          : <span className="grid size-14 shrink-0 place-items-center rounded-md bg-ivory text-brown-muted"><Package className="size-6" aria-hidden="true" /></span>}
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 break-words font-medium text-brown">{item.product.title}</h3>
          {item.claim?.giName && <p className="mt-0.5 truncate text-caption text-brown-muted">{item.claim.giName}</p>}
          <div className="mt-1.5"><GiStatus claim={item.claim} size="sm" /></div>
        </div>
      </div>
      {['CORRECTION_REQUIRED', 'REJECTED'].includes(item.claim?.status) && item.claim.reviewNote && (
        <p className="line-clamp-3 rounded-md bg-marigold-50 p-2 text-small text-brown"><strong>{t(item.claim.status === 'REJECTED' ? 'gi.reason' : 'gi.remarks')}:</strong> {item.claim.reviewNote}</p>
      )}
      <Button as={Link} to={`/seller/gi-verification?product=${item.product.id}`} size="sm" variant={action === 'open' ? 'neutral' : 'primary'} className="mt-auto w-full sm:w-auto sm:self-start"
        aria-label={`${t(`gi.page.${action}`)}: ${item.product.title}`}>
        {t(`gi.page.${action}`)}
      </Button>
    </li>
  );
}

function ProductList() {
  const t = useT();
  const query = useGiOverview();
  if (query.isPending) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-lg" />)}</div>;
  if (query.isError) return <ErrorState title={t('gi.page.loadError')} description={giErrorText(t, query.error)} onRetry={() => query.refetch()} />;
  const list = query.data;
  if (!list.length) {
    return (
      <div className="rounded-lg border border-dashed border-brown/25 bg-white p-6 text-center">
        <p className="text-brown">{t('gi.page.empty')}</p>
        <Button as={Link} to="/seller/products/new" className="mt-3" size="sm">{t('gi.page.addProduct')}</Button>
      </div>
    );
  }
  const count = (fn) => list.filter((x) => fn(giStatusKey(x.claim))).length;
  const counts = [
    ['approved', count((k) => k === 'VERIFIED'), 'text-leaf'],
    ['inReview', count((k) => IN_REVIEW.includes(k)), 'text-brown'],
    ['correction', count((k) => k === 'CORRECTION_REQUIRED'), 'text-marigold-text'],
  ];
  return (
    <section aria-labelledby="gi-products-title">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="gi-products-title" className="font-display text-h4 text-brown">{t('gi.page.productsTitle')}</h2>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-small" aria-label={t('gi.page.productsTitle')}>
          {counts.map(([key, n, tone]) => <li key={key} className={tone}>{t(`gi.page.counts.${key}`, { count: n })}</li>)}
        </ul>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map((item) => <ProductRow key={item.product.id} item={item} />)}</ul>
    </section>
  );
}

// ---- One application -------------------------------------------------------------------------------------------------

const FIELDS = ['giName', 'referenceCode', 'giProprietor', 'giAuthorisedUser', 'giAuthorisedUserNumber', 'originPlace', 'originRegionId', 'validUntil', 'claimText'];
const initialForm = (claim) => Object.fromEntries(FIELDS.map((k) => [k, claim?.[k] ?? '']));

function useGiMutation(productId, fn, success) {
  const t = useT();
  const toast = useToast();
  return useProductMutation(productId, async (arg) => {
    const result = await fn(arg);
    if (success) toast.success(t(success));
    return result;
  });
}

function StatusCard({ product, claim }) {
  const t = useT();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const withdraw = useGiMutation(product.id, () => productActions(product.id).withdrawClaim('GI'), 'gi.review.withdrawn');
  const key = giStatusKey(claim);
  return (
    <Panel title={product.title} id="gi-status-title">
      <div className="flex flex-wrap items-center gap-2"><GiStatus claim={claim} /></div>
      <p className="mt-2 text-small text-brown">{t(`gi.statusText.${key}`)}</p>
      {claim?.validUntil && <p className="mt-1 text-caption text-brown-muted">{t('gi.validUntilLine', { date: formatDate(claim.validUntil) })}</p>}
      {['CORRECTION_REQUIRED', 'REJECTED'].includes(claim?.status) && claim.reviewNote && (
        <div role="note" className="mt-3 rounded-md border border-marigold/40 bg-marigold-50 p-3 text-small text-brown">
          <p className="font-medium">{t(claim.status === 'REJECTED' ? 'gi.reason' : 'gi.remarks')}</p>
          <p className="mt-1 whitespace-pre-line break-words">{claim.reviewNote}</p>
        </div>
      )}
      {claim && WITHDRAWABLE.includes(claim.status) && (
        <Button className="mt-4" size="sm" variant="neutral" loading={withdraw.isPending} onClick={() => setConfirm(true)}>{t('gi.review.withdraw')}</Button>
      )}
      <ConfirmDialog
        open={confirm}
        title={t('gi.review.withdrawTitle')}
        message={t('gi.review.withdrawMessage')}
        confirmLabel={t('gi.review.withdraw')}
        onCancel={() => setConfirm(false)}
        onConfirm={() => withdraw.mutate(undefined, { onSettled: () => setConfirm(false), onError: (e) => toast.error(giErrorText(t, e)) })}
      />
    </Panel>
  );
}

function DetailsForm({ product, claim, regions, form, setForm, dirty, onSaved }) {
  const t = useT();
  const toast = useToast();
  const [errors, setErrors] = useState({});
  const save = useGiMutation(product.id, (body) => productActions(product.id).saveClaim('GI', body), 'gi.form.saved');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const optional = t('gi.form.optional');

  const submit = (e) => {
    e.preventDefault();
    const found = validateGiForm(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    const body = Object.fromEntries(FIELDS.map((k) => [k, form[k].trim() ? form[k].trim() : null]));
    save.mutate(body, {
      onSuccess: () => onSaved(),
      onError: (err) => {
        const fields = err.details && typeof err.details === 'object' ? err.details : {};
        setErrors(Object.fromEntries(Object.keys(fields).map((k) => [k, hasMessage(`gi.errors.fields.${k}`) ? `gi.errors.fields.${k}` : fields[k]])));
        toast.error(giErrorText(t, err));
      },
    });
  };

  return (
    <Panel title={t('gi.form.title')} id="gi-form-title">
      <form noValidate onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <FormField label={t('gi.form.giName')} hint={t('gi.form.giNameHint')} error={errors.giName} required className="md:col-span-2">
          {(f) => <Input value={form.giName} onChange={set('giName')} maxLength={200} autoComplete="off" {...f} />}
        </FormField>
        <FormField label={t('gi.form.originPlace')} hint={t('gi.form.originPlaceHint')} error={errors.originPlace}>
          {(f) => <Input value={form.originPlace} onChange={set('originPlace')} maxLength={200} {...f} />}
        </FormField>
        <FormField label={t('gi.form.originRegion')} hint={t('gi.form.originNeeded')} error={errors.originRegionId}>
          {(f) => (
            <Select value={form.originRegionId} onChange={set('originRegionId')} {...f}>
              <option value="">{t('gi.form.originRegionNone')}</option>
              {regions.map((r) => <option key={r.id} value={r.id}>{t.taxonomy('region', r.slug, r.name)}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label={t('gi.form.referenceCode')} hint={optional} error={errors.referenceCode}>
          {(f) => <Input value={form.referenceCode} onChange={set('referenceCode')} maxLength={80} autoComplete="off" {...f} />}
        </FormField>
        <FormField label={t('gi.form.validUntil')} hint={t('gi.form.validUntilHint')} error={errors.validUntil}>
          {(f) => <Input type="date" value={form.validUntil} min={todayIST()} onChange={set('validUntil')} {...f} />}
        </FormField>
        <FormField label={t('gi.form.proprietor')} hint={t('gi.form.proprietorHint')} error={errors.giProprietor}>
          {(f) => <Input value={form.giProprietor} onChange={set('giProprietor')} maxLength={200} {...f} />}
        </FormField>
        <FormField label={t('gi.form.authorisedUser')} hint={optional} error={errors.giAuthorisedUser}>
          {(f) => <Input value={form.giAuthorisedUser} onChange={set('giAuthorisedUser')} maxLength={200} {...f} />}
        </FormField>
        <FormField label={t('gi.form.authorisedUserNumber')} hint={optional} error={errors.giAuthorisedUserNumber}>
          {(f) => <Input value={form.giAuthorisedUserNumber} onChange={set('giAuthorisedUserNumber')} maxLength={80} autoComplete="off" {...f} />}
        </FormField>
        <FormField label={t('gi.form.claimText')} hint={optional} error={errors.claimText} className="md:col-span-2">
          {(f) => <Textarea rows={3} value={form.claimText} onChange={set('claimText')} maxLength={500} {...f} />}
        </FormField>
        <div className="md:col-span-2">
          <Button type="submit" loading={save.isPending} disabled={claim ? !dirty : false} className="w-full sm:w-auto">{t('gi.form.save')}</Button>
        </div>
      </form>
    </Panel>
  );
}

function Documents({ product, claim, editable }) {
  const t = useT();
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [inputKey, setInputKey] = useState(0);
  const api = productActions(product.id);
  const upload = useGiMutation(product.id, (f) => api.uploadEvidence('GI', f), 'gi.docs.uploaded');
  const remove = useGiMutation(product.id, (evidenceId) => api.removeEvidence('GI', evidenceId), 'gi.docs.removed');
  const onError = (e) => toast.error(giErrorText(t, e));
  const files = claim?.evidence ?? [];

  const choose = (e) => {
    const picked = e.target.files?.[0] ?? null;
    setFileError('');
    if (picked && !ACCEPT.includes(picked.type)) setFileError(t('gi.docs.wrongType'));
    else if (picked && picked.size > MAX_MB * 1_000_000) setFileError(t('gi.docs.tooLarge', { mb: MAX_MB }));
    setFile(picked);
  };

  return (
    <Panel title={t('gi.docs.title')} id="gi-docs-title">
      <p className="text-small text-brown-muted">{t('gi.docs.help', { mb: MAX_MB, max: MAX_FILES })}</p>
      {!claim ? <p className="mt-3 text-small text-brown">{t('gi.docs.saveFirst')}</p> : (
        <>
          {files.length === 0 ? <p className="mt-3 text-small text-brown-muted">{t('gi.docs.none')}</p> : (
            <ul className="mt-3 divide-y divide-line rounded-md border border-line">
              {files.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-small">
                  <FileText className="size-4 shrink-0 text-brown-muted" aria-hidden="true" />
                  <span className="min-w-0 flex-1 break-all text-brown">{e.filename}</span>
                  <span className="flex gap-1">
                    <Button size="sm" variant="ghost" leftIcon={Download} onClick={() => api.downloadEvidence('GI', e.id).then(saveDownload).catch(onError)} aria-label={`${t('gi.docs.download')}: ${e.filename}`}>
                      {t('gi.docs.download')}
                    </Button>
                    {editable && (
                      <Button size="sm" variant="ghost" leftIcon={Trash2} loading={remove.isPending && remove.variables === e.id} onClick={() => remove.mutate(e.id, { onError })} aria-label={`${t('gi.docs.remove')}: ${e.filename}`}>
                        {t('gi.docs.remove')}
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {editable && (files.length < MAX_FILES ? (
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
              <FormField label={t('gi.docs.choose')} error={fileError} className="min-w-0 flex-1">
                {(f) => <input key={inputKey} type="file" accept={ACCEPT.join(',')} onChange={choose} className="block w-full min-w-0 text-small file:mr-3 file:min-h-tap file:rounded-md file:border file:border-line file:bg-ivory file:px-3 file:text-brown" {...f} />}
              </FormField>
              <Button leftIcon={Upload} disabled={!file || Boolean(fileError)} loading={upload.isPending} className="w-full sm:w-auto"
                onClick={() => upload.mutate(file, { onSuccess: () => { setFile(null); setInputKey((k) => k + 1); }, onError })}>
                {t('gi.docs.upload')}
              </Button>
            </div>
          ) : <p className="mt-3 text-small text-brown-muted">{t('gi.docs.limit', { max: MAX_FILES })}</p>)}
        </>
      )}
    </Panel>
  );
}

function ReviewSubmit({ product, claim, regions, dirty }) {
  const t = useT();
  const toast = useToast();
  const submit = useGiMutation(product.id, () => productActions(product.id).submitClaim('GI'), 'gi.review.submitted');
  const region = regions.find((r) => r.id === claim.originRegionId);
  const value = (v) => v || <span className="text-brown-muted">{t('gi.review.notGiven')}</span>;
  const rows = [
    ['gi.form.giName', claim.giName],
    ['gi.form.originPlace', claim.originPlace],
    ['gi.form.originRegion', region ? t.taxonomy('region', region.slug, region.name) : null],
    ['gi.form.referenceCode', claim.referenceCode],
    ['gi.form.proprietor', claim.giProprietor],
    ['gi.form.authorisedUser', claim.giAuthorisedUser],
    ['gi.form.authorisedUserNumber', claim.giAuthorisedUserNumber],
    ['gi.form.validUntil', claim.validUntil ? formatDate(claim.validUntil) : null],
    ['gi.docs.title', claim.evidence.length ? claim.evidence.map((e) => e.filename).join(', ') : null],
  ];
  const checklist = claim.checklist ?? [];
  const ready = checklist.every((c) => c.done) && !dirty;
  return (
    <Panel title={t('gi.review.title')} id="gi-review-title">
      <dl className="grid gap-x-6 gap-y-3 text-small sm:grid-cols-2">
        {rows.map(([label, v]) => (
          <div key={label} className="min-w-0">
            <dt className="text-caption text-brown-muted">{t(label)}</dt>
            <dd className="break-words text-brown">{value(v)}</dd>
          </div>
        ))}
      </dl>
      {SUBMITTABLE.includes(claim.status) && (
        <>
          <h3 className="mt-5 text-small font-medium text-brown">{t('gi.review.checklistTitle')}</h3>
          <ul className="mt-2 space-y-1.5 text-small">
            {checklist.map((c) => (
              <li key={c.key} className={c.done ? 'flex items-center gap-2 text-leaf' : 'flex items-center gap-2 text-brown-muted'}>
                {c.done ? <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" /> : <Circle className="size-4 shrink-0" aria-hidden="true" />}
                <span>{t(`gi.review.checklist.${c.key}`)}<span className="sr-only">: {t(c.done ? 'gi.status.VERIFIED' : 'gi.review.notGiven')}</span></span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-caption text-brown-muted">{t('gi.review.notice')}</p>
          {dirty && <p className="mt-2 text-small text-marigold-text" role="status">{t('gi.review.saveFirst')}</p>}
          <Button className="mt-3 w-full sm:w-auto" leftIcon={Tag} disabled={!ready} loading={submit.isPending} onClick={() => submit.mutate(undefined, { onError: (e) => toast.error(giErrorText(t, e)) })}>
            {t(claim.status === 'CORRECTION_REQUIRED' ? 'gi.review.resubmit' : 'gi.review.submit')}
          </Button>
        </>
      )}
    </Panel>
  );
}

function History({ history }) {
  const t = useT();
  const entries = history.filter((h) => h.kind === 'CLAIM' && h.claimType === 'GI' && !h.internal);
  return (
    <Panel title={t('gi.review.historyTitle')} id="gi-history-title">
      {!entries.length ? <p className="text-small text-brown-muted">{t('gi.review.historyEmpty')}</p> : (
        <ol className="space-y-3 text-small">
          {[...entries].reverse().map((h) => (
            <li key={h.id} className="border-l-2 border-line pl-3">
              <p className="font-medium text-brown">{hasMessage(`gi.status.${h.toStatus}`) ? t(`gi.status.${h.toStatus}`) : h.toStatus}</p>
              {h.note && <p className="break-words text-ink">{h.note}</p>}
              <p className="text-caption text-brown-muted">{formatDateTime(h.at)}{h.by ? ` · ${h.by}` : ''}</p>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function Application({ productId }) {
  const t = useT();
  const query = useSellerProduct(productId);
  const options = useCatalogueOptions();
  const claim = query.data?.claims.find((c) => c.type === 'GI') ?? null;
  const [form, setForm] = useState(null);
  const [formFor, setFormFor] = useState(null);
  // A fresh copy of the saved values whenever the claim changes on the server (after a save, upload or decision).
  const stamp = claim ? `${claim.id}:${claim.status}:${FIELDS.map((k) => claim[k] ?? '').join('|')}` : 'none';
  if (query.data && formFor !== stamp) {
    setForm(initialForm(claim));
    setFormFor(stamp);
  }

  if (query.isPending || options.isPending || !form) return <div className="space-y-4"><Skeleton className="h-32 rounded-lg" /><Skeleton className="h-96 rounded-lg" /></div>;
  if (query.isError) return <ErrorState title={t('gi.page.productLoadError')} description={giErrorText(t, query.error)} onRetry={() => query.refetch()} />;
  if (options.isError) return <ErrorState title={t('gi.page.productLoadError')} description={giErrorText(t, options.error)} onRetry={() => options.refetch()} />;

  const product = query.data;
  const regions = options.data.regions ?? [];
  const archived = product.status === 'ARCHIVED';
  const editable = !archived && !(claim && IN_REVIEW.includes(claim.status));
  const saved = initialForm(claim);
  const dirty = FIELDS.some((k) => (form[k] ?? '').trim() !== String(saved[k] ?? '').trim());

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
      <div className="min-w-0 space-y-4">
        <StatusCard product={product} claim={claim} />
        {archived && <p role="note" className="rounded-md bg-pink-50 p-3 text-small text-pink-600">{t('gi.page.archived')}</p>}
        {editable
          ? <DetailsForm product={product} claim={claim} regions={regions} form={form} setForm={setForm} dirty={dirty} onSaved={() => setFormFor(null)} />
          : claim && <p role="note" className="rounded-md bg-gold-50 p-3 text-small text-brown">{t('gi.review.locked')}</p>}
        <Documents product={product} claim={claim} editable={editable} />
        {claim && <ReviewSubmit product={product} claim={claim} regions={regions} dirty={editable && dirty} />}
      </div>
      <div className="min-w-0 lg:sticky lg:top-24">
        <History history={product.history ?? []} />
      </div>
    </div>
  );
}

export default function GiVerification() {
  const t = useT();
  const [params] = useSearchParams();
  const productId = params.get('product');
  return (
    <div className="space-y-5">
      <section aria-label={t('gi.page.title')} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
        <p className="flex gap-2 text-small text-brown"><Tag className="mt-0.5 size-4 shrink-0 text-pink" aria-hidden="true" />{t('gi.page.intro')}</p>
        <p className="mt-2 text-caption text-brown-muted">{t('gi.page.noNumber')}</p>
      </section>
      {productId ? (
        <>
          <Link to="/seller/gi-verification" className="inline-flex min-h-tap items-center gap-1.5 rounded text-small font-medium text-pink underline-offset-4 hover:underline">
            <ArrowLeft className="size-4" aria-hidden="true" />{t('gi.page.back')}
          </Link>
          <Application key={productId} productId={productId} />
        </>
      ) : <ProductList />}
    </div>
  );
}
