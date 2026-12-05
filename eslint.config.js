// @ts-check
const eslint = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');
const architecture = require('./scripts/eslint-plugin-architecture.cjs');

// Application conventions from ADR-0024. Every block that sets `no-restricted-imports`
// replaces earlier settings, so the shared paths and patterns are repeated where needed.
const applicationImportPaths = [
  {
    name: '@angular/forms',
    importNames: ['FormsModule', 'ReactiveFormsModule'],
    message: 'Use Signal Forms from @angular/forms/signals (ADR-0024).',
  },
  {
    name: 'rxjs',
    importNames: ['BehaviorSubject', 'ReplaySubject', 'Subject'],
    message: 'Hold state in signals; RxJS is limited to framework edges (ADR-0024).',
  },
  {
    name: 'dexie',
    importNames: ['liveQuery'],
    message: 'Use liveResource from persistence/live-resource.ts (ADR-0024).',
  },
];
const applicationImportPatterns = [
  {
    group: ['@angular/animations', '@angular/animations/**', 'zone.js', 'zone.js/**'],
    message: 'The application is zoneless and uses native CSS animations (ADR-0024).',
  },
];

module.exports = defineConfig([
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    plugins: { architecture },
    languageOptions: {
      parserOptions: {
        // Architecture fixtures sit outside the tsconfig projects on purpose.
        projectService: { allowDefaultProject: ['scripts/architecture-fixtures/*/*.ts'] },
        tsconfigRootDir: __dirname,
      },
    },
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'hortinis',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'hortinis',
          style: 'kebab-case',
        },
      ],
      '@angular-eslint/no-uncalled-signals': 'error',
      '@angular-eslint/prefer-host-metadata-property': 'error',
      '@angular-eslint/prefer-inject': 'error',
      '@angular-eslint/prefer-output-emitter-ref': 'error',
      '@angular-eslint/prefer-service-decorator': 'error',
      '@angular-eslint/prefer-signals': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      'no-console': 'error',
      'no-restricted-imports': [
        'error',
        { paths: applicationImportPaths, patterns: applicationImportPatterns },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "MemberExpression[object.name='ChangeDetectionStrategy'][property.name=/^(Eager|Default)$/]",
          message: 'Components use the default OnPush change detection (ADR-0024).',
        },
      ],
      'architecture/no-component-persistence-import': 'error',
    },
  },
  {
    files: ['src/app/persistence/live-resource.ts', 'src/app/persistence/live-resource.spec.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: applicationImportPaths.filter(({ name }) => name !== 'dexie'),
          patterns: applicationImportPatterns,
        },
      ],
    },
  },
  {
    files: ['src/main.ts', 'e2e/**/*.ts', 'playwright.config.ts'],
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {
      '@angular-eslint/template/no-empty-control-flow': 'error',
      '@angular-eslint/template/prefer-control-flow': 'error',
      '@angular-eslint/template/prefer-self-closing-tags': 'error',
    },
  },
  {
    files: ['**/*.rule.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: applicationImportPaths,
          patterns: [
            ...applicationImportPatterns,
            {
              group: [
                '@angular/**',
                'dexie',
                'dexie/**',
                'rxjs',
                'rxjs/**',
                '@app/persistence/**',
                '@app/providers/**',
                '**/persistence/**',
                '**/providers/**',
                'node:*',
                'fs',
                'fs/**',
                'path',
                'path/**',
              ],
              message:
                'Pure rules must not depend on frameworks, transport, persistence, filesystem, or providers.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        'document',
        'fetch',
        'indexedDB',
        'localStorage',
        'navigator',
        'sessionStorage',
        'WebSocket',
        'XMLHttpRequest',
        'window',
      ],
      'architecture/no-pure-rule-external-imports': 'error',
    },
  },
]);
