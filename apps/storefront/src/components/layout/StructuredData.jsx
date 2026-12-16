import { safeJson } from '../../lib/structuredData.js';

/** schema.org JSON-LD for search engines. `data` is one object or a list. */
export default function StructuredData({ data }) {
  const list = [].concat(data).filter(Boolean);
  return list.map((item, i) => (
    // The JSON is escaped (safeJson), so catalogue text cannot break out of the script element.
    <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(item) }} />
  ));
}
