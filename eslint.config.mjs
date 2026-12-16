import { defineConfig } from 'eslint/config';
import config from '@iobroker/eslint-config';
import js from '@eslint/js';
import react from 'eslint-plugin-react';
import globals from 'globals';

export default defineConfig([
    { files: ['main.js', 'lib/**/*.js'], extends: [config] },
    {
        files: ['src-admin/src/**/*.jsx', 'src-widgets-jsvite/src/**/*.{mjs,js,jsx}'],
        extends: [js.configs.recommended],
        plugins: { react },
        languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
        rules: { 'react/jsx-uses-react': 'error', 'react/jsx-uses-vars': 'error', 'react/jsx-key': 'error', 'react/jsx-no-undef': 'error', 'no-unused-vars': ['error', {args:'after-used'}] },
    },
]);
