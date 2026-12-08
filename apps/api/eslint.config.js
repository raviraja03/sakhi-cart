import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules', '.local-postgres', 'src/db/models/definitions/**', 'src/db/models/relations.generated.js'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': 'off',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
    },
  },
];
