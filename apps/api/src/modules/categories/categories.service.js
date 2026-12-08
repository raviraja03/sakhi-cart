import { models } from '../../db/models/index.js';

const toCategory = (c) => ({
  id: c.id,
  slug: c.slug,
  name: c.name,
  description: c.description,
  imageKey: c.imageKey,
  sortOrder: c.sortOrder,
});

/** Active category tree (top level with children), ordered for navigation. */
export async function listCategoryTree() {
  const rows = await models.Category.findAll({
    where: { isActive: true },
    order: [['sortOrder', 'ASC'], ['name', 'ASC']],
  });
  const children = new Map();
  for (const row of rows.filter((r) => r.parentId)) {
    children.set(row.parentId, [...(children.get(row.parentId) ?? []), toCategory(row)]);
  }
  return rows.filter((r) => !r.parentId).map((r) => ({ ...toCategory(r), children: children.get(r.id) ?? [] }));
}
