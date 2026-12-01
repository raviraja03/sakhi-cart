import Overlay from './Overlay.jsx';

/** Centred dialog. On phones prefer `Drawer side="bottom"` for long content. */
export default function Modal(props) {
  return <Overlay side="center" {...props} />;
}
