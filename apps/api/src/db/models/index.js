import { sequelize } from '../sequelize.js';
import { DOMAINS } from './domains.js';
import { applyGeneratedRelations } from './relations.generated.js';

/**
 * Builds every model for a Sequelize instance. Attribute definitions are generated from the migrated schema
 * (see scripts/generate-models.js); relations that need hand-written intent (many-to-many) live below.
 * The ORM is used for queries and transactions only. `sequelize.sync()` is never called: migrations own the schema.
 */
export async function buildModels(instance) {
  const models = {};
  for (const domain of Object.keys(DOMAINS)) {
    const { define } = await import(`./definitions/${domain}.js`);
    Object.assign(models, define(instance));
  }
  applyGeneratedRelations(models);

  models.User.belongsToMany(models.Role, { through: models.UserRole, foreignKey: 'userId', otherKey: 'roleId', as: 'roles' });
  models.Role.belongsToMany(models.User, { through: models.UserRole, foreignKey: 'roleId', otherKey: 'userId', as: 'users' });
  models.Role.belongsToMany(models.Permission, { through: models.RolePermission, foreignKey: 'roleId', otherKey: 'permissionId', as: 'permissions' });
  models.Permission.belongsToMany(models.Role, { through: models.RolePermission, foreignKey: 'permissionId', otherKey: 'roleId', as: 'roles' });
  models.Collection.belongsToMany(models.Product, { through: models.CollectionProduct, foreignKey: 'collectionId', otherKey: 'productId', as: 'products' });
  models.Product.belongsToMany(models.Collection, { through: models.CollectionProduct, foreignKey: 'productId', otherKey: 'collectionId', as: 'collections' });
  return models;
}

export const models = await buildModels(sequelize);
export { sequelize };
