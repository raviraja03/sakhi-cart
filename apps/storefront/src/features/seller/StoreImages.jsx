import { useRef } from 'react';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { errorText } from '../auth/helpers.js';
import { useStoreImage } from './portalApi.js';

const SLOTS = {
  logo: { title: 'Profile picture', help: 'Your logo or a photo of your group. Shown in a circle next to your name.', shape: 'size-28 rounded-full' },
  cover: { title: 'Cover picture', help: 'A wide photo of your work or your team, shown at the top of your shop page. Wide photos look best.', shape: 'aspect-[3/1] w-full rounded-lg' },
};

function Slot({ kind, url, editable }) {
  const toast = useToast();
  const input = useRef(null);
  const save = useStoreImage();
  const slot = SLOTS[kind];
  return (
    <div className="space-y-3">
      <h3 className="text-h5 font-medium">{slot.title}</h3>
      <p className="text-small text-brown-muted">{slot.help} JPG, PNG or WebP, at least 400 pixels on the shorter side. Location data is removed.</p>
      {url ? <img src={url} alt={`Your ${slot.title.toLowerCase()}`} className={`${slot.shape} border border-line object-cover`} /> : (
        <div className={`${slot.shape} grid place-items-center border border-dashed border-line bg-brown-50 text-brown-muted`}><Camera className="size-6" aria-hidden="true" /><span className="sr-only">No picture yet</span></div>
      )}
      {editable && (
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Choose a ${slot.title.toLowerCase()}`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) save.mutate({ kind, file }, { onSuccess: () => toast.success(`${slot.title} saved.`), onError: (err) => toast.error(errorText(err)) });
            }} />
          <Button size="sm" variant="neutral" leftIcon={ImagePlus} loading={save.isPending} onClick={() => input.current?.click()}>{url ? 'Change' : 'Upload'}</Button>
          {url && <Button size="sm" variant="ghost" leftIcon={Trash2} disabled={save.isPending} onClick={() => save.mutate({ kind, file: null }, { onSuccess: () => toast.success(`${slot.title} removed.`) })}>Remove</Button>}
        </div>
      )}
    </div>
  );
}

/** Profile picture and cover for the public shop page. */
export default function StoreImages({ profile, editable }) {
  return (
    <div className="grid gap-6 md:grid-cols-[auto_minmax(0,1fr)]">
      <Slot kind="logo" url={profile.logoUrl} editable={editable} />
      <Slot kind="cover" url={profile.coverUrl} editable={editable} />
    </div>
  );
}
