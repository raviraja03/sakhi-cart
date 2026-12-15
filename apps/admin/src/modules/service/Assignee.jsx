import { Select } from '../../components/ui/controls.jsx';
import { useAdminGet } from '../../hooks/useList.js';

/** Team members who can take this kind of work. */
export default function Assignee({ forWhat, value, onChange, id }) {
  const people = useAdminGet(['assignees', forWhat], `/admin/assignees?for=${forWhat}`, { staleTime: 5 * 60_000 });
  return (
    <Select id={id} aria-label="Owner" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className="min-h-9">
      <option value="">Unassigned</option>
      {(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </Select>
  );
}
