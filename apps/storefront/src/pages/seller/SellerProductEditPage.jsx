import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import ErrorState from '../../components/ui/ErrorState.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { errorText } from '../../features/auth/helpers.js';
import { createProduct, productActions, sellerKeys, useCatalogueOptions, useProductMutation, useSellerProduct } from '../../features/catalogue/catalogueApi.js';
import ProductForm from '../../features/catalogue/ProductForm.jsx';
import { fieldErrorsOf } from '../../features/catalogue/helpers.js';
import { ClaimsPanel, HistoryList, Panel, PhotosPanel, StatusPanel, VariantsPanel } from '../../features/catalogue/ProductPanels.jsx';
import { SellerPage } from '../../features/catalogue/PortalShell.jsx';

const LIVE = ['APPROVED', 'ACTIVE', 'OUT_OF_STOCK', 'INACTIVE'];
const EDITABLE = ['DRAFT', 'REJECTED', ...LIVE];

function NewProduct() {
  const options = useCatalogueOptions();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  if (options.isPending) return <Skeleton className="h-96 rounded-lg" />;
  if (options.isError) return <ErrorState title="We could not load the form" description={errorText(options.error)} onRetry={() => options.refetch()} />;
  return (
    <Panel title="Product details" id="details-title">
      {error && !Object.keys(fieldErrorsOf(error)).length && <p role="alert" className="mb-4 text-small text-pink-600">{errorText(error)}</p>}
      <ProductForm
        options={options.data}
        saving={saving}
        fieldErrors={fieldErrorsOf(error)}
        onSubmit={async (body) => {
          setSaving(true);
          setError(null);
          try {
            const product = await createProduct(body);
            qc.setQueryData(sellerKeys.product(product.id), product);
            qc.invalidateQueries({ queryKey: ['seller', 'products'] });
            toast.success('Draft saved. Now add photos, then submit it for review.');
            navigate(`/seller/products/${product.id}`, { replace: true });
          } catch (e) {
            setError(e);
          } finally {
            setSaving(false);
          }
        }}
      />
    </Panel>
  );
}

function EditProduct({ id }) {
  const query = useSellerProduct(id);
  const options = useCatalogueOptions();
  const navigate = useNavigate();
  const toast = useToast();
  const update = useProductMutation(id, (body) => productActions(id).update(body));
  if (query.isPending || options.isPending) return <Skeleton className="h-96 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this product" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  if (options.isError) return <ErrorState title="We could not load the form" description={errorText(options.error)} onRetry={() => options.refetch()} />;
  const product = query.data;
  const editable = EDITABLE.includes(product.status);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,1.3fr)]">
      <div className="space-y-6">
        <Panel title="Product details" id="details-title" action={product.status === 'ACTIVE' || product.status === 'OUT_OF_STOCK' ? <Link to={`/products/${product.slug}`} className="text-small text-pink underline underline-offset-4">View on the storefront</Link> : null}>
          {editable ? (
            <ProductForm
              key={product.updatedAt}
              product={product}
              options={options.data}
              live={LIVE.includes(product.status)}
              saving={update.isPending}
              fieldErrors={fieldErrorsOf(update.error)}
              onSubmit={(body) => update.mutate(body, {
                onSuccess: (r) => (r.sentToReview ? toast.info('Saved. The product is back in review and off sale until approved.') : toast.success('Saved.')),
                onError: (e) => toast.error(errorText(e)),
              })}
            />
          ) : (
            <p className="text-small text-brown-muted">{product.status === 'PENDING_REVIEW' ? 'Withdraw the product from review to edit it.' : 'Archived products cannot be changed.'}</p>
          )}
        </Panel>
        <PhotosPanel product={product} editable={editable} />
        <VariantsPanel product={product} editable={editable} />
        <ClaimsPanel product={product} claimTypes={options.data.claimTypes} editable={product.status !== 'ARCHIVED'} />
      </div>
      <div className="space-y-6">
        <StatusPanel product={product} onDeleted={() => navigate('/seller/products')} />
        <Panel title="History" id="history-title"><HistoryList history={product.history} /></Panel>
      </div>
    </div>
  );
}

export default function SellerProductEditPage() {
  const { id } = useParams();
  const isNew = id === 'new' || !id;
  return (
    <SellerPage title={isNew ? 'Add a product' : 'Edit product'} description={isNew ? 'Start with the details. You can add photos and variants after saving.' : 'Details, photos, variants, claims and review status.'} permission="seller_products.manage">
      <p className="mb-4 text-small"><Link to="/seller/products" className="text-pink underline underline-offset-4">← All products</Link></p>
      {isNew ? <NewProduct /> : <EditProduct id={id} />}
    </SellerPage>
  );
}
