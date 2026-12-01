import Button from './Button.jsx';
import Modal from './Modal.jsx';

/** Asks before a destructive action (clear cart, clear wishlist, clear demo data). Escape and Cancel both dismiss. */
export default function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', onConfirm, onCancel }) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      }
    >
      <p className="text-small text-ink">{message}</p>
    </Modal>
  );
}
