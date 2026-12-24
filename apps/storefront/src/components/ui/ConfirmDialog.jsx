import Button from './Button.jsx';
import Modal from './Modal.jsx';
import { useT } from '../../i18n/useT.js';

/** Asks before a destructive action (clear cart, clear wishlist, clear demo data). Escape and Cancel both dismiss. */
export default function ConfirmDialog({ open, title, message, confirmLabel, onConfirm, onCancel }) {
  const t = useT();
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
          <Button onClick={onConfirm}>{confirmLabel ?? t('common.confirm')}</Button>
        </div>
      }
    >
      <p className="text-small text-ink">{message}</p>
    </Modal>
  );
}
