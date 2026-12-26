import { SellerPage } from '../../features/catalogue/PortalShell.jsx';
import GiVerification from '../../features/catalogue/GiVerification.jsx';
import { useT } from '../../i18n/useT.js';

/** GI tag verification for the seller's products (client feedback, Phase 5). */
export default function SellerGiPage() {
  const t = useT();
  return (
    <SellerPage title={t('gi.page.title')} description={t('gi.page.description')} permission="seller_products.manage">
      <GiVerification />
    </SellerPage>
  );
}
