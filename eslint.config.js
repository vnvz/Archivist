import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  { ignores: ['**/dist', '**/coverage', '**/node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      eqeqeq: ['error', 'always'],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // Regra arquitetural: o núcleo não depende de UI, HTTP, framework de servidor nem persistência.
    files: ['packages/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-dom', 'react/*', 'elysia', '@ga-deckbuilder/*'],
              message: '@ga-deckbuilder/core deve permanecer puro (sem UI, HTTP ou persistência).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.config.{js,ts}', 'packages/**/*.ts', 'apps/server/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Modelo do service worker (o build troca __PRECACHE__ pela lista de arquivos).
    files: ['apps/web/pwa/**/*.js'],
    languageOptions: {
      globals: { ...globals.serviceworker, __PRECACHE__: 'readonly' },
    },
  },
  {
    // Testes ponta a ponta: rodam no Node/Bun e avaliam código no navegador.
    // Também os scripts de apoio do app (ex.: gerar as imagens da marca).
    files: ['e2e/**/*.mjs', 'apps/web/scripts/**/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // O servidor registra logs operacionais no console.
    files: ['apps/server/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
  prettier,
);
