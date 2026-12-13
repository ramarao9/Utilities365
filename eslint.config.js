import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['out', 'dist', 'web/dist', 'release', 'legacy', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/main/**/*.ts', 'src/preload/**/*.ts', '*.config.ts', '*.config.js', 'web/*.config.ts', 'web/scripts/*.mjs'],
    languageOptions: { globals: globals.node }
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'web/src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // The renderer must never reach for Node/Electron directly; use window.u365.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'electron', message: 'Use the window.u365 preload API.' },
            { name: 'fs', message: 'No Node APIs in the renderer.' },
            { name: 'node:fs', message: 'No Node APIs in the renderer.' }
          ]
        }
      ]
    }
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }]
    }
  },
  {
    // Ported v1 domain logic works on untyped Dataverse JSON.
    files: ['src/renderer/domain/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_' }],
      'no-useless-assignment': 'warn',
      'no-case-declarations': 'warn',
      'no-empty': 'warn'
    }
  }
)
