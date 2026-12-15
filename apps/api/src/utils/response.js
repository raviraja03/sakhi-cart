// Standard envelope from TRD 10.1: { success, data, meta: { requestId } } and { success:false, error, meta }.
export function ok(req, res, data, meta = {}, status = 200) {
  return res.status(status).json({ success: true, data, meta: { requestId: req.id, ...meta } });
}

export const created = (req, res, data, meta) => ok(req, res, data, meta, 201);

export function okPaginated(req, res, items, { page, pageSize, total }, extraMeta = {}) {
  return ok(req, res, items, {
    ...extraMeta,
    pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  });
}
