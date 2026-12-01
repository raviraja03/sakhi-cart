import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn.js';

/**
 * Subtle fade-up when a section scrolls into view. Fails safe: content is visible by default and only
 * hidden if it is measurably below the fold at mount, so screenshots, print and reduced-motion users
 * always see everything.
 */
export default function Reveal({ as: Tag = 'div', delay = 0, className, children, ...props }) {
  const ref = useRef(null);
  const [state, setState] = useState('visible'); // 'visible' | 'pending' | 'shown'

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    if (node.getBoundingClientRect().top < window.innerHeight) return undefined;

    setState('pending');
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setState('shown');
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag
      ref={ref}
      style={{ transitionDelay: state === 'shown' ? `${delay}ms` : undefined }}
      className={cn('transition-[opacity,transform] duration-700 ease-out', state === 'pending' && 'translate-y-5 opacity-0', className)}
      {...props}
    >
      {children}
    </Tag>
  );
}
