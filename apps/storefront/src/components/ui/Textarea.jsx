import { cn } from '../../lib/cn.js';
import { controlClasses } from './Input.jsx';

export default function Textarea({ className, rows = 4, ...props }) {
  return <textarea rows={rows} className={cn(controlClasses, 'py-2.5', className)} {...props} />;
}
