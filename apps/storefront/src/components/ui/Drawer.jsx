import Overlay from './Overlay.jsx';

/** Slide-in panel: side = "left" | "right" | "bottom". Used for mobile nav, filters and the cart. */
export default function Drawer({ side = 'right', ...props }) {
  return <Overlay side={side} {...props} />;
}
